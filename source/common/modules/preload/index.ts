/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        BrowserWindow preload script
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file is being executed by every BrowserWindow instance
 *                  and has the task to provide needed Electron APIs into the
 *                  sandboxed renderers.
 *
 * END HEADER
 */

import type { IpcValue } from "@dts/common/ipc";
import type { IpcSend, IpcSendSync } from "@dts/renderer/ipc-bridge";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import type { ConfigJsonValue } from "@providers/config/config-validation";
import { contextBridge, type IpcRendererEvent, ipcRenderer, webUtils } from "electron";

// PREPARATION: Since we have multiple editor panes and all of them need to
// listen to a few events, we need to ramp up some of the channels' max
// listeners. We assume approx. 10 base listeners and will support up to 90 more
// The reason we run into this problem is that the preloader actually shares
// listeners across all windows
ipcRenderer.setMaxListeners(100);

// The channels of send and sendSync and their messages are those of the send
// tables of source/types/renderer/ipc-bridge.ts (IpcSendContracts,
// IpcSendSyncContracts, IpcSendSyncBareContracts). Electron types the answer
// of sendSync as `any`; the table states it.
const send: IpcSend = (channel, ...message) => ipcRenderer.send(channel, ...message);
const sendSync: IpcSendSync = (channel: string, ...message: unknown[]) =>
  ipcRenderer.sendSync(channel, ...message);

// The main process answers a request for a port to the workspace service
// (@common/modules/workspace-service) with the nonce of the request and the
// port. A port cannot cross the context bridge, so it goes to the page as a
// message of the window.
ipcRenderer.on("workspace-service-port", (event, nonce: string) => {
  window.postMessage(nonce, "*", event.ports);
});

// We need a few ipc methods
contextBridge.exposeInMainWorld("ipc", {
  send,
  sendSync,
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  invoke: async (channel: string, ...args: IpcValue[]) =>
    await ipcRenderer.invoke(channel, ...args),
  on: (channel: string, listener: (event: undefined, ...args: IpcValue[]) => void) => {
    // NOTE: We're returning a stopListening() callback here since the function
    // will be cloned across the context bridge, so not the same object, hence
    // it cannot be removed otherwise.
    const callback = (_event: IpcRendererEvent, ...args: IpcValue[]): void => {
      // Omit the event when calling the listener
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      listener(undefined, ...args);
    };
    ipcRenderer.on(channel, callback);

    return () => ipcRenderer.off(channel, callback);
  },
});

contextBridge.exposeInMainWorld("config", {
  get: function (property?: string) {
    if (property === undefined) {
      return sendSync("config-provider", { command: "get-config" });
    }
    return sendSync("config-provider", { command: "get-config", payload: { key: property } });
  },
  set: function (property: string, value: ConfigJsonValue) {
    const refusal = sendSync("config-provider", {
      command: "set-config-single",
      payload: { key: property, val: value },
    });
    if (refusal !== null) {
      throw new Error(refusal);
    }
  },
});

contextBridge.exposeInMainWorld("getCitationCallback", function (database: CitationDatabase): (
  citations: CiteItem[],
  composite: boolean,
) => string | undefined {
  return function (citations: CiteItem[], composite: boolean): string | undefined {
    const response = sendSync("citeproc-provider", {
      command: "get-citation-sync",
      payload: { database, citations, composite },
    });
    if (!response.ok) {
      throw new Error(response.error);
    }
    return response.value;
  };
});

// Expose the subset of process properties we need
contextBridge.exposeInMainWorld("process", {
  platform: process.platform,
  version: process.version,
  versions: process.versions,
  arch: process.arch,
  uptime: () => process.uptime(),
  getSystemVersion: process.getSystemVersion(),
  env: Object.assign({}, process.env),
  argv: process.argv,
});

// Allow renderers to retrieve the absolute file path for any file object that
// points to a file on disk
contextBridge.exposeInMainWorld("getPathForFile", function (file: File): string | undefined {
  try {
    const filePath = webUtils.getPathForFile(file);
    return filePath !== "" ? filePath : undefined;
  } catch (err) {
    return undefined;
  }
});
