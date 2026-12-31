/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The messages between the main process and the workspace
 *                  service
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What starts the workspace service, and the messages of
 *                  its connection to the main process that no window sends or
 *                  gets: the log, the configuration, the messages of the
 *                  desktop, the end.
 *
 * END HEADER
 */

import type { ConfigOptions } from "@providers/config/get-config-template";
import { NotificationType, RequestType, RequestType0 } from "vscode-jsonrpc";

/** What the process cannot find out itself: a utility process has no `app`. */
export interface ServiceEnvironment {
  userData: string;
  home: string;
  /** The directories of the translations, the first match wins. */
  translationDirectories: string[];
  /** Whether what an earlier version stored about the files is to be made again. */
  clearDerivedState: boolean;
}

/**
 * The messages to the process itself. The first one is `start`, with the
 * port of the main process; each `connect` brings the port of a window.
 */
export type ServiceProcessMessage =
  { type: "start"; environment: ServiceEnvironment; config: ConfigOptions } | { type: "connect" };

export type ServiceLogLevel = "verbose" | "info" | "warning" | "error";

/** From the service: one entry of the log, its details as text. */
export const LogNotification = new NotificationType<{
  level: ServiceLogLevel;
  message: string;
  details: string | null;
}>("host/log");

/** From the service: a file of the application could not be written. */
export const StoreWriteFailureNotification = new NotificationType<{
  filePath: string;
  message: string;
  errno: number | null;
}>("host/store-write-failure");

/** From the service: open a path with the application of the desktop. */
export const OpenPathRequest = new RequestType<{ path: string }, null, void>("host/open-path");

/**
 * From the service: a task of the status bar started, went on or ended. The
 * first message of an `id` starts its task.
 */
export const TaskNotification = new NotificationType<
  | { id: string; state: "running"; title: string; info: string | null; percentage: number | null }
  | { id: string; state: "ended"; failure: string | null }
>("host/task");

/** From the service: open files that are no longer on disk. */
export const OpenFilesGoneNotification = new NotificationType<{ paths: string[] }>(
  "host/open-files-gone",
);

/**
 * To the service: the configuration changed. `option` is the path of the
 * option, or null when it is not one option.
 */
export const ConfigNotification = new NotificationType<{
  option: string | null;
  config: ConfigOptions;
}>("host/config");

/** To the service: write what is unwritten, and answer. The process ends after it. */
export const ShutdownRequest = new RequestType0<null, void>("host/shutdown");
