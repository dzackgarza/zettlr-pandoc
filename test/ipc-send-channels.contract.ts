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
 *                  sends the main process a message: window.ipc.send,
 *                  window.ipc.sendSync and the listeners onSendChannel,
 *                  onSendSyncChannel and onSendSyncBareChannel, checked by
 *                  the typecheck (test/ is in the tsconfig include), as
 *                  ipc-broadcast-channels.contract.ts does for the messages
 *                  of the main process. A @ts-expect-error that stops being
 *                  an error is a compile failure. Each message type comes
 *                  from IpcSendContracts, IpcSendSyncContracts or
 *                  IpcSendSyncBareContracts, which import it from its
 *                  listener (#57).
 *
 * END HEADER
 */

import type { ConfigJsonValue } from "@providers/config/config-validation";
import type { ConfigOptions } from "@providers/config/get-config-template";
import type {
  onSendChannel,
  onSendSyncBareChannel,
  onSendSyncChannel,
} from "source/app/util/handle-ipc-channel";
import type { EnvironmentInfo } from "source/types/common/environment";

declare const send: ZettlrIpcSend;
declare const sendSync: ZettlrIpcSendSync;
declare const listen: typeof onSendChannel;
declare const answer: typeof onSendSyncChannel;
declare const answerBare: typeof onSendSyncBareChannel;
declare const config: ConfigOptions;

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

/** The answer of sendSync has the type of the response of its request. */
export function readsTheConfiguration(): void {
  const whole: ConfigOptions = sendSync("config-provider", { command: "get-config" });
  const value: ConfigJsonValue = sendSync("config-provider", {
    command: "get-config",
    payload: { key: "zkn.idGen" },
  });
  const refusal: string | null = sendSync("config-provider", {
    command: "set-config-single",
    payload: { key: "zkn.idGen", val: "%Y" },
  });
  const environment: EnvironmentInfo = sendSync("environment-info");
  return void [whole, value, refusal, environment];
}

export function readsOneValueAsTheConfiguration(): void {
  // @ts-expect-error get-config with a key gives the value of the key.
  const whole: ConfigOptions = sendSync("config-provider", {
    command: "get-config",
    payload: { key: "zkn.idGen" },
  });
  return void whole;
}

export function asksOnAnUnknownChannel(): void {
  // @ts-expect-error The tables declare no sendSync channel of this name.
  sendSync("stats-provider", { command: "get-data" });
}

export function asksWithAnUnknownCommand(): void {
  // @ts-expect-error config-provider has no sendSync command of this name.
  sendSync("config-provider", { command: "get-config-all" });
}

export function asksAnInvokeCommandSynchronously(): void {
  // @ts-expect-error get-items is an invoke command of citeproc-provider.
  sendSync("citeproc-provider", { command: "get-items", payload: { database: "library.bib" } });
}

export function asksTheEnvironmentWithAMessage(): void {
  // @ts-expect-error environment-info takes no message.
  sendSync("environment-info", { command: "get" });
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

/** A handler map has one handler for each command, with its response. */
export function answersTheConfiguration(): void {
  answer("config-provider", {
    "get-config": (_event, { payload }) => (payload === undefined ? config : config.zkn.idGen),
    "set-config-single": () => null,
  });
}

export function answersWithoutACommand(): void {
  // @ts-expect-error The map has no handler for set-config-single.
  answer("config-provider", {
    "get-config": () => config,
  });
}

export function answersWithAnotherResponse(): void {
  answer("config-provider", {
    "get-config": () => config,
    // @ts-expect-error set-config-single answers null or the reason, not a boolean.
    "set-config-single": () => true,
  });
}

export function answersTheEnvironmentWithAnotherValue(): void {
  // @ts-expect-error environment-info answers the environment, not its tray flag.
  answerBare("environment-info", () => true);
}
