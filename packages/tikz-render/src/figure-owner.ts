/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikzFigures
 * CVM-Role:        Model
 * License:         GNU GPL v3
 *
 * Description:     The one owner of every TikZ figure. Each view and the lint
 *                  ask it, and nothing else starts a compile.
 *
 *                  A figure has one key: its source, the directory of its
 *                  document, and the files of the template. Requests of one
 *                  key share one compile. The queue of the application runs
 *                  the compiles of different keys, the one with the highest
 *                  priority first. A waiting compile that no caller wants any
 *                  longer leaves the queue. A running one goes on to its
 *                  end and its answer is kept, as long as its document is
 *                  open or in the workspace: a view that scrolls away and
 *                  comes back finds the figure.
 *
 *                  An answered figure stays valid until one of its files
 *                  changes. The owner watches the files, so a repeat request
 *                  checks and hashes nothing. A change ends the validity of
 *                  the key, and `invalidated` tells the views to ask again,
 *                  as LaTeX Workshop builds again when a dependency of the
 *                  document changes.
 *
 *                  Whoever keeps something that it made with a figure keeps
 *                  the inputs of the figure with it: `check` gives them, and
 *                  `input` tells what each one is now.
 *
 * END HEADER
 */

import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { createHash } from "crypto";
import { mkdir, readFile } from "fs/promises";
import { LRUCache } from "lru-cache";
import path from "path";
import writeFileAtomic from "write-file-atomic";
import {
  type CompileTurn,
  compileFigure,
  figureMarkup,
  type TikzFailure,
} from "./internal/compile-figure";
import {
  type InputLookup,
  isFile,
  isMissing,
  lookUp,
  lookupsHold,
  lookupValue,
  parseLookups,
} from "./internal/input-lookups";
import { InputWatches } from "./internal/input-watches";
import {
  figuresSourceDir,
  latexBaseFontSizePt,
  readTikzTemplateGraph,
  TIKZ_FILTER,
  TIKZ_RENDER_PROTOCOL,
  type TikzRenderConfig,
  type TikzRenderResult,
  tikzTemplateGraphHash,
} from "./tikz-render";

/**
 * An abort takes a waiting compile out of the queue and aborts the signal of a
 * running one. `result` settles when no process of the compile runs.
 */
export type EnqueueCompile = <T>(
  run: (turn: CompileTurn) => Promise<T>,
  options: { priority: number; signal: AbortSignal },
) => {
  result: Promise<T>;
  /** Changes the place of a compile that waits. */
  setPriority: (priority: number) => void;
};

export interface TikzFiguresOptions {
  /** The settings as they stand now. */
  config: () => Promise<TikzRenderConfig>;
  /** Adds a compile to the queue that bounds the processes of the application. */
  enqueue: EnqueueCompile;
  /** These figures are not valid any longer: a view that shows one asks again. */
  invalidated: (keys: string[]) => void;
  /** The template, its filter or a setting is another one, and so is `contextHash`. */
  contextReplaced?: () => void;
  report: (error: Error) => void;
}

export interface TikzFigureCall {
  /** The place of the compile in the queue. A higher number runs first. */
  priority: number;
  /** Aborts when the caller does not need the figure any longer. */
  signal?: AbortSignal;
}

export interface TikzFigure {
  /** Names the figure in `invalidated`. */
  key: string;
  result: TikzRenderResult;
  /**
   * The owner watches the files of the figure, so the result stays valid
   * until `invalidated` names the key. Another result is for one use.
   */
  held: boolean;
}

/** A file or a directory that a figure looked up. */
export interface TikzFigureInput {
  name: string;
  /** What was found. It is the same for as long as a new lookup finds the same. */
  value: string;
}

/** The rendered figure in the cache directory. */
interface StoredFigure {
  ok: true;
  htmlPath: string;
  svgPath: string;
}

type FigureOutcome = StoredFigure | TikzFailure;

