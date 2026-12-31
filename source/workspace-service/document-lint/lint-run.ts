/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LintRun
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One lint of one text of a document, for everyone who asked
 *                  for it. It has the priority of the most urgent of them, and
 *                  it ends, with its program, when the last one goes.
 *
 * END HEADER
 */

import type PQueue from "p-queue";
import { enqueueProcess } from "../process-queue";

export class LintRun<T> {
  readonly result: Promise<T>;
  private readonly controller = new AbortController();
  private readonly priorities = new Map<object, number>();
  /** Gives the step that is under way another priority. */
  private reorder: (priority: number) => void = () => {};

  /**
   * @param  {Function}  work     The run, as steps in the queue
   * @param  {Function}  abandon  Called when no one waits for the run any more
   */
  constructor(
    private readonly queue: PQueue,
    work: (run: LintRun<T>) => Promise<T>,
    private readonly abandon: () => void,
  ) {
    // The first request joins before the work starts.
    this.result = Promise.resolve().then(async () => await work(this));
    this.result.catch(() => {}); // Each request that joined hears of it.
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get priority(): number {
    return Math.max(...this.priorities.values());
  }

  /**
   * Runs one step in the queue. A run that is under way goes ahead of one
   * with the same priority that has not begun, by `ahead`.
   */
  async inQueue<S>(ahead: number, step: (signal: AbortSignal) => Promise<S>): Promise<S> {
    this.signal.throwIfAborted();
    const task = enqueueProcess(this.queue, step, {
      priority: this.priority + ahead,
      signal: this.signal,
    });
    this.reorder = (priority) => {
      task.setPriority(priority + ahead);
    };
    return await task.result;
  }

  /**
   * Waits for work that another owner has in the queue. A second call of
   * `ask` with a higher priority is a second request for the same work.
   */
  async fromOwner<S>(ask: (priority: number, signal: AbortSignal) => Promise<S>): Promise<S> {
    this.signal.throwIfAborted();
    let asked = this.priority;
    this.reorder = (priority) => {
      if (priority > asked) {
        asked = priority;
        ask(priority, this.signal).catch(() => {}); // The first request hears of it.
      }
    };
    return await ask(asked, this.signal).finally(() => {
      this.reorder = () => {};
    });
  }

  /** Waits for the result with a priority. An abort of `signal` ends the wait. */
  async join(priority: number, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const request = {};
    this.priorities.set(request, priority);
    this.reorder(this.priority);
    let leave: (() => void) | undefined;
    try {
      return await Promise.race([
        this.result,
        new Promise<never>((_resolve, reject) => {
          leave = () => {
            reject(signal?.reason);
          };
          signal?.addEventListener("abort", leave, { once: true });
        }),
      ]);
    } finally {
      if (leave !== undefined) {
        signal?.removeEventListener("abort", leave);
      }
      this.priorities.delete(request);
      if (this.priorities.size > 0) {
        this.reorder(this.priority);
      } else if (signal?.aborted === true) {
        this.abandon();
        this.controller.abort(signal.reason);
      }
    }
  }
}
