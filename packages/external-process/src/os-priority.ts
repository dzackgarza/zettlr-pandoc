import { writeFile } from "fs/promises";
import { setPriority } from "os";
import { setTimeout as sleep } from "timers/promises";

/** The kernel takes one change of a session in this time from a user who is not root. */
const SESSION_CHANGE_INTERVAL_MS = 100;

function errnoCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error ? String(error.code) : undefined;
}

/**
 * Gives a program that just started, and each process that it starts, another
 * share of the processors: a value of `os.constants.priority`.
 *
 * Linux compares the nice value only within one session where it groups the
 * processes by session (`autogroup` in sched(7)). A program of this package
 * leads a session of its own, so the session gets the value too.
 */
export function setProgramPriority(pid: number, priority: number): void {
  try {
    setPriority(pid, priority);
  } catch (error) {
    if (errnoCode(error) === "ESRCH") {
      return; // The program has ended.
    }
    throw error;
  }
  if (process.platform === "linux") {
    void setSessionPriority(pid, priority);
  }
}

async function setSessionPriority(pid: number, priority: number): Promise<void> {
  for (;;) {
    try {
      await writeFile(`/proc/${pid}/autogroup`, String(priority));
      return;
    } catch (error) {
      if (errnoCode(error) !== "EAGAIN") {
        return; // The program has ended, or this kernel does not group by session.
      }
      await sleep(SESSION_CHANGE_INTERVAL_MS);
    }
  }
}
