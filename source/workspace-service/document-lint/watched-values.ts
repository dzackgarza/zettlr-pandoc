/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WatchedValues
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Values that come from the disk, by name, each read one time
 *                  and again after a change. The owner watches what a name
 *                  stands for from the first read on, so a value that is here
 *                  is the present one.
 *
 * END HEADER
 */

export interface WatchedSource<V> {
  /** Starts the watch: its events call `readAgain`. */
  watch: (name: string) => void;
  read: (name: string) => Promise<V>;
  /** Hears of a value that was read again, also when it is the same. */
  replaced: (name: string, before: V, now: V) => void;
  /** Hears why a value could not be read again. */
  failed: (error: Error) => void;
}

interface Watched<V> {
  value: Promise<V>;
  /** The value, once it is read. */
  read?: V;
}

export class WatchedValues<V> {
  private readonly values = new Map<string, Watched<V>>();
  private readonly reading = new Set<string>();
  private readonly changedWhileRead = new Set<string>();

  constructor(private readonly source: WatchedSource<V>) {}

  /** The names that a reader asked for. */
  names(): string[] {
    return [...this.values.keys()];
  }

  /** The present value, which the first reader has read. */
  get(name: string): Promise<V> {
    const known = this.values.get(name);
    if (known !== undefined) {
      return known.value;
    }
    this.source.watch(name);
    const watched: Watched<V> = { value: this.source.read(name) };
    this.values.set(name, watched);
    watched.value.then(
      (value) => {
        watched.read = value;
      },
      () => {
        this.values.delete(name); // The next reader reads it again.
      },
    );
    return watched.value;
  }

  /** The present value without a wait; undefined while it is not read. */
  known(name: string): V | undefined {
    return this.values.get(name)?.read;
  }

  /** Lets the next reader read the value again. */
  forget(name: string): void {
    this.values.delete(name);
  }

  /** Reads a value again, and once more when it changed during the read. */
  readAgain(name: string): void {
    const known = this.values.get(name)?.value;
    if (known === undefined) {
      return; // No one has read it.
    }
    if (this.reading.has(name)) {
      this.changedWhileRead.add(name);
      return;
    }
    this.reading.add(name);
    void this.replace(name, known).then(
      () => {
        this.reading.delete(name);
        if (this.changedWhileRead.delete(name)) {
          this.readAgain(name);
        }
      },
      (error: unknown) => {
        this.reading.delete(name);
        this.changedWhileRead.delete(name);
        this.values.delete(name);
        this.source.failed(error instanceof Error ? error : new Error(String(error)));
      },
    );
  }

  private async replace(name: string, known: Promise<V>): Promise<void> {
    const before = await known;
    const now = await this.source.read(name);
    this.values.set(name, { value: Promise.resolve(now), read: now });
    this.source.replaced(name, before, now);
  }
}
