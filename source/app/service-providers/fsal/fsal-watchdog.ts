/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FSALWatchdog class
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Monitors root files and directories for changes of any kind,
 *                  to notify the respective event listeners who can then take
 *                  appropriate action.
 *
 * END HEADER
 */

import { WATCHDOG_IGNORE_RE } from "@common/util/ignore-path";
import { type ChokidarOptions, FSWatcher } from "chokidar";
import type { EventName } from "chokidar/handler.js";
import { type Stats } from "fs";
import path from "path";
import type { ServiceLogger } from "source/workspace-service/main-process";
import type { ServiceConfig } from "source/workspace-service/service-config";

/**
 * Represents an event the watchdog can work with
 */
export interface WatchdogEvent {
  event: string;
  path: string;
}

/**
 * How long a file has no further event before the watchdog reports it. A
 * program empties a file and then writes it, in one or in many steps, and the
 * file is complete when the steps end. Kate waits this time after each event
 * of a file before it looks at the file (`m_modOnHdTimer` in its
 * katedocument.cpp), and Visual Studio Code collects the events of its watcher
 * in the same way (`FILE_CHANGES_HANDLER_DELAY`).
 *
 * The wait also covers the events that chokidar drops: it reports one `change`
 * of a path in 50 ms and drops the others (`FSWatcher._emit`:
 * `_throttle(EV.CHANGE, path, 50)`), so the last write of a file can have no
 * event of its own.
 */
const SETTLE_MS = 200;

export default class FSALWatchdog {
  private readonly process: FSWatcher;
  /**
   * The paths that the owner of this watchdog asked for. The watcher process
   * has no such list: `FSWatcher.getWatched` gives the entries that it holds
   * itself, and after a removal the folder of the file is one of them.
   */
  private readonly watched = new Set<string>();
  private scanned = false;
  /** The files with an event that waits until the file has settled. */
  private readonly settling = new Map<string, { event: EventName; timer: NodeJS.Timeout }>();
  private readonly _logger: ServiceLogger;
  private readonly _config: Pick<ServiceConfig, "get">;

  /**
   * Create a new watcher instance
   */
  constructor(logger: ServiceLogger, config: Pick<ServiceConfig, "get">) {
    this._logger = logger;
    this._config = config;

    const options: ChokidarOptions = {
      ignored: WATCHDOG_IGNORE_RE,
      persistent: true,
      // The first scan reports each path that it finds. Whoever watches has
      // read the path already or is about to, and no event says whether the
      // path was as it is now at that moment: a file that another program adds
      // or writes before the scan reaches it would be in neither (#316).
      ignoreInitial: false,
      followSymlinks: false, // Zettlr does not support symlinks
      ignorePermissionErrors: true, // In the worst case one has to reboot the software, but so it looks nicer.

      // Chokidar should always be using fsevents, but we will be leaving this
      // in here both in case something happens in the future, and for nostalgic
      // reasons.
      interval: 5000,
      binaryInterval: 5000,
    };

    if (this._config.get("watchdog.activatePolling") as boolean) {
      let threshold: number = this._config.get("watchdog.stabilityThreshold");
      if (typeof threshold !== "number" || threshold < 0) {
        threshold = 1000;
      }

      // From chokidar docs: "[...] in some cases some change events will be
      // emitted while the file is being written." --> hence activate this.
      options.awaitWriteFinish = {
        stabilityThreshold: threshold,
        pollInterval: 100,
      };

      this._logger.info(
        `[FSAL Watchdog] Activating file polling with a threshold of ${threshold}ms.`,
      );
    }

    this.process = new FSWatcher(options);
    this.process.once("ready", () => {
      this.scanned = true;
    });
  }

  /** Calls the listener when the first scan ended, so that an event names a change. */
  public onScanned(listener: () => void): void {
    this.process.once("ready", listener);
  }

  /**
   * Listens to events from the watcher process. The first event of each path
   * is an `add` or `addDir` with the path as the watcher found it; from then on
   * each change is an event. So whoever read the path before compares the two.
   *
   * After the first scan, a new or a changed file is reported when it has
   * settled, so its reader finds the text that the other program leaves. Each
   * other event is reported at once.
   *
   * @param   {change}    channel  The change channel
   * @param   {Function}  report   A reporter that gets called with eventName and eventPath
   */
  public on(
    channel: "change",
    report: (eventName: EventName, eventPath: string, stats?: Stats) => void,
  ): void {
    this.process.on("all", (event, p, stats) => {
      const waiting = this.settling.get(p);
      clearTimeout(waiting?.timer);
      this.settling.delete(p);

      // A file that the first scan finds while a program writes it has a change
      // after this event.
      if (event === "change" || (event === "add" && this.scanned)) {
        this.settling.set(p, {
          // A new file that is written in steps is still a new file.
          event: waiting?.event ?? event,
          timer: setTimeout(() => {
            this.settling.delete(p);
            this.report(report, waiting?.event ?? event, p, stats);
          }, SETTLE_MS),
        });
        return;
      }

      this.report(report, event, p, stats);

      if (event === "unlink" && this.watched.has(p)) {
        // The watcher forgets a removed file. Asked for it again, it reports
        // the file when it is back. The removal ends after this event.
        queueMicrotask(() => {
          if (this.watched.has(p)) {
            this.process.add(p);
          }
        });
      }
    });
  }

  private report(
    report: (eventName: EventName, eventPath: string, stats?: Stats) => void,
    event: EventName,
    p: string,
    stats?: Stats,
  ): void {
    // Specials: .ztr-directory
    if (path.basename(p) === ".ztr-directory") {
      // Even on add or unlink, it's strictly speaking a change for the dir
      const dirname = path.dirname(p);
      this._logger.info(`[WATCHDOG] Emitting event (.ztr-directory): change:${dirname}`);
      report("change", dirname);
    }

    // The first scan would fill the log with a line for each path.
    if (this.scanned || (event !== "add" && event !== "addDir")) {
      this._logger.info(`[WATCHDOG] Emitting event: ${event}:${p}`);
    }
    report(event, p, stats);
  }

  /** Forgets the events that wait for these files. */
  private stopSettling(paths: Iterable<string>): void {
    for (const p of paths) {
      clearTimeout(this.settling.get(p)?.timer);
      this.settling.delete(p);
    }
  }

  /**
   * Shuts down the service provider.
   * @return {void} No return.
   */
  async shutdown(): Promise<void> {
    this.watched.clear();
    this.stopSettling([...this.settling.keys()]);
    this.process.removeAllListeners();
    // We MUST under all circumstances properly call the close() function on
    // every chokidar process we utilize. Otherwise, the fsevents dylib will
    // still hold on to some memory after the Electron process itself shuts down
    // which will result in a crash report appearing on macOS.
    await this.process.close();
  }

  /**
   * Watches a path for changes. A watched path stays as it is.
   *
   * @param  {string}  path  The path to watch.
   */
  public watchPath(path: string): void {
    if (this.watched.has(path)) {
      return;
    }
    this._logger.verbose(`Starting to watch path ${path}`);
    this.watched.add(path);
    this.process.add(path);
  }

  /**
   * Watches these paths and no other one.
   *
   * @param  {ReadonlySet<string>}  paths  The paths to watch.
   */
  public watchOnly(paths: ReadonlySet<string>): void {
    for (const path of this.watched) {
      if (!paths.has(path)) {
        this.watched.delete(path);
        this.process.unwatch(path);
        this.stopSettling([path]);
      }
    }
    for (const path of paths) {
      if (!this.watched.has(path)) {
        this.watchPath(path);
      }
    }
  }
}
