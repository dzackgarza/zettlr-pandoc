import { describeProbe, probeTool } from "@dzack/external-process/probe-tool";
import { describeOutcome, runProcess } from "@dzack/external-process/run-process";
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

/**
 * Compiles one figure. The process group stops when `signal` aborts, and the
 * call then rejects with the reason of the signal.
 */
export async function compileFigure(
  request: TikzRenderRequest,
  config: TikzRenderConfig,
  templateHash: string,
  { signal, osPriority }: CompileTurn,
): Promise<CompiledFigure> {
  const env = config.env;

  const missing: string[] = [];
  for (const tool of REQUIRED_TOOLS) {
    const probe = await probeTool(tool, env);
    signal.throwIfAborted();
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
      result: {
        ok: false,
        kind: "toolchain-probe-failed",
        tool,
        cause: describeProbe(tool, probe),
        code,
      },
      lookups: [],
    };
  }
  if (missing.length > 0) {
    return { result: { ok: false, kind: "missing-tools", missing }, lookups: [] };
  }

  await mkdir(config.cacheDir, { recursive: true });

  const figure =
    request.kind === "raw"
      ? `${request.source.trim()}\n`
      : request.language === "tikzcd"
        ? `\\begin{tikzcd}\n${request.source}\n\\end{tikzcd}\n`
        : `\`\`\`tikz\n${request.source}\n\`\`\`\n`;
  // The filter takes the commands of a figure from the raw TeX before it.
  const { definitions = "" } = request;
  const markdown = definitions === "" ? figure : `${definitions}\n\n${figure}`;

  const filterPath = path.join(config.tikzAssetDir, TIKZ_FILTER);
  const scratchDir = await mkdtemp(path.join(tmpdir(), "tikz-render-"));
  activeScratchDirs.add(scratchDir);
  const lookupsFile = path.join(scratchDir, "input-lookups.jsonl");
  const renderEnv: NodeJS.ProcessEnv = {
    ...env,
    TMPDIR: scratchDir,
    PANDOC_DIR: config.tikzAssetDir,
    FIGURE_TEMPLATE_FILE: config.templatePath,
    FIGURE_STYLES_DIR: path.join(path.dirname(path.dirname(config.templatePath)), "styles"),
    FIGURES_SOURCE_DIR: figuresSourceDir(config),
    SVG_DIR: config.cacheDir,
    FIGURES_DIR: config.cacheDir,
    PANDOC_DOC_PATH: request.docPath,
    TIKZ_RENDER_CONTEXT_HASH: templateHash,
    TIKZ_FORCE_REBUILD: request.cachePolicy === "refresh" ? "1" : "0",
    TIKZ_INPUT_LOOKUPS_FILE: lookupsFile,
  };

  let lookups: InputLookup[] = [];
  const outcome = await runProcess({
    command: "pandoc",
    args: ["-f", "markdown", "-t", "html", "--lua-filter", filterPath],
    env: renderEnv,
    input: markdown,
    timeLimitMs: config.timeoutMs,
    waitForGroup: true,
    signal,
    osPriority,
  })
    .then(async (ended) => {
      if (await isFile(lookupsFile)) {
        lookups = parseLookups(await readFile(lookupsFile, "utf8"));
      }
      return ended;
    })
    .finally(async () => {
      activeScratchDirs.delete(scratchDir);
      await rm(scratchDir, { recursive: true });
    });

  if (outcome.ended === "not-started") {
    throw new Error(`tikz-render: ${describeOutcome("pandoc", outcome)}`);
  }

  if (outcome.ended === "timeout") {
    return {
      result: {
        ok: false,
        kind: "render-timeout",
        timeoutMs: config.timeoutMs,
        log: outcome.stderr,
      },
      lookups,
    };
  }

  if (outcome.ended === "signal") {
    return {
      result: {
        ok: false,
        kind: "render-terminated",
        signal: outcome.signal,
        log: outcome.stderr,
      },
      lookups,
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
    return { result: { ok: false, kind: "compile-error", errors, log: outcome.stderr }, lookups };
  }

  if (outcome.code !== 0) {
    return { result: { ok: false, kind: "pandoc-error", log: outcome.stderr }, lookups };
  }

  if (figureMarkup(outcome.stdout) === undefined) {
    return {
      result: { ok: false, kind: "compile-error", errors: [], log: outcome.stderr },
      lookups,
    };
  }
  return { result: { ok: true, html: outcome.stdout }, lookups };
}
