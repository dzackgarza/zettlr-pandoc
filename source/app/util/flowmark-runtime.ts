/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Flowmark process runtime
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The single main-process execution seam for Flowmark.
 *                  Formatting and linting run the `flowmark` and
 *                  `flowmark-lint` commands of the uv tool selected
 *                  by the startup installation check
 *                  (flowmark-update.ts).  Nothing in Zettlr owns a Markdown
 *                  grammar.
 *
 * END HEADER
 */

import { describeOutcome, runProcess } from "@dzack/external-process/run-process";
import { existsSync } from "fs";
import path from "path";
import { z } from "zod";

export type FlowmarkProcessFailureKind = "flowmark-absent" | "flowmark-error" | "flowmark-timeout";

export type FlowmarkProcessResult =
  | { ok: true; stdout: string; stderr: string }
  | { ok: false; kind: FlowmarkProcessFailureKind; message: string };

/** Locate a packaged/development external-linter process plugin. */
export function externalLinterPluginPath(filename: string): string {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath !== undefined) {
    const packaged = path.join(resourcesPath, "linter-plugins", filename);
    if (existsSync(packaged)) {
      return packaged;
    }
  }
  return path.resolve("linter-plugins", filename);
}

/**
 * The Python interpreter of the installed `flowmark` uv tool. A process
 * plugin that imports Flowmark (LanguageTool's) runs under it, so it sees the
 * same Flowmark as the `flowmark` and `flowmark-lint` commands.
 */
export async function flowmarkToolPython(): Promise<string> {
  toolPython ??= locateToolPython();
  try {
    return await toolPython;
  } catch (error) {
    toolPython = undefined;
    throw error;
  }
}

// uv derives its tool directory from the environment of this process, which
// does not change while the app runs. One `uv tool dir` process answers for
// the session; a failed one is asked again.
let toolPython: Promise<string> | undefined;

async function locateToolPython(): Promise<string> {
  const outcome = await runFlowmarkProcess({
    command: "uv",
    argv: ["tool", "dir"],
    timeoutMs: 30_000,
  });
  if (!outcome.ok) {
    throw new Error(`Cannot locate the uv tool directory: ${outcome.message}`);
  }
  return path.join(outcome.stdout.trim(), "flowmark", "bin", "python");
}

// PEP 610 records the source of a direct install, for a Git install the
// resolved commit, in the distribution's direct_url.json.
const INSTALL_IDENTITY_SCRIPT = [
  "import importlib.metadata as m, json",
  "try:",
  '    d = m.distribution("flowmark")',
  "except m.PackageNotFoundError:",
  '    print("null")',
  "else:",
  '    raw = d.read_text("direct_url.json")',
  '    print(json.dumps({"version": d.version, "source": None if raw is None else json.loads(raw)}, sort_keys=True))',
].join("\n");

const installation = z.object({
  version: z.string().min(1),
  source: z.union([
    z.null(),
    z.object({ url: z.string(), dir_info: z.object({ editable: z.boolean().optional() }) }),
    z.object({ url: z.string(), vcs_info: z.object({ commit_id: z.string() }) }),
    z.object({ url: z.string(), archive_info: z.object({}) }),
  ]),
});

export async function readFlowmarkInstallation(
  python: string,
  run = runFlowmarkProcess,
): Promise<{ identity: string; editable: boolean } | undefined> {
  const outcome = await run({
    command: python,
    argv: ["-c", INSTALL_IDENTITY_SCRIPT],
    timeoutMs: 30_000,
  });
  if (!outcome.ok) {
    if (outcome.kind === "flowmark-absent") return undefined;
    throw new Error(`Cannot identify Flowmark at ${python}: ${outcome.message}`);
  }
  const identity = outcome.stdout.trim();
  const record = installation.nullable().parse(JSON.parse(identity));
  if (record === null) return undefined;
  const source = record.source;
  return {
    identity,
    editable: source !== null && "dir_info" in source && source.dir_info.editable === true,
  };
}

/** Retain the complete source metadata, including the resolved Git commit, in the lint key. */
export async function flowmarkInstallIdentity(): Promise<string> {
  const python = await flowmarkToolPython();
  const installed = await readFlowmarkInstallation(python);
  if (!installed) throw new Error(`Flowmark is not installed at ${python}`);
  return installed.identity;
}

export interface FlowmarkProcessOptions {
  command: string;
  argv: string[];
  input?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** An abort stops the process; the promise then rejects with the reason. */
  signal?: AbortSignal;
}

/**
 * Run one Flowmark process with bounded lifetime and captured stdio.
 *
 * The process is spawned without a shell through `runProcess`. On timeout the
 * process and the processes that it started (the Pandoc of `flowmark-lint`)
 * receive SIGTERM, then SIGKILL after a short grace, and the promise resolves
 * only after the child has actually closed.
 */
export async function runFlowmarkProcess(
  options: FlowmarkProcessOptions,
): Promise<FlowmarkProcessResult> {
  const outcome = await runProcess({
    command: options.command,
    args: options.argv,
    env: options.env ?? process.env,
    input: options.input,
    timeLimitMs: options.timeoutMs,
    waitForGroup: false,
    signal: options.signal,
  });
  switch (outcome.ended) {
    case "exit":
      if (outcome.code === 0) {
        return { ok: true, stdout: outcome.stdout, stderr: outcome.stderr };
      }
      return {
        ok: false,
        kind: "flowmark-error",
        message: outcome.stderr.trim() || describeOutcome(options.command, outcome),
      };
    case "timeout":
      return {
        ok: false,
        kind: "flowmark-timeout",
        message: describeOutcome(options.command, outcome),
      };
    case "not-started":
      return {
        ok: false,
        kind: outcome.reason === "absent" ? "flowmark-absent" : "flowmark-error",
        message: describeOutcome(options.command, outcome),
      };
    case "signal":
      return {
        ok: false,
        kind: "flowmark-error",
        message: describeOutcome(options.command, outcome),
      };
  }
}
