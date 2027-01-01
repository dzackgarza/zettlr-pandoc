import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn } from "child_process";
import { stat } from "fs/promises";
import { setProgramPriority } from "./os-priority";

export const KILL_GRACE_MS = 2_000;

export type TimeLimit = number | "none";

export interface ProcessRequest {
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  cwd?: string;
  /** The standard input. A program can start before its input is there. */
  input?: string | Promise<string>;
  /** The time that the program may take, from when its whole input is there. */
  timeLimitMs: TimeLimit;
  waitForGroup: boolean;
  /**
   * Stops the process and every process of its group. The run then rejects
   * with the reason of the signal, after the group has ended.
   */
  signal?: AbortSignal;
  /**
   * The share of the processors for the program and what it starts, a value
   * of `os.constants.priority`. Absent: the share of the caller.
   */
  osPriority?: number;
  /** Gets the standard error so far, each time that the program writes to it. */
  onStderr?: (stderr: string) => void;
}

export type NotStarted =
  | { reason: "absent" }
  | { reason: "not-executable" }
  | { reason: "no-working-directory"; cwd: string; message: string }
  | { reason: "failed"; code: string; message: string };

export type ProcessOutcome =
  | { ended: "exit"; code: number; stdout: string; stderr: string }
  | { ended: "signal"; signal: NodeJS.Signals; stdout: string; stderr: string }
  | { ended: "timeout"; timeLimitMs: number; stdout: string; stderr: string }
  | ({ ended: "not-started" } & NotStarted);
const activeRuns = new Set<ChildProcess>();

function signalGroup(run: ChildProcess, signal: NodeJS.Signals): void {
  if (run.pid === undefined) {
    return;
  }
  try {
    process.kill(-run.pid, signal);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) {
      throw error;
    }
  }
}

/**
 * Whether the group still has a process. The kernel answers for the group
 * itself: signal 0 finds a member or gives ESRCH. macOS gives EPERM for a
 * group that has only ended processes left.
 */
function groupHasMembers(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH" || code === "EPERM") return false;
    throw error;
  }
}

const activeServers = new Set<ChildProcess>();

process.on("exit", () => {
  for (const run of activeRuns) {
    signalGroup(run, "SIGKILL");
  }
  // A server can have processes outside of its group, which it stops itself.
  for (const server of activeServers) {
    signalGroup(server, "SIGTERM");
  }
});

function notStarted(error: NodeJS.ErrnoException): NotStarted {
  if (error.code === "ENOENT") {
    return { reason: "absent" };
  }
  if (error.code === "EACCES") {
    return { reason: "not-executable" };
  }
  if (error.code === undefined) {
    throw new Error(
      `A child process failed to start with an error that has no errno code: ${error.message}`,
    );
  }
  return { reason: "failed", code: error.code, message: error.message };
}

export async function runProcess(request: ProcessRequest): Promise<ProcessOutcome> {
  if (request.cwd !== undefined) {
    const folder = await stat(request.cwd).catch((error: NodeJS.ErrnoException) => error);
    if (folder instanceof Error || !folder.isDirectory()) {
      return {
        ended: "not-started",
        reason: "no-working-directory",
        cwd: request.cwd,
        message: folder instanceof Error ? folder.message : `${request.cwd} is not a folder`,
      };
    }
  }

  request.signal?.throwIfAborted();
  return await new Promise<ProcessOutcome>((resolve, reject) => {
    const child = spawn(request.command, [...request.args], {
      env: request.env,
      cwd: request.cwd,
      shell: false,
      detached: true,
      stdio: [request.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    activeRuns.add(child);
    if (child.pid !== undefined && request.osPriority !== undefined) {
      setProgramPriority(child.pid, request.osPriority);
    }

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let graceTimer: NodeJS.Timeout | undefined;
    let groupTimer: NodeJS.Timeout | undefined;
    let closed: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    let forceKill = false;
    let settled = false;
    const stopGroup = (): void => {
      signalGroup(child, "SIGTERM");
      graceTimer = setTimeout(() => {
        forceKill = true;
        signalGroup(child, "SIGKILL");
      }, KILL_GRACE_MS);
    };
    let limitTimer: NodeJS.Timeout | undefined;
    const startLimit = (): void => {
      if (request.timeLimitMs !== "none" && !settled && !aborted) {
        limitTimer = setTimeout(() => {
          timedOut = true;
          stopGroup();
        }, request.timeLimitMs);
      }
    };
    const onAbort = (): void => {
      if (timedOut) return;
      aborted = true;
      clearTimeout(limitTimer);
      stopGroup();
    };
    request.signal?.addEventListener("abort", onAbort, { once: true });
    const settle = (outcome: ProcessOutcome): void => {
      settled = true;
      activeRuns.delete(child);
      clearTimeout(limitTimer);
      clearTimeout(graceTimer);
      clearTimeout(groupTimer);
      request.signal?.removeEventListener("abort", onAbort);
      if (aborted) {
        reject(request.signal?.reason);
      } else {
        resolve(outcome);
      }
    };
    const finishWhenGroupStops = (): void => {
      if (settled || closed === undefined || child.pid === undefined) return;
      const { code, signal } = closed;
      if (
        (request.waitForGroup || timedOut || aborted || signal !== null) &&
        groupHasMembers(child.pid)
      ) {
        if (forceKill) signalGroup(child, "SIGKILL");
        groupTimer = setTimeout(finishWhenGroupStops, 25);
        return;
      }
      if (timedOut && request.timeLimitMs !== "none") {
        settle({ ended: "timeout", timeLimitMs: request.timeLimitMs, stdout, stderr });
      } else if (signal !== null) {
        settle({ ended: "signal", signal, stdout, stderr });
      } else if (code !== null) {
        settle({ ended: "exit", code, stdout, stderr });
      } else {
        throw new Error("Child process closed without an exit code or signal: " + request.command);
      }
    };

    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
      request.onStderr?.(stderr);
    });
    child.once("error", (error: NodeJS.ErrnoException) => {
      if (child.pid !== undefined) {
        throw new Error(`${request.command} gave an error after its start: ${error.message}`);
      }
      settle({ ended: "not-started", ...notStarted(error) });
    });
    child.once("exit", (_code, signal) => {
      if (signal !== null && !timedOut && !aborted) {
        clearTimeout(limitTimer);
        forceKill = true;
        signalGroup(child, "SIGKILL");
      }
    });
    child.once("close", (code, signal) => {
      if (child.pid === undefined) return;
      closed = { code, signal };
      finishWhenGroupStops();
    });
    const { stdin } = child;
    stdin?.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") {
        throw error;
      }
    });
    const { input } = request;
    if (input instanceof Promise) {
      void input.then((text) => {
        startLimit();
        stdin?.end(text);
      });
    } else {
      startLimit();
      stdin?.end(input);
    }
  });
}

