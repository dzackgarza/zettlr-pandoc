/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Statistics
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This class controls some statistics that may be of interest
 *                  to the user.
 *
 * END HEADER
 */

import PersistentDataContainer from "@common/modules/persistent-data-container";
import { isDateInTheFuture, today } from "@common/util/stats";
import { promises as fs } from "fs";
import path from "path";
import { disambiguateFile } from "source/app/util/disambiguate-filename";
import type { MainProcess } from "../main-process";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";
import type { Stats } from "./ipc-contract";

/** What the container reads from disk, before any check. */
type StoredStats = Awaited<ReturnType<PersistentDataContainer<Stats>["get"]>>;

/**
 * Returns one date-count record of a parsed stats file.
 *
 * @throws {Error} If the file has no such record.
 */
function dateCountRecord(data: StoredStats, prop: keyof Stats): Record<string, number> {
  const record: Record<string, number> | undefined | null = data[prop];
  if (typeof record !== "object" || record === null) {
    throw new Error(`The stats file has no ${prop} record.`);
  }
  return record;
}

/**
 * ZettlrStats works like the ZettlrConfig object, only with a different file.
 * ZettlrStats monitors how the user uses Zettlr and should in the future be
 * able to present the user some nice looking statistics on his own behavior.
 * (In case anyone is worried: No, there will be no transmission of stats to
 * anyone.)
 */
export class Statistics implements ServiceProvider {
  private readonly statsFile: string;
  private readonly container: PersistentDataContainer<Stats>;
  private stats: Stats;

  constructor(
    private readonly _main: MainProcess,
    private readonly _service: ServiceRegistry,
    userData: string,
  ) {
    this.statsFile = path.join(userData, "stats.json");
    this.container = new PersistentDataContainer<Stats>(this.statsFile, "json", (file, failure) => {
      this._main.storeWriteFailed(file, failure);
    });
    this.stats = {
      wordCount: {},
      charCount: {},
      pomodoros: {},
    };

    this._service.handle("stats-provider", {
      "get-data": () => this.getData(),
      "update-counts": ({ payload }) => {
        this.updateCounts(payload.words, payload.chars);
      },
      "increase-pomodoros": () => {
        this.increasePomodoros();
      },
    });
  }

  /**
   * Shuts down the provider
   */
  async shutdown(): Promise<void> {
    this._main.verbose("Stats provider shutting down ...");
    await this.container.shutdown();
  }

  /**
   * Returns the data object.
   * @return {Object} All statistical data.
   */
  getData(): Stats {
    return structuredClone(this.stats);
  }

  /**
   * Recomputes the statistical properties of the stats
   */
  _recompute(): void {
    const todayISO = today();
    // A day without writing is a day with a count of zero.
    if (!(todayISO in this.stats.wordCount)) {
      this.stats.wordCount[todayISO] = 0;
    }
    if (!(todayISO in this.stats.charCount)) {
      this.stats.charCount[todayISO] = 0;
    }

    // Trigger a save. _recompute is being called from all the different setters
    // after anything changes. NOTE: Remember this for future stuff!
    this.container.set(this.stats);
    this._service.broadcast("stats-updated", this.stats);
  }

  /**
   * Load a potentially existing stats file.
   */
  async boot(): Promise<void> {
    this._main.verbose("Stats provider booting up");

    if (!(await this.container.isInitialized())) {
      // Stats container is not yet initialized
      await this.container.init(this.stats);
      return;
    }

    try {
      const parsedData = await this.container.get();
      // We cannot safeAssign here, as we store everything in records, which
      // would make the function throw the keys away.
      // A file without one of the records is malformed; the catch below moves
      // it to a backup.
      this.stats.wordCount = dateCountRecord(parsedData, "wordCount");
      this.stats.charCount = dateCountRecord(parsedData, "charCount");
      this.stats.pomodoros = dateCountRecord(parsedData, "pomodoros");

      // Sanity check: We need all entries within date-count-properties in the
      // data container to conform to the format YYYY-MM-DD: count<number>
      const dateCounts: Array<keyof Stats> = ["wordCount", "charCount", "pomodoros"];
      for (const prop of dateCounts) {
        for (const [key, value] of Object.entries(this.stats[prop])) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
            // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
            delete this.stats[prop][key];
            this._main.warning(
              `[Stats Provider] Removed invalid date ${key} from ${prop} with a count of ${value}.`,
            );
          } else if (typeof value !== "number" || Number.isNaN(value)) {
            this.stats[prop][key] = 0;
          } else if (isDateInTheFuture(key)) {
            // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
            delete this.stats[prop][key];
            this._main.warning(
              `[Stats Provider] Removed invalid date ${key} from ${prop} with a count of ${value}.`,
            );
          }
        }
      }
    } catch (err: unknown) {
      // If getting the data throws an error, we must not prevent Zettlr from
      // starting. In this case, we'll init the container with our default data
      // and move the malformed file. See #6127 for context.
      const newPath = await disambiguateFile(this.statsFile);
      await fs.rename(this.statsFile, newPath);
      // Re-init with the correct data
      await this.container.init(this.stats);

      if (err instanceof Error) {
        this._main.error(
          `[StatsProvider] Could not read stats file: ${err.message}. Resetting stats to default and moving malformed file to backup: ${path.basename(newPath)}. Please check the file for what caused the error and possibly report this as a potential bug.`,
          err,
        );
      }
    }

    this._recompute();
  }

  /**
   * Increase the word and character counters by the provided values
   *
   * @param  {number}  words  The number of words written since the last call to
   *                          this function
   * @param  {number}  chars  The number of characters written since the last
   *                          call to this function
   */
  updateCounts(words: number, chars: number): void {
    // Don't substract values
    words = Math.max(0, words);
    chars = Math.max(0, chars);
    const todayISO = today();

    if (!(todayISO in this.stats.wordCount)) {
      this.stats.wordCount[todayISO] = words;
    } else {
      this.stats.wordCount[todayISO] += words;
    }

    if (!(todayISO in this.stats.charCount)) {
      this.stats.charCount[todayISO] = chars;
    } else {
      this.stats.charCount[todayISO] += chars;
    }

    this._recompute();
  }

  /**
   * Increases the pomodoros by one
   * @return {ZettlrStats} This for chainability.
   */
  increasePomodoros(): void {
    const todayISO = today();
    if (!(todayISO in this.stats.pomodoros)) {
      this.stats.pomodoros[todayISO] = 1;
    } else {
      this.stats.pomodoros[todayISO] += 1;
    }

    this._recompute();
  }
}
