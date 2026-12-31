/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Send-channel IPC contract fixtures
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Compile-time fixtures for the channels on which a window
 *                  sends the main process a message: window.ipc.send
 *                  and the listener onSendChannel, checked by the typecheck (test/ is in the tsconfig include), as
 *                  ipc-broadcast-channels.contract.ts does for the messages
 *                  of the main process. A @ts-expect-error that stops being
 *                  an error is a compile failure. Each message type comes
 *                  from IpcSendContracts, which imports it from its
 *                  listener (#57).
 *
 * END HEADER
 */

import type { onSendChannel } from "source/app/util/handle-ipc-channel";

declare const send: ZettlrIpcSend;
declare const listen: typeof onSendChannel;

/** A window sends a command of the table, with the payload of the command. */
export function sendsWindowControls(): void {
  send("window-controls", { command: "win-close" });
  send("window-controls", { command: "inspect-element", payload: { x: 1, y: 2 } });
  send("menu-provider", { command: "click-menu-item", payload: "menu.save" });
  send("lrt-provider", { command: "abort-task", payload: { id: "task" } });
  send("onboarding", { command: "close" });
  send("paste-image-ready", { targetDir: "/tmp", name: "image", width: 4, height: 3 });
}

export function sendsOnAnUnknownChannel(): void {
  // @ts-expect-error The table declares no channel of this name.
  send("window-control", { command: "win-close" });
}

export function sendsAnUnknownCommand(): void {
  // @ts-expect-error window-controls has no command of this name.
  send("window-controls", { command: "win-hide" });
}

export function sendsACommandWithoutItsPayload(): void {
  // @ts-expect-error drag-start carries the path of the file.
  send("window-controls", { command: "drag-start" });
}

export function sendsAnInvokeCommand(): void {
  // @ts-expect-error get-tasks is an invoke command of lrt-provider.
  send("lrt-provider", { command: "get-tasks" });
}

export function sendsAnotherPayload(): void {
  // @ts-expect-error The size of a pasted image is two numbers.
  send("paste-image-ready", { targetDir: "/tmp", name: "image", width: "4", height: "3" });
}

export function sendsWithoutAMessage(): void {
  // @ts-expect-error menu-provider carries a message.
  send("menu-provider");
}

/** A listener gets the message that the table declares, with no annotation. */
export function listensForWindowControls(): void {
  listen("window-controls", (_event, message) => {
    if (message.command === "drag-start") {
      const filePath: string = message.payload.filePath;
      return void filePath;
    }
  });
}

export function listensOnAnUnknownChannel(): void {
  // @ts-expect-error The table declares no channel of this name.
  listen("window-control", () => {});
}

export function listensForAnotherMessage(): void {
  // @ts-expect-error paste-image-ready carries the result of the window, not a path.
  listen("paste-image-ready", (_event, result: string) => {
    return void result;
  });
}

/** No request makes a window wait for the main process. */
export function theBridgeHasNoSynchronousRequest(bridge: typeof window.ipc): void {
  // @ts-expect-error The bridge of a window has no sendSync.
  bridge.sendSync("config-provider", { command: "get-config" });
}