/** What the work on a figure gave, with the files that it was made with. */
interface ProducedFigure {
  outcome: FigureOutcome;
  lookups: readonly InputLookup[];
}

/** What every figure has in common: the settings, the template and the filter. */
interface FigureContext {
  config: TikzRenderConfig;
  templateHash: string;
  baseFontSizePt: number;
  /** Two contexts with one identity compile each figure to the same result. */
  identity: string;
}

/** A figure that was answered, with the watch of its files. */
interface AnsweredFigure {
  /** Absent when the next request has to look again. */
  produced?: ProducedFigure;
  stopWatch: () => void;
}

/** What a compile of a key needs to know while it waits and runs. */
interface FigureWork {
  /** A rebuild: neither a stored figure nor a joined compile answers it. */
  refresh: boolean;
  priority: number;
  stop: AbortController;
  queued?: ReturnType<EnqueueCompile>;
  /** The compile left the queue and runs, or ran. */
  begun: boolean;
}

/** The one piece of work on a key, with the callers that wait for it. */
interface Flight {
  work: FigureWork;
  produced: Promise<ProducedFigure>;
  /** Settles with `produced`: no process of the figure runs then. */
  ended: Promise<void>;
  callers: number;
  /** The documents that asked for the figure and are still there. */
  documents: Set<string>;
}

// Each answered figure holds the watch of its files. A view that still shows a
// figure that leaves the set asks for it again.
const ANSWERED_FIGURES = 1_000;

function sha1(value: string | Buffer): string {
  return createHash("sha1").update(value).digest("hex");
}

function figureKey(request: TikzRenderRequest, context: FigureContext): string {
  return sha1(
    `${TIKZ_RENDER_PROTOCOL}\0${request.kind}\0${request.language}\0${path.dirname(request.docPath)}\0${request.definitions ?? ""}\0${request.source}\0${figuresSourceDir(context.config)}\0${context.templateHash}`,
  );
}

function isFullDocument(request: TikzRenderRequest): boolean {
  return (
    request.kind === "fence" &&
    request.language === "tikz" &&
    /\\documentclass/.test(request.source) &&
    /\\begin\s*\{document\}/.test(request.source)
  );
}

/**
 * A failure of the figure itself comes back until a file changes. The others
 * depend on the machine, and the next request tries again.
 */
function lasts(outcome: FigureOutcome): boolean {
  return outcome.ok || outcome.kind === "compile-error" || outcome.kind === "pandoc-error";
}

export class TikzFigures {
  private context: Promise<FigureContext> | undefined;
  private stopContextWatch: () => void = () => {};
  private readonly watches: InputWatches;
  private readonly inputWatches = new Set<() => void>();
  private readonly flights = new Map<string, Flight>();
  private readonly answered = new LRUCache<string, AnsweredFigure>({
    max: ANSWERED_FIGURES,
    dispose: (figure, key, reason) => {
      figure.stopWatch();
      if (reason === "evict") {
        this.options.invalidated([key]);
      }
    },
  });

  constructor(private readonly options: TikzFiguresOptions) {
    this.watches = new InputWatches(options.report);
  }

  /** The figure of a request, with its markup. */
  async figure(request: TikzRenderRequest, call: TikzFigureCall): Promise<TikzFigure> {
    for (;;) {
      const { key, outcome, context } = await this.ask(request, call);
      if (!outcome.ok) {
        return this.settled(key, outcome);
      }
      const html = await readFile(outcome.htmlPath, "utf8").catch((error: unknown) => {
        if (isMissing(error)) {
          return undefined; // Somebody emptied the cache directory.
        }
        throw error;
      });
      if (html === undefined) {
        this.answered.delete(key);
        continue;
      }
      return this.settled(key, {
        ok: true,
        html,
        svg: storedMarkup(html, outcome.htmlPath),
        svgPath: outcome.svgPath,
        texFontSizePt: isFullDocument(request)
          ? latexBaseFontSizePt(request.source)
          : context.baseFontSizePt,
      });
    }
  }

