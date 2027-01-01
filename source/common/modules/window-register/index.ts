import "vscode-jsonrpc/browser";
import { loadData } from "@common/i18n-renderer";
import { initializeMathJax } from "@common/util/mathtex-to-html";
import { dismissNotification, showNotification } from "@common/util/show-toast";
import {
  AUTHOR_MESSAGE_ANSWER_CHANNEL,
  AUTHOR_MESSAGE_CHANNEL,
  AUTHOR_MESSAGE_WITHDRAWN_CHANNEL,
  AUTHOR_MESSAGES_READY_CHANNEL,
} from "@dts/common/author-message";
import { COMMAND_FAILED_CHANNEL } from "@dts/common/command-failure";
import loadIcons from "./load-icons";
import registerDefaultContextMenu from "./register-default-context";
import registerKeyboardPlace from "./register-keyboard-place";
import registerThemes from "./register-themes";
import { registerRendererErrorCapture } from "./renderer-error-capture";

export default async function windowRegister(): Promise<void> {
  registerRendererErrorCapture();
  window.ipc.on(COMMAND_FAILED_CHANNEL, (_event, failure) => {
    showNotification({ kind: "error", message: failure.message, timeout: 12000 });
  });
  /** The number of each message of the main process in the notification log. */
  const shown = new Map<number, number>();
  window.ipc.on(
    AUTHOR_MESSAGE_CHANNEL,
    (_event, { id, actions, requireInteraction, ...message }) => {
      const answer = (action?: number): void => {
        shown.delete(id);
        window.ipc.send(AUTHOR_MESSAGE_ANSWER_CHANNEL, { id, action });
      };
      const entry = showNotification({
        ...message,
        timeout: requireInteraction === true ? "none" : 12000,
        actions: actions.map((label, action) => ({ label, onAction: () => answer(action) })),
        onDismiss: () => answer(),
      });
      shown.set(id, entry);
    },
  );
  window.ipc.on(AUTHOR_MESSAGE_WITHDRAWN_CHANNEL, (_event, id) => {
    const entry = shown.get(id);
    if (entry !== undefined) {
      dismissNotification(entry);
    }
  });
  window.ipc.send(AUTHOR_MESSAGES_READY_CHANNEL);
  await window.config.loaded();
  await loadData();
  await loadIcons();

  await initializeMathJax(await window.ipc.invoke("mathjax-macros"));

  registerThemes();
  registerDefaultContextMenu();
  registerKeyboardPlace();
}
