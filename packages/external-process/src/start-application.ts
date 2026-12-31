import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync, readdirSync } from "node:fs";
import { devNull } from "node:os";

export interface ApplicationRequest {
  command: string;
  args: readonly string[];
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  /** Whether the application leads a process group of its own. */
  detached: boolean;
}

/**
 * Starts an application that the author goes on to use: it can run longer
 * than the caller. The answer is the child, with the events of Node.
 *
 * The application gets no open file of the caller. `spawn` of Node gives a
 * child each descriptor that has no close-on-exec mark, and the descriptors
 * of Chromium in the main process of Electron have none: `LaunchProcess` of
 * Chromium closes them in the child itself. An application that holds the
 * sockets of Chromium keeps its other processes waiting for a main process
 * that is gone. So this start does what `LaunchProcess` does. Node cannot
 * close a descriptor in a child, but `stdio` replaces one: each descriptor of
 * the caller is the null device in the application.
 */
export function startApplication(request: ApplicationRequest): ChildProcess {
  const options = { cwd: request.cwd, env: request.env, detached: request.detached };
  if (process.platform !== "linux") {
    return spawn(request.command, request.args, { ...options, stdio: "ignore" });
  }
  const nothing = openSync(devNull, "r+");
  try {
    const highest = Math.max(...readdirSync("/proc/self/fd").map(Number));
    return spawn(request.command, request.args, {
      ...options,
      stdio: new Array<number>(highest + 1).fill(nothing),
    });
  } finally {
    closeSync(nothing);
  }
}
