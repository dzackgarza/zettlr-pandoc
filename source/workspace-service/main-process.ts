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
  OpenPathRequest,
  type ServiceLogLevel,
  StoreWriteFailureNotification,
} from "@dts/workspace-service/host";
import type { MessageConnection } from "vscode-jsonrpc";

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

  private log(level: ServiceLogLevel, message: string, details: unknown): void {
    this.connection
      .sendNotification(LogNotification, { level, message, details: renderLogDetails(details) })
      .catch((failure) => {
        // The log is what failed, so the entry goes to the terminal.
        stderrError(message, failure);
      });
  }
}
