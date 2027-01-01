/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The thread program of the watchers of the open roots
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The program of the worker thread that RootWatchers starts.
 *                  It holds the watcher of each open root and sends the
 *                  events to the workspace service, many in one message, as
 *                  the watcher process of Visual Studio Code does. This
 *                  module imports nothing of Electron: a worker thread has
 *                  no Electron modules.
 *
 * END HEADER
 */

import FSALWatchdog from "@providers/fsal/fsal-watchdog";
import type { ServiceLogger } from "source/workspace-service/main-process";
import { ServiceConfig } from "source/workspace-service/service-config";
import { parentPort } from "worker_threads";
import type { WatchedEvent, WatcherMessage, WatcherRequest } from "./root-watchers";

/**
 * The events of one message. The service handles one message in one turn of
 * its event loop and answers the windows between two. The number is that of
 * Visual Studio Code (`maxWorkChunkSize` of `throttledFileChangesEmitter` in
 * its parcelWatcher.ts).
 */
const EVENTS_IN_MESSAGE = 500;

if (parentPort === null) {
  throw new Error("The watchers of the roots run as a worker thread only.");
}
const owner = parentPort;

function send(message: WatcherMessage): void {
  owner.postMessage(message);
}

function logCall(level: keyof ServiceLogger): (message: string) => void {
  return (message) => send({ kind: "log", level, message });
}

const log: ServiceLogger = {
  verbose: logCall("verbose"),
  info: logCall("info"),
  warning: logCall("warning"),
  error: logCall("error"),
};

class SendingWatchdog {
  private readonly watchdog: FSALWatchdog;
  private events: WatchedEvent[] = [];

  constructor(
    private readonly id: number,
    config: ServiceConfig,
  ) {
    this.watchdog = new FSALWatchdog(log, config);
    this.watchdog.on("change", (event, absPath, stats) => {
      if (this.events.length === 0) {
        setImmediate(() => this.flush());
      }
      this.events.push(
        stats === undefined
          ? [event, absPath]
          : [
              event,
              absPath,
              {
                mtimeMs: stats.mtimeMs,
                isSymbolicLink: stats.isSymbolicLink(),
              },
            ],
      );
      if (this.events.length === EVENTS_IN_MESSAGE) {
        this.flush();
      }
    });
    this.watchdog.onScanned(() => {
      this.flush();
      send({ kind: "scanned", watcher: id });
    });
  }

  watch(absPath: string): void {
    this.watchdog.watchPath(absPath);
  }

  async close(): Promise<void> {
    await this.watchdog.shutdown();
    send({ kind: "closed", watcher: this.id });
  }

  private flush(): void {
    if (this.events.length > 0) {
      send({ kind: "events", watcher: this.id, events: this.events });
      this.events = [];
    }
  }
}

const watchdogs = new Map<number, SendingWatchdog>();

owner.on("message", (request: WatcherRequest) => {
  if (request.kind === "open") {
    watchdogs.set(
      request.watcher,
      new SendingWatchdog(request.watcher, new ServiceConfig(request.config)),
    );
    return;
  }
  const watchdog = watchdogs.get(request.watcher);
  if (watchdog === undefined) {
    throw new Error(`The thread of the watchers has no watcher ${request.watcher}.`);
  }
  if (request.kind === "watch") {
    watchdog.watch(request.path);
  } else {
    watchdogs.delete(request.watcher);
    void watchdog.close();
  }
});
