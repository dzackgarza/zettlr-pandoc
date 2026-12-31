/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ProcessQueue, PROCESS_PRIORITY
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one executor of the external programs that the
 *                  workspace service runs for the author. `p-queue` decides
 *                  how many of them run and which one is next. The provider
 *                  that needs a program gives a task for it, with the reason
 *                  why someone waits for it as the priority and a signal
 *                  that aborts it. The task gets the share of the processors
 *                  that its programs run with: the window in which the author
 *                  types comes before all of them, and what the author waits
 *                  for before what no one waits for.
 *
 *                  A program that runs is not interrupted for another one, and
 *                  the lint of a long document takes a minute. So the tasks
 *                  that no one waits for have places of their own, as the
 *                  background index of clangd has its own threads, with a
 *                  low priority of the system, beside the threads of the open
 *                  files: they never hold a place that the author waits for.
 *
 * END HEADER
 */

import { randomUUID } from "node:crypto";
import { availableParallelism, constants } from "node:os";
import PQueue from "p-queue";

/** Who waits for the program. A higher number runs first. */
export const PROCESS_PRIORITY = {
  /** No one waits: a document of the workspace that no editor shows. */
  workspace: 0,
  /** An editor shows the document. */
  visible: 10,
  /** The author edits the document. */
  edited: 20,
  /**
   * The author looks at the place of the result, a figure that is not drawn yet.
   * The lint of the edited document asks for all of its figures at once, and
   * the one on the screen does not wait for them.
   */
  shown: 25,
  /** The author, or an agent, asked for the result. */
  explicit: 30,
} as const;

/** What a task gets when its turn comes. */
export interface ProcessTurn {
  /** Aborts when nobody needs the result any longer. */
  signal: AbortSignal;
  /** The share of the processors for each program of the task. */
  osPriority: number;
}

/**
 * The shares of the processors. The windows and the services of the app have
 * the normal one, so a program never takes a processor from the window in
 * which the author types.
 */
export const OS_PRIORITY = {
  author: constants.priority.PRIORITY_BELOW_NORMAL,
  workspace: constants.priority.PRIORITY_LOW,
} as const;

/** The programs are single-threaded; the author gets at most half of the processors. */
function authorPlaces(): number {
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

/**
 * `flowmark-server` has four workers, or one for each processor when there are
 * fewer. The workspace takes at most half of them.
 */
function workspacePlaces(): number {
  return Math.max(1, Math.min(2, Math.floor(availableParallelism() / 2)));
}

export interface QueuedProcess<T> {
  result: Promise<T>;
  /** Changes the place of a task that waits. A task that runs goes on. */
  setPriority(priority: number): void;
}

/** The place of a task that waits. */
interface Place {
  queue: PQueue;
  id: string;
  leave: AbortController;
}

export class ProcessQueue {
  /** The tasks that someone waits for. */
  readonly author: PQueue;
  /** The tasks that no one waits for: their priority is under `visible`. */
  readonly workspace: PQueue;

  constructor(places = { author: authorPlaces(), workspace: workspacePlaces() }) {
    this.author = new PQueue({ concurrency: places.author });
    this.workspace = new PQueue({ concurrency: places.workspace });
  }

  private queueOf(priority: number): PQueue {
    return priority < PROCESS_PRIORITY.visible ? this.workspace : this.author;
  }

  /**
   * Adds one task. An abort takes a task that waits out of the queue. A task
   * that runs hears of it from its signal, and it keeps its place among the running ones
   * until `run` settles: p-queue gives the place of a task that it aborts to
   * the next one at once, while the program still ends.
   */
  enqueue<T>(
    run: (turn: ProcessTurn) => Promise<T>,
    { priority, signal }: { priority: number; signal: AbortSignal },
  ): QueuedProcess<T> {
    const outcome = Promise.withResolvers<T>();
    let place: Place | undefined;
    const leave = (): void => {
      const left = place;
      place = undefined;
      left?.leave.abort(signal.reason);
      outcome.reject(signal.reason);
    };
    const wait = (next: number): void => {
      const queue = this.queueOf(next);
      const osPriority = queue === this.author ? OS_PRIORITY.author : OS_PRIORITY.workspace;
      const taken: Place = {
        queue,
        id: randomUUID(),
        leave: new AbortController(),
      };
      place = taken;
      taken.queue
        .add(
          async () => {
            place = undefined;
            signal.removeEventListener("abort", leave);
            await run({ signal, osPriority }).then(outcome.resolve, outcome.reject);
          },
          { id: taken.id, priority: next, signal: taken.leave.signal },
        )
        .catch(() => {}); // The task left this place: it was aborted, or it has another one.
    };
    if (signal.aborted) {
      leave();
    } else {
      signal.addEventListener("abort", leave, { once: true });
      wait(priority);
    }
    return {
      result: outcome.promise,
      setPriority: (next) => {
        if (place === undefined) {
          return;
        }
        if (this.queueOf(next) === place.queue) {
          place.queue.setPriority(place.id, next);
        } else {
          place.leave.abort();
          wait(next);
        }
      },
    };
  }
}
