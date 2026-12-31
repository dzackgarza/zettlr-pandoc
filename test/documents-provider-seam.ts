/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider test seam
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Boots the REAL DocumentManager over a workspace directory,
 *                  with the FSAL reading and writing the real files. The
 *                  descriptor of a file is the one that the parser of the
 *                  FSAL makes. A message for a window goes through the
 *                  addressing of the window provider to the windows of
 *                  the harness. A spec must import the headless Electron
 *                  harness before this.
 *
 * END HEADER
 */

import { BrowserWindow } from "electron";
import { EventEmitter } from "events";
import { readFileSync, rmSync, statSync, unlinkSync } from "fs";
import path from "path";
import type { AppServiceContainer } from "source/app/app-service-container";
import DirDelete from "source/app/service-providers/commands/dir-delete";
import FileDelete from "source/app/service-providers/commands/file-delete";
import ConfigProvider from "source/app/service-providers/config";
import DocumentManager from "source/app/service-providers/documents";
import FSAL from "source/app/service-providers/fsal";
import { parse as parseDirectory } from "source/app/service-providers/fsal/fsal-directory";
import { readDocumentFile } from "source/app/service-providers/fsal/util/document-file";
import { writeTextFile } from "source/app/service-providers/fsal/util/write-text-file";
import LogProvider from "source/app/service-providers/log";
import askSaveChanges from "source/app/service-providers/windows/dialog/ask-save-changes";
import saveFileDialog from "source/app/service-providers/windows/dialog/save-dialog";
import tellMainWindows from "source/app/service-providers/windows/tell-main-windows";
import type { IpcBroadcastArgs, IpcBroadcastContracts } from "source/types/renderer/ipc-bridge";
import { unexpectedStoreWriteFailure } from "./store-write-failure";
import {
  markdownFilesOnDisk,
  type WorkspaceServiceDouble,
  workspaceServiceDouble,
} from "./workspace-service-double";

type WatchdogListener = (event: string, filePath: string) => void;
let watchdogListener: WatchdogListener | undefined;

/** Reports a disk event to the booted manager, as the FSAL watchdog does. */
export function emitWatchdogEvent(event: "add" | "change" | "unlink", filePath: string): void {
  if (watchdogListener === undefined) {
    throw new Error("No DocumentManager subscribed to the watchdog");
  }
  watchdogListener(event, filePath);
}

/** The workspace service of the manager that booted last. */
let service: Pick<WorkspaceServiceDouble, "emit"> | undefined;

/** Tells the booted manager that paths left the listing, as the workspace index does. */
export function publishRemovedPaths(removed: string[]): void {
  if (service === undefined) {
    throw new Error("No DocumentManager listens to the workspace index");
  }
  service.emit("listing-changed", { added: [], removed });
}

/** Tells the booted manager that paths joined the listing, as the workspace index does. */
export function publishAddedPaths(added: string[]): void {
  if (service === undefined) {
    throw new Error("No DocumentManager listens to the workspace index");
  }
  service.emit("listing-changed", { added, removed: [] });
}

/** The main window of each window id of a provider, while the window is open. */
const mainWindows = new Map<string, BrowserWindow>();

/**
 * Opens the main window of the window `windowId` of a provider, as the
 * window provider does for each window of the documents provider. Without
 * it, a message for that window goes to the first open window: the main
 * window that the author used last.
 */
export function openMainWindow(windowId: string): BrowserWindow {
  const window = new BrowserWindow();
  mainWindows.set(windowId, window);
  return window;
}

/** The providers of the application that a spec gives to the DocumentManager. */
interface DocumentManagerParts {
  /**
   * The index of the workspaces, and the citation engine, which gets the
   * bibliographies of the documents. Without it, the index lists the
   * Markdown files of the workspaces.
   */
  workspaceService?: Pick<WorkspaceServiceDouble, "invoke" | "on">;
  /** Whether an open document takes a change of another program at once. */
  alwaysReloadFiles?: boolean;
}

/**
 * A booted DocumentManager whose open workspaces are `workspaces`. The file
 * dialogs open in the first one.
 */
