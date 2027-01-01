import { describeProbe, probeTool } from "@dzack/external-process/probe-tool";
import {
  describeOutcome,
  type ProcessOutcome,
  runProcess,
} from "@dzack/external-process/run-process";
import type { TikzCompileError, TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { rmSync } from "fs";
import { mkdir, mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { type InputLookup, isFile, parseLookups } from "../input-lookups";
import {
  figuresSourceDir,
  TIKZ_FILTER,
  type TikzRenderConfig,
  type TikzRenderResult,
} from "../tikz-render";

const REQUIRED_TOOLS = ["pandoc", "lualatex", "pdf2svg"];

const ERROR_MARKER_RE = /^\[tikzcd-figure-error\] (\d+)\|([^|]*)\|(.*)$/;

/** The filter's line for a TeX that read the template and waits for the figure. */
const TEMPLATE_LOADED_RE = /^\[tikzcd-template-loaded\]$/m;

const activeScratchDirs = new Set<string>();

process.on("exit", () => {
  for (const scratchDir of activeScratchDirs) {
    rmSync(scratchDir, { recursive: true, maxRetries: 5, retryDelay: 20 });
  }
});

export type TikzFailure = Extract<TikzRenderResult, { ok: false }>;

export interface CompiledFigure {
  result: { ok: true; html: string } | TikzFailure;
  /** The files that the filter looked up, also for a compile that failed. */
  lookups: InputLookup[];
}

/** What the queue gives a compile whose turn it is. */
export interface CompileTurn {
  /** Aborts when the compile is not needed any longer. */
  signal: AbortSignal;
  /** The share of the processors, a value of `os.constants.priority`. */
  osPriority?: number;
}

/** The SVG element of the filter's HTML. */
export function figureMarkup(html: string): string | undefined {
  return html.match(/<svg[\s\S]*?<\/svg>/)?.[0];
}

/** The text that a figure compiles with, which the filter reads as Markdown. */
function figureMarkdown(request: TikzRenderRequest): string {
  const figure =
    request.kind === "raw"
      ? `${request.source.trim()}\n`
      : request.language === "tikzcd"
        ? `\\begin{tikzcd}\n${request.source}\n\\end{tikzcd}\n`
        : `\`\`\`tikz\n${request.source}\n\`\`\`\n`;
  // The filter takes the commands of a figure from the raw TeX before it.
  const { definitions = "" } = request;
  return definitions === "" ? figure : `${definitions}\n\n${figure}`;
}

/** The failure of the first tool that the filter cannot run, if there is one. */
async function toolFailure(env: NodeJS.ProcessEnv): Promise<TikzFailure | undefined> {
  const missing: string[] = [];
  for (const tool of REQUIRED_TOOLS) {
    const probe = await probeTool(tool, env);
    if (probe.status === "available") {
      continue;
    }
    if (probe.status === "not-started" && probe.reason === "absent") {
      missing.push(tool);
      continue;
    }
    const code =
      probe.status === "not-started"
        ? probe.reason === "not-executable"
          ? "EACCES"
          : probe.reason === "failed"
            ? probe.code
            : undefined
        : undefined;
    return {
      ok: false,
      kind: "toolchain-probe-failed",
      tool,
      cause: describeProbe(tool, probe),
      code,
    };
  }
  return missing.length > 0 ? { ok: false, kind: "missing-tools", missing } : undefined;
}

export interface FigureJobOptions {
  config: TikzRenderConfig;
  templateHash: string;
  /** The document of the figure: TeX looks for files in its directory. */
  docPath: string;
  /** The filter compiles the figure also when the cache has it. */
  refresh: boolean;
  /**
   * TeX reads the template before the text of the figure is there. Without it,
   * TeX starts when the filter has a figure that is not in the cache.
   */
  preload: boolean;
  osPriority?: number;
}

/**
 * One run of the filter's figure job. It starts without the text of the
 * figure, so LuaLaTeX can wait for the text with the template already read:
 * the method of the LaTeX package tex-fast-recompile.
 */
export class FigureJob {
  /**
   * Whether TeX waits for the text now. False when the job ended first, or
   * took longer to read the template than a compile may take.
   */
  readonly loaded: Promise<boolean>;
  private readonly text = Promise.withResolvers<string>();
  private readonly stopped = new AbortController();
  private readonly ended: Promise<
    { outcome: ProcessOutcome; lookups: InputLookup[] } | TikzFailure
  >;

  constructor(private readonly options: FigureJobOptions) {
    const loaded = Promise.withResolvers<boolean>();
    this.loaded = loaded.promise;
    const limit = setTimeout(() => {
      loaded.resolve(false);
    }, options.config.timeoutMs);
    this.ended = this.run(() => {
      loaded.resolve(true);
    });
    void Promise.allSettled([this.ended]).then(() => {
      loaded.resolve(false);
    });
    void loaded.promise.then(() => {
      clearTimeout(limit);
    });
  }

  /** Stops the program. Resolves when none of its processes runs. */
  async stop(reason = new DOMException("Nobody needs this TikZ job", "AbortError")): Promise<void> {
    this.stopped.abort(reason);
    await Promise.allSettled([this.ended]);
  }

  private async run(
    templateLoaded: () => void,
  ): Promise<{ outcome: ProcessOutcome; lookups: InputLookup[] } | TikzFailure> {
    const { config, templateHash, docPath, refresh, preload, osPriority } = this.options;
    const { signal } = this.stopped;
    const failure = await toolFailure(config.env);
    signal.throwIfAborted();
    if (failure !== undefined) {
      return failure;
    }

    await mkdir(config.cacheDir, { recursive: true });
    const scratchDir = await mkdtemp(path.join(tmpdir(), "tikz-render-"));
    activeScratchDirs.add(scratchDir);
    const lookupsFile = path.join(scratchDir, "input-lookups.jsonl");
    const env: NodeJS.ProcessEnv = {
      ...config.env,
      TMPDIR: scratchDir,
      PANDOC_DIR: config.tikzAssetDir,
      FIGURE_TEMPLATE_FILE: config.templatePath,
      FIGURE_STYLES_DIR: path.join(path.dirname(path.dirname(config.templatePath)), "styles"),
      FIGURES_SOURCE_DIR: figuresSourceDir(config),
      SVG_DIR: config.cacheDir,
      FIGURES_DIR: config.cacheDir,
      PANDOC_DOC_PATH: docPath,
      TIKZ_RENDER_CONTEXT_HASH: templateHash,
      TIKZ_FORCE_REBUILD: refresh ? "1" : "0",
      TIKZ_INPUT_LOOKUPS_FILE: lookupsFile,
      TIKZ_PRELOAD: preload ? "1" : "0",
    };
    try {
      const outcome = await runProcess({
        command: "pandoc",
        args: ["lua", path.join(config.tikzAssetDir, TIKZ_FILTER)],
        env,
        input: this.text.promise,
        timeLimitMs: config.timeoutMs,
        waitForGroup: true,
        signal,
        osPriority,
        onStderr: (stderr) => {
          if (TEMPLATE_LOADED_RE.test(stderr)) {
            templateLoaded();
          }
        },
      });
      const lookups = (await isFile(lookupsFile))
        ? parseLookups(await readFile(lookupsFile, "utf8"))
        : [];
      return { outcome, lookups };
    } finally {
      activeScratchDirs.delete(scratchDir);
      await rm(scratchDir, { recursive: true });
    }
  }

  /**
   * Compiles the figure. The program stops when `signal` aborts, and the call
   * then rejects with the reason of the signal.
   */
  async finish(request: TikzRenderRequest, signal: AbortSignal): Promise<CompiledFigure> {
    const abort = (): void => {
      void this.stop(signal.reason);
    };
    if (signal.aborted) {
      abort();
    }
    signal.addEventListener("abort", abort, { once: true });
    this.text.resolve(figureMarkdown(request));
    const ended = await this.ended.finally(() => {
      signal.removeEventListener("abort", abort);
    });
    return "ok" in ended
      ? { result: ended, lookups: [] }
      : {
          result: figureResult(request, this.options.config, ended.outcome),
          lookups: ended.lookups,
        };
  }
}

function figureResult(
  request: TikzRenderRequest,
  config: TikzRenderConfig,
  outcome: ProcessOutcome,
): CompiledFigure["result"] {
  if (outcome.ended === "not-started") {
    throw new Error(`tikz-render: ${describeOutcome("pandoc", outcome)}`);
  }

  if (outcome.ended === "timeout") {
    return {
      ok: false,
      kind: "render-timeout",
      timeoutMs: config.timeoutMs,
      log: outcome.stderr,
    };
  }

  if (outcome.ended === "signal") {
    return {
      ok: false,
      kind: "render-terminated",
      signal: outcome.signal,
      log: outcome.stderr,
    };
  }

  const errors: TikzCompileError[] = [];
  for (const line of outcome.stderr.split("\n")) {
    const match = ERROR_MARKER_RE.exec(line);
    if (match !== null) {
      const reportedLine = Number(match[1]);
      const line =
        request.kind === "fence" && request.language === "tikzcd"
          ? Math.max(1, reportedLine - 1)
          : reportedLine;
      errors.push({ line, message: match[2], sourceLine: match[3] });
    }
  }

  if (errors.length > 0) {
    return { ok: false, kind: "compile-error", errors, log: outcome.stderr };
  }

  if (outcome.code !== 0) {
    return { ok: false, kind: "pandoc-error", log: outcome.stderr };
  }

  if (figureMarkup(outcome.stdout) === undefined) {
    return { ok: false, kind: "compile-error", errors: [], log: outcome.stderr };
  }
  return { ok: true, html: outcome.stdout };
}
