import { type FSWatcher, watch } from "node:fs";
import path from "node:path";
import { type InputLookup, isDirectory, lookupsHold } from "./input-lookups";

interface DirectoryWatch {
  watcher: FSWatcher;
  listeners: Map<string | null, Set<() => void>>;
}

// A save arrives as several file system events; one check follows them.
const CHECK_DELAY_MS = 80;

/** Watches parent directories, so a file that a rename replaces stays watched. */
export class InputWatches {
  private readonly directories = new Map<string, DirectoryWatch>();

  constructor(private readonly report: (error: Error) => void) {}

  private listen(directory: string, name: string | null, listener: () => void): () => void {
    let entry = this.directories.get(directory);
    if (entry === undefined) {
      const listeners: DirectoryWatch["listeners"] = new Map();
      const watcher = watch(directory, { persistent: false }, (_event, changed) => {
        if (changed === null) {
          for (const group of listeners.values()) group.forEach((notify) => notify());
        } else {
          listeners.get(changed)?.forEach((notify) => notify());
          listeners.get(null)?.forEach((notify) => notify());
        }
      });
      watcher.on("error", (error) => {
        this.report(
          new Error(`Cannot watch the files in ${directory}: ${error.message}`, { cause: error }),
        );
      });
      entry = { watcher, listeners };
      this.directories.set(directory, entry);
    }
    const { watcher, listeners } = entry;
    const group = listeners.get(name) ?? new Set<() => void>();
    group.add(listener);
    listeners.set(name, group);
    return () => {
      group.delete(listener);
      if (group.size === 0) listeners.delete(name);
      if (listeners.size === 0) {
        watcher.close();
        this.directories.delete(directory);
      }
    };
  }

  /**
   * Calls `changed` once, when one of the lookups holds no longer. Calls
   * `unwatched` when the files cannot be watched, so that nobody relies on
   * `changed`. Returns the end of the watch.
   */
  observe(lookups: readonly InputLookup[], changed: () => void, unwatched: () => void): () => void {
    const missingParents = new Set<string>();
    const releases: Array<() => void> = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const stop = (): void => {
      stopped = true;
      clearTimeout(timer);
      for (const release of releases.splice(0)) release();
    };
    const recheck = async (): Promise<void> => {
      const holds = await stillHolds().catch((error: unknown) => {
        this.report(new Error("Cannot look at the watched files again", { cause: error }));
        return false;
      });
      if (stopped || holds) return;
      stop();
      changed();
    };
    const stillHolds = async (): Promise<boolean> => {
      for (const directory of missingParents) {
        if (await isDirectory(directory)) return false;
      }
      return await lookupsHold(lookups);
    };
    const check = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void recheck();
      }, CHECK_DELAY_MS);
    };
    const listenTo = (directory: string, name: string | null): void => {
      if (!stopped) releases.push(this.listen(directory, name, check));
    };
    const start = async (): Promise<void> => {
      const targets = new Set(lookups.map((lookup) => path.resolve(lookup.path)));
      for (const file of targets) {
        let target = file;
        let directory = path.dirname(target);
        // When a missing parent first appears, the next record watches one level deeper.
        while (!(await isDirectory(directory))) {
          target = directory;
          missingParents.add(target);
          directory = path.dirname(target);
        }
        listenTo(directory, path.basename(target));
      }
      for (const lookup of lookups) {
        if (lookup.lookup === "directory" && lookup.exists && (await isDirectory(lookup.path))) {
          listenTo(path.resolve(lookup.path), null);
        }
      }
      // A save may have landed between the read and the watch.
      if (targets.size > 0 && !stopped) check();
    };
    start().catch((error: unknown) => {
      stop();
      this.report(new Error("Cannot watch the files", { cause: error }));
      unwatched();
    });
    return stop;
  }
}
