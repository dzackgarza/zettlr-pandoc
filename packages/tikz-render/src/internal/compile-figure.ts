import { describeProbe, probeTool } from "@dzack/external-process/probe-tool";
import {
  describeOutcome,
  type ProcessOutcome,
  type ProcessRequest,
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

/** The filter's line for a TeX that read the template and waits for figures. */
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

/** What a program of the filter runs with. */
export interface FilterOptions {
  config: TikzRenderConfig;
  templateHash: string;
  /** The document of the figure: TeX looks for files in its directory. */
  docPath: string;
  osPriority?: number;
}

/** Runs `pandoc lua tikzcd.lua` with a directory of its own for temporary files. */
async function runFilter<T>(
  { config, templateHash, docPath, osPriority }: FilterOptions,
  program: (
    scratchDir: string,
    request: Pick<ProcessRequest, "command" | "args" | "env" | "waitForGroup" | "osPriority">,
  ) => Promise<T>,
): Promise<T> {
  await mkdir(config.cacheDir, { recursive: true });
  const scratchDir = await mkdtemp(path.join(tmpdir(), "tikz-render-"));
  activeScratchDirs.add(scratchDir);
  try {
    return await program(scratchDir, {
      command: "pandoc",
      args: ["lua", path.join(config.tikzAssetDir, TIKZ_FILTER)],
      env: {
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
      },
      waitForGroup: true,
      osPriority,
    });
  } finally {
    activeScratchDirs.delete(scratchDir);
    // The TeX of a figure is not in the group of the job. It ends with the job
    // and can write until then.
    await rm(scratchDir, { recursive: true, maxRetries: 10, retryDelay: 50 });
  }
}

/**
 * A LuaLaTeX that has read the template. Each figure job that gets its folder
 * has it make a copy of itself, and the copy compiles the figure.
 */
export class LoadedTemplate {
  /** The folder for `compileFigure`, or undefined when TeX could not read the template. */
  readonly folder: Promise<string | undefined>;
  /** TeX read the template and ended later, and nobody stopped it. */
  lost = false;
  private readonly stopped = new AbortController();
  private readonly ended: Promise<unknown>;

  constructor(options: FilterOptions) {
    const folder = Promise.withResolvers<string | undefined>();
    this.folder = folder.promise;
    let loaded = false;
    const limit = setTimeout(() => {
      void this.stop();
    }, options.config.timeoutMs);
    this.ended = Promise.allSettled([
      runFilter(options, async (scratchDir, program) => {
        await runProcess({
          ...program,
          env: { ...program.env, TIKZ_TEX_SERVE: "1", TIKZ_TEX_FOLDER: scratchDir },
          input: new Promise<string>(() => {}), // TeX ends with its input.
          timeLimitMs: "none",
          signal: this.stopped.signal,
          onStderr: (stderr) => {
            if (TEMPLATE_LOADED_RE.test(stderr)) {
              clearTimeout(limit);
              loaded = true;
              folder.resolve(scratchDir);
            }
          },
        });
      }),
    ]).then(() => {
      clearTimeout(limit);
      this.lost = loaded && !this.stopped.signal.aborted;
      folder.resolve(undefined);
    });
  }

  /** Stops the program. Resolves when none of its processes runs. */
  async stop(): Promise<void> {
    this.stopped.abort(new DOMException("No figure needs this template", "AbortError"));
    await this.ended;
  }
}

/**
 * Runs the figure job of the filter. It stops when `signal` aborts, and the
 * call then rejects with the reason of the signal.
 *
 * @param  {TikzRenderRequest}  request    The figure
 * @param  {FilterOptions}      options    What the filter runs with
 * @param  {AbortSignal}        signal     Stops the job
 * @param  {string}             texFolder  The folder of a loaded template.
 *                                         Without it the job reads the template.
 */
export async function compileFigure(
  request: TikzRenderRequest,
  options: FilterOptions,
  signal: AbortSignal,
  texFolder = "",
): Promise<CompiledFigure> {
  const failure = await toolFailure(options.config.env);
  signal.throwIfAborted();
  if (failure !== undefined) {
    return { result: failure, lookups: [] };
  }
  return await runFilter(options, async (scratchDir, program) => {
    const lookupsFile = path.join(scratchDir, "input-lookups.jsonl");
    const outcome = await runProcess({
      ...program,
      env: {
        ...program.env,
        TIKZ_FORCE_REBUILD: request.cachePolicy === "refresh" ? "1" : "0",
        TIKZ_INPUT_LOOKUPS_FILE: lookupsFile,
        TIKZ_TEX_FOLDER: texFolder,
      },
      input: figureMarkdown(request),
      timeLimitMs: options.config.timeoutMs,
      signal,
    });
    const lookups = (await isFile(lookupsFile))
      ? parseLookups(await readFile(lookupsFile, "utf8"))
      : [];
    return { result: figureResult(request, options.config, outcome), lookups };
  });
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
