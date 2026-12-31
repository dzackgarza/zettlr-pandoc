import { type FSWatcher, statSync, watch } from "node:fs";
import path from "node:path";
import { type InputLookup, inputLookupHolds } from "@dzack/tikz-render/tikz-render";

interface DirectoryWatch {
  watcher: FSWatcher;
  listeners: Map<string | null, Set<() => void>>;
}

/** Watch parent directories so replacing a file by rename keeps working. */
export class TikzInputWatches {
  private readonly directories = new Map<string, DirectoryWatch>();

  constructor(private readonly report: (error: Error) => void) {}

  private listen(directory: string, name: string | null, listener: () => void): () => void {
    let entry = this.directories.get(directory);
    if (entry === undefined) {
      const listeners: DirectoryWatch["listeners"] = new Map();
      const watcher = watch(directory, (_event, changed) => {
        if (changed === null) {
          for (const group of listeners.values()) group.forEach((notify) => notify());
        } else {
          listeners.get(changed)?.forEach((notify) => notify());
          listeners.get(null)?.forEach((notify) => notify());
        }
      });
      watcher.on("error", (error) => {
        this.report(
          new Error(`Cannot watch TikZ inputs in ${directory}: ${error.message}`, { cause: error }),
        );
      });
      entry = { watcher, listeners };
      this.directories.set(directory, entry);
    }
    const group = entry.listeners.get(name) ?? new Set<() => void>();
    group.add(listener);
    entry.listeners.set(name, group);
    return () => {
      group.delete(listener);
      if (group.size === 0) entry.listeners.delete(name);
      if (entry.listeners.size === 0) {
        entry.watcher.close();
        this.directories.delete(directory);
      }
    };
  }

  /** Each new render replaces the previous lookup record, including cache hits. */
  observe(lookups: readonly InputLookup[], invalidate: () => void): () => void {
    const missingParents = new Set<string>();
    const stops: Array<() => void> = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      for (const release of stops.splice(0)) release();
    };
    const check = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          const appeared = [...missingParents].some((dir) =>
            statSync(dir, { throwIfNoEntry: false })?.isDirectory(),
          );
          if (!appeared && lookups.every(inputLookupHolds)) return;
        } catch (error) {
          this.report(new Error("Cannot recheck TikZ inputs", { cause: error }));
        }
        stop();
        invalidate();
      }, 80);
    };
    try {
      const targets = new Set(lookups.map((lookup) => path.resolve(lookup.path)));
      for (const file of targets) {
        let target = file;
        let directory = path.dirname(target);
        // When a missing parent first appears, subscribe one level deeper.
        while (statSync(directory, { throwIfNoEntry: false })?.isDirectory() !== true) {
          target = directory;
          missingParents.add(target);
          directory = path.dirname(target);
        }
        stops.push(this.listen(directory, path.basename(target), check));
      }
      for (const lookup of lookups) {
        if (
          lookup.lookup === "directory" &&
          lookup.exists &&
          statSync(lookup.path, { throwIfNoEntry: false })?.isDirectory()
        ) {
          stops.push(this.listen(path.resolve(lookup.path), null, check));
        }
      }
      // A save may have landed between the filter read and watcher setup.
      if (targets.size > 0) check();
    } catch (error) {
      stop();
      throw error;
    }
    return stop;
  }
}