/** A program that runs until someone stops it, such as a language server. */
export interface StartedProcess {
  ended: "not-yet";
  stdin: ChildProcessWithoutNullStreams["stdin"];
  stdout: ChildProcessWithoutNullStreams["stdout"];
  /**
   * Resolves when the program has ended and closed its streams. The outcome
   * has the end of the standard error; the standard output is the caller's.
   */
  outcome: Promise<Extract<ProcessOutcome, { ended: "exit" | "signal" }>>;
  /** SIGTERM for the group of the program, and SIGKILL after the grace. */
  stop: () => void;
}

/** The part of the standard error of a server that its outcome keeps. */
const SERVER_STDERR_LENGTH = 8_192;

export async function startProcess(
  request: Pick<ProcessRequest, "command" | "args" | "env" | "osPriority">,
): Promise<StartedProcess | ({ ended: "not-started" } & NotStarted)> {
  const child = spawn(request.command, [...request.args], {
    env: request.env,
    shell: false,
    detached: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (child.pid !== undefined && request.osPriority !== undefined) {
    setProgramPriority(child.pid, request.osPriority);
  }
  const failure = await new Promise<NodeJS.ErrnoException | undefined>((resolve) => {
    child.once("spawn", () => {
      resolve(undefined);
    });
    child.once("error", resolve);
  });
  if (failure !== undefined) {
    return { ended: "not-started", ...notStarted(failure) };
  }
  activeServers.add(child);
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + String(chunk)).slice(-SERVER_STDERR_LENGTH);
  });
  let killTimer: NodeJS.Timeout | undefined;
  const outcome = new Promise<Extract<ProcessOutcome, { ended: "exit" | "signal" }>>((resolve) => {
    child.once("close", (code, signal) => {
      clearTimeout(killTimer);
      activeServers.delete(child);
      resolve(
        signal === null
          ? { ended: "exit", code: code ?? 0, stdout: "", stderr }
          : { ended: "signal", signal, stdout: "", stderr },
      );
    });
  });
  return {
    ended: "not-yet",
    stdin: child.stdin,
    stdout: child.stdout,
    outcome,
    stop: () => {
      signalGroup(child, "SIGTERM");
      killTimer ??= setTimeout(() => {
        signalGroup(child, "SIGKILL");
      }, KILL_GRACE_MS);
    },
  };
}

export function describeOutcome(command: string, outcome: ProcessOutcome): string {
  switch (outcome.ended) {
    case "exit": {
      const text = outcome.stderr.trim();
      return `${command} ended with exit code ${outcome.code}${text === "" ? "" : `: ${text}`}`;
    }
    case "signal":
      return `${command} was stopped by the signal ${outcome.signal}`;
    case "timeout":
      return `${command} did not end within ${formatDuration(outcome.timeLimitMs)}`;
    case "not-started":
      return describeNotStarted(command, outcome);
  }
}

export function describeNotStarted(command: string, cause: NotStarted): string {
  switch (cause.reason) {
    case "absent":
      return `${command} is not on the PATH`;
    case "not-executable":
      return `${command} is on the PATH but not executable`;
    case "no-working-directory":
      return `${command} did not start: its working folder ${cause.cwd} cannot be used (${cause.message})`;
    case "failed":
      return `${command} did not start (${cause.code}: ${cause.message})`;
  }
}

export function formatDuration(milliseconds: number): string {
  return milliseconds % 1000 === 0 ? `${milliseconds / 1000} s` : `${milliseconds} ms`;
}

export type ProcessExit = Extract<ProcessOutcome, { ended: "exit" }>;

export function requireExit(command: string, outcome: ProcessOutcome): ProcessExit {
  if (outcome.ended === "exit") {
    return outcome;
  }
  throw new Error(describeOutcome(command, outcome));
}

export function requireSuccess(command: string, outcome: ProcessOutcome): string {
  if (outcome.ended === "exit" && outcome.code === 0) {
    return outcome.stdout;
  }
  throw new Error(describeOutcome(command, outcome));
}