  private settled(key: string, result: TikzRenderResult): TikzFigure {
    const answered = this.answered.peek(key);
    if (answered === undefined) {
      // A file changed during the work. The caller gets this answer first
      // and learns then that it is not valid.
      setImmediate(() => {
        this.options.invalidated([key]);
      });
    }
    return { key, result, held: answered?.produced !== undefined };
  }

  /** Whether the figure of a request compiles, or how it fails, with the inputs of this answer. */
  async check(
    request: TikzRenderRequest,
    call: TikzFigureCall,
  ): Promise<{ result: { ok: true } | TikzFailure; inputs: TikzFigureInput[] }> {
    const { outcome, lookups } = await this.ask(request, call);
    return {
      result: outcome.ok ? { ok: true } : outcome,
      inputs: lookups.map((lookup) => ({
        name: `${lookup.lookup}:${lookup.path}`,
        value: lookupValue(lookup),
      })),
    };
  }

  /**
   * The present value of an input that `check` named.
   *
   * @param  {string}    name       The name of the input
   * @param  {Function}  changed    Called once, when the input has another value
   * @param  {Function}  unwatched  Called when nothing can tell of a change
   */
  async input(name: string, changed: () => void, unwatched: () => void): Promise<string> {
    const colon = name.indexOf(":");
    const kind = name.slice(0, colon);
    if (kind !== "file" && kind !== "directory" && kind !== "read") {
      throw new Error(`${name} is not an input of a TikZ figure`);
    }
    const lookup = await lookUp(kind, name.slice(colon + 1));
    const stop = this.watches.observe(
      [lookup],
      () => {
        this.inputWatches.delete(stop);
        changed();
      },
      () => {
        this.inputWatches.delete(stop);
        unwatched();
      },
    );
    this.inputWatches.add(stop);
    return lookupValue(lookup);
  }

  /** The digest of what every figure compiles with: the settings, the template and the filter. */
  async contextHash(): Promise<string> {
    return sha1((await this.currentContext()).identity);
  }

  /** Call after a setting changed that `config` reads, or a file that the context was read from. */
  async contextChanged(): Promise<void> {
    if (this.context === undefined) {
      return; // Nothing was read yet.
    }
    const before = this.context;
    this.context = undefined;
    this.stopContextWatch();
    const [last, next] = await Promise.allSettled([before, this.currentContext()]);
    if (
      last.status === "fulfilled" &&
      next.status === "fulfilled" &&
      last.value.identity === next.value.identity
    ) {
      return;
    }
    this.options.contextReplaced?.();
    const keys = [...this.answered.keys()];
    this.answered.clear();
    if (keys.length > 0) {
      this.options.invalidated(keys);
    }
  }

  /** Stops each compile and each watch. Resolves when no process runs. */
  async close(): Promise<void> {
    this.stopContextWatch();
    for (const stop of this.inputWatches) {
      stop();
    }
    this.inputWatches.clear();
    const flights = [...this.flights.values()];
    for (const flight of flights) {
      flight.work.stop.abort(new DOMException("The TikZ renderer stopped", "AbortError"));
    }
    await Promise.all(flights.map(({ ended }) => ended));
    this.answered.clear();
  }

  private currentContext(): Promise<FigureContext> {
    if (this.context !== undefined) {
      return this.context;
    }
    const opened: Promise<FigureContext> = this.readContext().then(
      ({ context, lookups }) => {
        if (this.context === opened) {
          this.stopContextWatch = this.watches.observe(
            lookups,
            () => {
              void this.contextChanged();
            },
            () => {
              this.context = undefined;
            },
          );
        }
        return context;
      },
      (error: unknown) => {
        if (this.context === opened) {
          this.context = undefined;
        }
        throw error;
      },
    );
    this.context = opened;
    return opened;
  }

