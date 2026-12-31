/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        MainProcess, ServiceLogger
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The main process as a provider of the workspace service
 *                  sees it: the logfile, the error window for a file that
 *                  could not be written, and the desktop.
 *
 * END HEADER
 */

import { stderrError } from "@common/util/error-reporting";
import { renderLogDetails } from "@common/util/render-log-details";
import {
  LogNotification,
  OpenFilesGoneNotification,
  OpenPathRequest,
  type ServiceLogLevel,
  StoreWriteFailureNotification,
  TaskNotification,
} from "@dts/workspace-service/host";
import _ from "underscore";
import { v4 as uuid } from "uuid";
import type { MessageConnection, NotificationType } from "vscode-jsonrpc";

/** The time in which the changes of a task are collected for one message. */
const TASK_UPDATE_MS = 100;

/** A task of the service that the status bar shows. */
export interface ServiceTask {
  update(data: { info?: string; percentage?: number }): void;
  /** Ends the task: a success leaves the list, a failure stays with its cause. */
  settle(failure?: Error): void;
}

type MessageOf<N> = N extends NotificationType<infer P> ? P : never;

/** The log of the application. The log provider of the main process has the same methods. */
export interface ServiceLogger {
  verbose(message: string, details?: unknown): void;
  info(message: string, details?: unknown): void;
  warning(message: string, details?: unknown): void;
  error(message: string, details?: unknown): void;
}

export class MainProcess implements ServiceLogger {
  constructor(private readonly connection: MessageConnection) {}

  verbose(message: string, details?: unknown): void {
    this.log("verbose", message, details);
  }

  info(message: string, details?: unknown): void {
    this.log("info", message, details);
  }

  warning(message: string, details?: unknown): void {
    this.log("warning", message, details);
  }

  error(message: string, details?: unknown): void {
    this.log("error", message, details);
  }

  /** Tells the author of a file of the application that could not be written. */
  storeWriteFailed(filePath: string, failure: NodeJS.ErrnoException): void {
    this.connection
      .sendNotification(StoreWriteFailureNotification, {
        filePath,
        message: failure.message,
        errno: failure.errno ?? null,
      })
      .catch((unsent) => {
        this.error(`Could not write ${filePath}`, unsent);
      });
  }

  /** Opens a path with the application that the desktop has for it. */
  async openPath(path: string): Promise<void> {
    await this.connection.sendRequest(OpenPathRequest, { path });
  }

  /** Tells the main process of open files that are no longer on disk. */
  openFilesGone(paths: string[]): void {
    this.connection.sendNotification(OpenFilesGoneNotification, { paths }).catch((unsent) => {
      this.error("Could not report the open files that are gone", unsent);
    });
  }

  /** Lists a task in the status bar of each window. */
  startTask(title: string, info?: string): ServiceTask {
    const id = uuid();
    const state = { info: info ?? null, percentage: null as number | null };
    const send = (message: MessageOf<typeof TaskNotification>): void => {
      this.connection.sendNotification(TaskNotification, message).catch((unsent) => {
        this.error(`Could not report the task ${title}`, unsent);
      });
    };
    const report = _.throttle(() => {
      send({ id, state: "running", title, ...state });
    }, TASK_UPDATE_MS);
    report();
    return {
      update: (data) => {
        Object.assign(state, data);
        report();
      },
      settle: (failure) => {
        report.cancel();
        send({ id, state: "ended", failure: failure?.message ?? null });
      },
    };
  }

  private log(level: ServiceLogLevel, message: string, details: unknown): void {
    this.connection
      .sendNotification(LogNotification, { level, message, details: renderLogDetails(details) })
      .catch((failure) => {
        // The log is what failed, so the entry goes to the terminal.
        stderrError(message, failure);
      });
  }
}
