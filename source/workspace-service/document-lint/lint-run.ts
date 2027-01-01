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

import type { ProcessQueue } from "../process-queue";
import { SharedRun } from "../shared-run";

export class LintRun<T> extends SharedRun<T> {
  private readonly priorities = new Map<object, number>();
  /** The steps under way: each call gives one of them another priority. */
  private readonly steps = new Set<(priority: number) => void>();

  /**
   * @param  {Function}  work     The run, as steps in the queue
   * @param  {Function}  abandon  Called when no one waits for the run any more
   */
  constructor(
    private readonly queue: ProcessQueue,
    work: (run: LintRun<T>) => Promise<T>,
    abandon: () => void,
  ) {
    super(async () => await work(this), abandon);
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
    const task = this.queue.enqueue(async ({ signal }) => await step(signal), {
      priority: this.priority + ahead,
      signal: this.signal,
    });
    return await this.step(
      (priority) => {
        task.setPriority(priority + ahead);
      },
      async () => await task.result,
    );
  }

  /**
   * Waits for work that another owner has in the queue. A second call of
   * `ask` with a higher priority is a second request for the same work.
   */
  async fromOwner<S>(ask: (priority: number, signal: AbortSignal) => Promise<S>): Promise<S> {
    this.signal.throwIfAborted();
    let asked = this.priority;
    return await this.step(
      (priority) => {
        if (priority > asked) {
          asked = priority;
          ask(priority, this.signal).catch(() => {}); // The first request hears of it.
        }
      },
      async () => await ask(asked, this.signal),
    );
  }

  private async step<S>(reorder: (priority: number) => void, work: () => Promise<S>): Promise<S> {
    this.steps.add(reorder);
    try {
      return await work();
    } finally {
      this.steps.delete(reorder);
    }
  }

  private reorder(priority: number): void {
    for (const reorder of this.steps) {
      reorder(priority);
    }
  }

  /** Waits for the result with a priority. An abort of `signal` ends the wait. */
  async join(priority: number, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const request = {};
    this.priorities.set(request, priority);
    this.reorder(this.priority);
    try {
      return await this.wait(signal);
    } finally {
      this.priorities.delete(request);
      if (this.priorities.size > 0) {
        this.reorder(this.priority);
      }
    }
  }
}
