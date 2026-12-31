/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        SharedRun
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One piece of work for everyone who asks for the same thing.
 *                  It ends when the last one goes.
 *
 * END HEADER
 */

export class SharedRun<T> {
  readonly result: Promise<T>;
  private readonly controller = new AbortController();
  private waiting = 0;

  /**
   * @param  {Function}  work     The work, which ends when its signal aborts
   * @param  {Function}  abandon  Called when no one waits for the work any more
   */
  constructor(
    work: (signal: AbortSignal) => Promise<T>,
    private readonly abandon: () => void,
  ) {
    // The first request joins before the work starts.
    this.result = Promise.resolve().then(async () => await work(this.signal));
    this.result.catch(() => {}); // Each request that joined hears of it.
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Waits for the result. An abort of `signal` ends the wait. */
  async wait(signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    this.waiting += 1;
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
      this.waiting -= 1;
      if (this.waiting === 0 && signal?.aborted === true) {
        this.abandon();
        this.controller.abort(signal.reason);
      }
    }
  }
}
