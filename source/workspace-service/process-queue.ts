/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        createProcessQueue, enqueueProcess, PROCESS_PRIORITY
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one executor of the external programs that the
 *                  workspace service runs for the author. `p-queue` decides
 *                  how many of them run and which one is next. The provider
 *                  that needs a program gives a task for it, with the reason
 *                  why someone waits for it as the priority and a signal
 *                  that aborts it.
 *
 * END HEADER
 */

import { randomUUID } from "node:crypto";
import { availableParallelism } from "node:os";
import PQueue from "p-queue";

/** Who waits for the program. A higher number runs first. */
export const PROCESS_PRIORITY = {
  /** No one waits: a document of the workspace that no editor shows. */
  workspace: 0,
  /** An editor shows the document. */
  visible: 10,
  /** The author edits the document. */
  edited: 20,
  /** The author, or an agent, asked for the result. */
  explicit: 30,
} as const;

/** The programs are single-threaded; half of the processors stay free. */
export function createProcessQueue(): PQueue {
  return new PQueue({
    concurrency: Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))),
  });
}

export interface QueuedProcess<T> {
  result: Promise<T>;
  /** Changes the place of a task that waits. A task that runs goes on. */
  setPriority(priority: number): void;
}

/**
 * Adds one task. An abort takes a task that waits out of the queue. A task
 * that runs gets the signal, and it keeps its place among the running ones
 * until `run` settles: p-queue gives the place of a task that it aborts to
 * the next one at once, while the program still ends.
 */
export function enqueueProcess<T>(
  queue: PQueue,
  run: (signal: AbortSignal) => Promise<T>,
  { priority, signal }: { priority: number; signal: AbortSignal },
): QueuedProcess<T> {
  const id = randomUUID();
  let waits = true;
  const leftQueue = new AbortController();
  const leave = (): void => {
    waits = false;
    leftQueue.abort(signal.reason);
  };
  if (signal.aborted) {
    leave();
  } else {
    signal.addEventListener("abort", leave, { once: true });
  }
  const result = queue.add(
    async () => {
      waits = false;
      signal.removeEventListener("abort", leave);
      return await run(signal);
    },
    { id, priority, signal: leftQueue.signal },
  );
  return {
    result,
    setPriority: (next) => {
      if (waits) {
        queue.setPriority(id, next);
      }
    },
  };
}