export async function bootDocumentManager(
  workspaces: [string, ...string[]],
  parts: DocumentManagerParts = {},
): Promise<DocumentManager> {
  const [root] = workspaces;
  const watcher = {
    on: (_name: string, listener: WatchdogListener) => {
      watchdogListener = listener;
    },
    watchOnly: () => {},
    shutdown: async () => {},
  };
  const log = new LogProvider();
  const settings = {
    app: { openFiles: [], openWorkspaces: workspaces },
    editor: { autoSave: "off" as const },
    system: { avoidNewTabs: false },
    appLang: "en-US",
    files: {
      images: { openWith: "zettlr" as const },
      pdf: { openWith: "zettlr" as const },
    },
    alwaysReloadFiles: parts.alwaysReloadFiles ?? false,
  };
  const config = {
    // The directory that the last file dialog showed is the one keyed value.
    get: (key?: string) => (key === "dialogPaths.askFileDialog" ? root : settings),
    addPath: (_filePath: string) => false,
    set: (_key: string, _value: unknown) => {},
  };
  // The real provider with the values of the configuration template, for the
  // real file dialog. It is not booted: a boot reads the configuration file
  // and opens the onboarding window.
  const dialogConfig = new ConfigProvider(
    log,
    [path.resolve("static", "lang")],
    unexpectedStoreWriteFailure,
  );
  dialogConfig.set("dialogPaths.askFileDialog", root);
  const indexDouble = workspaceServiceDouble(markdownFilesOnDisk(workspaces));
  service = indexDouble;
  const appSeam = {
    log,
    config,
    fsal: {
      getWatchdog: () => watcher,
      readDocument: readDocumentFile,
      loadAnySupportedFile: async (filePath: string) => readFileSync(filePath, "utf-8"),
      // The descriptor of a folder, read from the disk at each request: the
      // Project of a document comes from its folder.
      getAnyDirectoryDescriptor: async (dirPath: string) => await parseDirectory(dirPath),
      getFilesystemMetadata: async (filePath: string) => ({ modtime: statSync(filePath).mtimeMs }),
      testAccess: FSAL.prototype.testAccess,
      writeTextFile,
    },
    recentDocs: {
      add: (_filePath: string) => {},
      markEdited: (_filePath: string) => {},
    },
    workspaceService: parts.workspaceService ?? indexDouble,
    windows: {
      // The real prompt, with no window to attach it to.
      askSaveChanges: async (detail?: string) => await askSaveChanges(null, detail),
      // The real file dialog, with no window to attach it to.
      saveFile: async (filePath: string) => await saveFileDialog(log, dialogConfig, null, filePath),
      // The real addressing, over the windows that the spec has open.
      tellMainWindows: <C extends keyof IpcBroadcastContracts>(
        windowIds: readonly string[],
        channel: C,
        ...message: IpcBroadcastArgs<C>
      ) => {
        const open = BrowserWindow.getAllWindows();
        tellMainWindows(
          windowIds
            .map((windowId) => mainWindows.get(windowId))
            .filter((window) => window !== undefined && open.includes(window)),
          open[0],
          channel,
          ...message,
        );
      },
    },
  };

  const provider = new DocumentManager(appSeam as unknown as AppServiceContainer);
  await provider.boot();
  return provider;
}

/**
 * The real file-delete command over `provider`. Its delete removes the file
 * from the disk, with no trash.
 */
export function fileDeleteCommand(provider: DocumentManager): FileDelete {
  return new FileDelete({
    log: new LogProvider(),
    documents: provider,
    fsal: {
      removeFile: async (filePath: string) => {
        unlinkSync(filePath);
      },
    },
  });
}

/**
 * The real dir-delete command over `provider`. Its delete removes the
 * folder from the disk, with no trash.
 */
export function dirDeleteCommand(provider: DocumentManager): DirDelete {
  return new DirDelete({
    documents: provider,
    fsal: {
      removeDir: async (dirPath: string) => {
        rmSync(dirPath, { recursive: true });
      },
    },
  });
}
