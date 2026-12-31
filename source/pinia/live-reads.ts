/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LiveReads
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Values of another process, one for each key, which are
 *                  read while somebody uses them.
 *
 * END HEADER
 */

import { type ShallowRef, shallowRef } from "vue";

interface LiveRead<T> {
  readonly value: ShallowRef<T | undefined>;
  users: number;
  /** Whether a read of the value runs */
  reading: boolean;
  /** Whether the value can have changed since the running read began */
  outdated: boolean;
}

export class LiveReads<T> {
  private readonly entries = new Map<string, LiveRead<T>>();

  /**
   * @param  {Function}  read      Reads the value of a key
   * @param  {Function}  onFailed  Gets the error of a read that failed. The
   *                               value of the last good read stays.
   */
  constructor(
    private readonly read: (key: string) => Promise<T>,
    private readonly onFailed: (key: string, error: unknown) => void,
  ) {}

  /** Gives the value of a key, which is undefined until its first read ends. */
  acquire(key: string): ShallowRef<T | undefined> {
    const known = this.entries.get(key);
    if (known !== undefined) {
      known.users++;
      return known.value;
    }
    const entry: LiveRead<T> = {
      value: shallowRef(undefined),
      users: 1,
      reading: false,
      outdated: false,
    };
    this.entries.set(key, entry);
    void this.update(key, entry);
    return entry.value;
  }

  /** Ends one use of a key that `acquire` gave. The last one drops the value. */
  release(key: string): void {
    const entry = this.entries.get(key);
    if (entry !== undefined && --entry.users === 0) {
      this.entries.delete(key);
    }
  }

  /** Reads the used values again, those of the keys that `changed` accepts. */
  refresh(changed: (key: string) => boolean = () => true): void {
    for (const [key, entry] of this.entries) {
      if (changed(key)) {
        void this.update(key, entry);
      }
    }
  }

  /** One read of a key runs at a time, so its answers arrive in order. */
  private async update(key: string, entry: LiveRead<T>): Promise<void> {
    entry.outdated = true;
    if (entry.reading) {
      return;
    }
    entry.reading = true;
    while (entry.outdated && entry.users > 0) {
      entry.outdated = false;
      try {
        entry.value.value = await this.read(key);
      } catch (error) {
        this.onFailed(key, error);
      }
    }
    entry.reading = false;
  }
}