  private async readContext(): Promise<{ context: FigureContext; lookups: InputLookup[] }> {
    const config = await this.options.config();
    const graph = await readTikzTemplateGraph(config.templatePath);
    const filterPath = path.join(config.tikzAssetDir, TIKZ_FILTER);
    const filterHash = sha1(await readFile(filterPath));
    const templateHash = tikzTemplateGraphHash(config.templatePath, graph);
    const template = graph.sources[0];
    if (template === undefined) {
      throw new Error(`The TikZ template ${config.templatePath} is not a file`);
    }
    return {
      context: {
        config,
        templateHash,
        baseFontSizePt: latexBaseFontSizePt(template.source),
        identity: [templateHash, filterHash, config.tikzAssetDir, figuresSourceDir(config)].join(
          "\0",
        ),
      },
      lookups: [...graph.lookups, { lookup: "read", path: filterPath, sha1: filterHash }],
    };
  }

  private async ask(
    request: TikzRenderRequest,
    { priority, signal }: TikzFigureCall,
  ): Promise<ProducedFigure & { key: string; context: FigureContext }> {
    const refresh = request.cachePolicy === "refresh";
    for (;;) {
      signal?.throwIfAborted();
      const context = await this.currentContext();
      signal?.throwIfAborted();
      const key = figureKey(request, context);
      const running = this.flights.get(key);
      // A rebuild follows the compile that runs, and a new request follows
      // the end of a compile that stops.
      if (
        running !== undefined &&
        (running.work.stop.signal.aborted || (refresh && !running.work.refresh))
      ) {
        await running.ended;
        continue;
      }
      const flight = running ?? this.start(key, request, context, priority);
      if (priority > flight.work.priority) {
        flight.work.priority = priority;
        flight.work.queued?.setPriority(priority);
      }
      flight.documents.add(request.docPath);
      return { key, context, ...(await this.wait(flight, signal)) };
    }
  }

  /** Waits as one caller of the flight. */
  private async wait(flight: Flight, signal: AbortSignal | undefined): Promise<ProducedFigure> {
    const left = Promise.withResolvers<never>();
    const leave = (): void => {
      left.reject(signal?.reason);
    };
    signal?.addEventListener("abort", leave, { once: true });
    flight.callers++;
    try {
      return await Promise.race([flight.produced, left.promise]);
    } finally {
      signal?.removeEventListener("abort", leave);
      flight.callers--;
      this.stopUnwanted(flight);
    }
  }

  /**
   * Ends a compile that no caller waits for, unless it runs for a document
   * that is still there: a view that scrolls back and the lint of the next
   * text ask for the same figure.
   */
  private stopUnwanted({ callers, documents, work }: Flight): void {
    if (callers === 0 && !(work.begun && documents.size > 0)) {
      work.stop.abort(new DOMException("Nobody waits for this TikZ figure", "AbortError"));
    }
  }

  /** Call when a document closed or left the workspace: no figure is compiled for it any longer. */
  documentGone(documentPath: string): void {
    for (const flight of this.flights.values()) {
      if (flight.documents.delete(documentPath)) {
        this.stopUnwanted(flight);
      }
    }
  }

  private start(
    key: string,
    request: TikzRenderRequest,
    context: FigureContext,
    priority: number,
  ): Flight {
    const work: FigureWork = {
      refresh: request.cachePolicy === "refresh",
      priority,
      stop: new AbortController(),
      begun: false,
    };
    const produced = this.produce(key, request, context, work);
    const ended = Promise.allSettled([produced]).then(() => {
      this.flights.delete(key);
    });
    const flight: Flight = { work, produced, ended, callers: 0, documents: new Set() };
    this.flights.set(key, flight);
    return flight;
  }

