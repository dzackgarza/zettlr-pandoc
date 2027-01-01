/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        RootWatchers, RootWatcher
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The watchers of the open roots, on one thread of their own.
 *                  The first scan of a watcher looks at each path of a root
 *                  and asks the system to watch it. For a large folder that
 *                  takes the event loop for seconds, and the event loop of
 *                  the workspace service answers the windows. Visual Studio
 *                  Code has its watchers in a process of their own for the
 *                  same reason (`platform/files/node/watcher`): the other
 *                  processes only hear the events.
 *
 * END HEADER
 */

import type { ConfigOptions } from "@providers/config/get-config-template";
import type { EventName } from "chokidar/handler.js";
import path from "path";
import type { ServiceLogger } from "source/workspace-service/main-process";
import { Worker } from "worker_threads";

/** The thread program of the built app, the entry `watcher-thread` of `webpack.main.config.js`. */
export const BUNDLED_WATCHER_THREAD = path.join(__dirname, "watcher-thread.cjs");

/** What an event says of the path. A message between threads has no `fs.Stats`. */
export interface WatchedStats {
  mtimeMs: number;
  isSymbolicLink: boolean;
}

export type WatchedEvent = [event: EventName, absPath: string, stats?: WatchedStats];

/** What the service asks of the thread. */
export type WatcherRequest =
  | { kind: "open"; watcher: number; config: ConfigOptions }
  | { kind: "watch"; watcher: number; path: string }
  | { kind: "close"; watcher: number };

/** What the thread tells the service, in the order in which it happened. */
export type WatcherMessage =
  | { kind: "events"; watcher: number; events: WatchedEvent[] }
  | { kind: "scanned"; watcher: number }
  | { kind: "closed"; watcher: number }
  | { kind: "log"; level: keyof ServiceLogger; message: string };

/** The listeners of one watcher. */
export interface RootListeners {
  /** The first event of each path is the path as the first scan found it. */
  onEvent(event: EventName, absPath: string, stats?: WatchedStats): void;
  /** The first scan ended, so from here on an event names a change. */
  onScanned(): void;
}

/** The watcher of one root. */
export interface RootWatcher {
  watchPath(absPath: string): void;
  /** Resolves when the watcher holds no file any more. Its listeners hear nothing from the call on. */
  shutdown(): Promise<void>;
}

export class RootWatchers {
  private thread: Worker | undefined;
  private lastId = 0;
  private readonly open = new Map<number, RootListeners>();
  private readonly closing = new Map<number, () => void>();

  /** @param threadFile  The program of the thread, `watcher-thread.ts` */
  constructor(
    private readonly threadFile: string,
    private readonly log: ServiceLogger,
  ) {}

  /** Makes a watcher, which watches nothing before `watchPath`. */
  create(config: ConfigOptions, listeners: RootListeners): RootWatcher {
    this.thread ??= this.start();
    const watcher = ++this.lastId;
    this.open.set(watcher, listeners);
    this.ask({ kind: "open", watcher, config });
    return {
      watchPath: (absPath) => {
        this.ask({ kind: "watch", watcher, path: absPath });
      },
      shutdown: async () => {
        this.open.delete(watcher);
        await new Promise<void>((resolve) => {
          this.closing.set(watcher, resolve);
          this.ask({ kind: "close", watcher });
        });
      },
    };
  }

  /** Ends the thread. Each watcher is shut down before. */
  async shutdown(): Promise<void> {
    await this.thread?.terminate();
    this.thread = undefined;
  }

  private ask(request: WatcherRequest): void {
    if (this.thread === undefined) {
      throw new Error("The thread of the watchers has ended.");
    }
    this.thread.postMessage(request);
  }

  /**
   * A failure of the thread has no listener here, so it is a failure of the
   * service: without the watchers, no list and no result is true any more.
   */
  private start(): Worker {
    const thread = new Worker(this.threadFile);
    thread.on("message", (message: WatcherMessage) => {
      if (message.kind === "events") {
        for (const event of message.events) {
          this.open.get(message.watcher)?.onEvent(...event);
        }
      } else if (message.kind === "scanned") {
        this.open.get(message.watcher)?.onScanned();
      } else if (message.kind === "closed") {
        this.closing.get(message.watcher)?.();
        this.closing.delete(message.watcher);
      } else {
        this.log[message.level](message.message);
      }
    });
    return thread;
  }
}
