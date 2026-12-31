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
import type { IpcSend } from "@dts/renderer/ipc-bridge";
import type { ConfigRevision } from "@providers/config";
import type { ConfigJsonValue } from "@providers/config/config-validation";
import { contextBridge, type IpcRendererEvent, ipcRenderer, webUtils } from "electron";
import { ConfigReplica } from "./config-replica";

// PREPARATION: Since we have multiple editor panes and all of them need to
// listen to a few events, we need to ramp up some of the channels' max
// listeners. We assume approx. 10 base listeners and will support up to 90 more
// The reason we run into this problem is that the preloader actually shares
// listeners across all windows
ipcRenderer.setMaxListeners(100);

// The channels of send and their messages are those of IpcSendContracts
// (source/types/renderer/ipc-bridge.ts).
const send: IpcSend = (channel, ...message) => ipcRenderer.send(channel, ...message);

// The listener of the copy is the first of its channel, so a listener of the
// page finds the new value in the copy.
const configReplica = new ConfigReplica({
  read: async (): Promise<ConfigRevision> =>
    await ipcRenderer.invoke("config-provider", { command: "get-config" }),
  write: async (key, val) =>
    await ipcRenderer.invoke("config-provider", {
      command: "set-config-single",
      payload: { key, val },
    }),
  onUpdate: (listener) => {
    ipcRenderer.on("config-provider", (_event, update: ConfigRevision) => listener(update));
  },
});

// The main process answers a request for a port to the workspace service
// (@common/modules/workspace-service) with the nonce of the request and the
// port. A port cannot cross the context bridge, so it goes to the page as a
// message of the window.
ipcRenderer.on("workspace-service-port", (event, nonce: string) => {
  window.postMessage(nonce, "*", event.ports);
});

// The process at the other side of that port ended. The page hears of it in
// the same way, so never before it has the port.
ipcRenderer.on("workspace-service-ended", (_event, nonce: string) => {
  window.postMessage({ endedPort: nonce }, "*");
});

// We need a few ipc methods
contextBridge.exposeInMainWorld("ipc", {
  send,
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
  loaded: async () => await configReplica.loaded(),
  get: (property?: string) => configReplica.get(property),
  set: async (property: string, value: ConfigJsonValue) => {
    const refusal = await configReplica.submit(property, value);
    if (refusal !== null) {
      throw new Error(refusal);
    }
  },
  submit: async (property: string, value: ConfigJsonValue) =>
    await configReplica.submit(property, value),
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