  private async produce(
    key: string,
    request: TikzRenderRequest,
    context: FigureContext,
    work: FigureWork,
  ): Promise<ProducedFigure> {
    if (work.refresh) {
      if (this.answered.delete(key)) {
        this.options.invalidated([key]);
      }
    } else {
      const answered = this.answered.get(key)?.produced;
      if (answered !== undefined) {
        return answered;
      }
      const stored = await storedFigure(key, context.config);
      if (stored !== undefined) {
        const produced = { outcome: stored.figure, lookups: stored.lookups };
        await this.answer(key, context, produced);
        return produced;
      }
    }

    const { signal } = work.stop;
    signal.throwIfAborted();
    const queued = this.options.enqueue(
      async (turn) => {
        work.begun = true;
        return await compileFigure(request, context.config, context.templateHash, turn);
      },
      { priority: work.priority, signal },
    );
    work.queued = queued;
    const { result, lookups } = await queued.result;
    const outcome = result.ok
      ? await storeFigure(key, context.config, result.html, lookups)
      : result;
    const produced = { outcome, lookups };
    // A failed rebuild leaves the stored figure, which answers the next request.
    await this.answer(key, context, produced, outcome.ok || !work.refresh);
    return produced;
  }

  /** Watches the files of a key, and keeps its answer until one of them changes. */
  private async answer(
    key: string,
    context: FigureContext,
    produced: ProducedFigure,
    keep = true,
  ): Promise<void> {
    const current = await this.currentContext().catch(() => undefined);
    if (current?.identity !== context.identity) {
      return; // The template or a setting changed during the work.
    }
    const figure: AnsweredFigure = {
      produced: keep && lasts(produced.outcome) ? produced : undefined,
      stopWatch: this.watches.observe(
        produced.lookups,
        () => {
          this.answered.delete(key);
          this.options.invalidated([key]);
        },
        () => {
          figure.produced = undefined;
        },
      ),
    };
    this.answered.set(key, figure);
  }
}

function storedMarkup(html: string, htmlPath: string): string {
  const svg = figureMarkup(html);
  if (svg === undefined) {
    throw new Error(
      `The stored TikZ render ${htmlPath} holds no figure. Rebuild the figure to replace it.`,
    );
  }
  return svg;
}

/** The file that the lightbox shows: another file for another figure of the key. */
async function lightboxFile(
  key: string,
  { cacheDir }: TikzRenderConfig,
  svg: string,
): Promise<string> {
  const svgPath = path.join(cacheDir, `lightbox-${sha1(`${key}\0${svg}`)}.svg`);
  if (!(await isFile(svgPath))) {
    await writeFileAtomic(svgPath, `<?xml version="1.0" encoding="UTF-8"?>\n${svg}\n`);
  }
  return svgPath;
}

function storedPaths(key: string, { cacheDir }: TikzRenderConfig) {
  return {
    html: path.join(cacheDir, `render-${key}.html`),
    lookups: path.join(cacheDir, `render-${key}.lookups.jsonl`),
  };
}

/** The figure that an earlier compile left in the cache directory, if its files did not change. */
async function storedFigure(
  key: string,
  config: TikzRenderConfig,
): Promise<{ figure: StoredFigure; lookups: InputLookup[] } | undefined> {
  const paths = storedPaths(key, config);
  if (!(await isFile(paths.html)) || !(await isFile(paths.lookups))) {
    return undefined;
  }
  const lookups = parseLookups(await readFile(paths.lookups, "utf8"));
  if (!(await lookupsHold(lookups))) {
    return undefined;
  }
  const svg = storedMarkup(await readFile(paths.html, "utf8"), paths.html);
  return {
    figure: { ok: true, htmlPath: paths.html, svgPath: await lightboxFile(key, config, svg) },
    lookups,
  };
}

async function storeFigure(
  key: string,
  config: TikzRenderConfig,
  html: string,
  lookups: readonly InputLookup[],
): Promise<StoredFigure> {
  await mkdir(config.cacheDir, { recursive: true });
  const paths = storedPaths(key, config);
  const svgPath = await lightboxFile(key, config, storedMarkup(html, paths.html));
  // The HTML is the last file, so a figure never has the lookups of an older one.
  await writeFileAtomic(paths.lookups, lookups.map((lookup) => JSON.stringify(lookup)).join("\n"));
  await writeFileAtomic(paths.html, html);
  return { ok: true, htmlPath: paths.html, svgPath };
}
