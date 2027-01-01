/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Changes of documents by the author
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A document that the author opens, closes or moves is the
 *                  work of the main process: it answers the window, and it sends
 *                  each window its tabs. These functions keep the keys that the
 *                  author presses in between, so none reaches the document that
 *                  the author left.
 *
 * END HEADER
 */

import { holdKeys } from "./type-ahead";

const waitingForEcho = new Map<number, () => void>();
let listeningForEcho = false;
let nextToken = 0;

/**
 * Ends when each message is here that the main process sent this window before
 * it got this question. The answer of an `invoke` has another way than the
 * messages, so it can come before them.
 */
export async function mainProcessEcho(): Promise<void> {
  if (!listeningForEcho) {
    listeningForEcho = true;
    window.ipc.on("echo", (_event, token) => {
      waitingForEcho.get(token)?.();
      waitingForEcho.delete(token);
    });
  }
  const token = nextToken++;
  await new Promise<void>((resolve) => {
    waitingForEcho.set(token, resolve);
    window.ipc.send("echo", token);
  });
}

/**
 * Runs a request of the author that can make another document the active one, or
 * open another window. A window of its own has the keyboard at the end.
 * The keys pressed from now on go to the document that the window shows when
 * the request ended and its document has its text.
 */
export async function changeDocuments<T>(request: () => Promise<T>): Promise<T> {
  return await holdKeys(async () => {
    try {
      return await request();
    } finally {
      await mainProcessEcho();
    }
  });
}

/**
 * Runs an item of the application menu. Its command can come back to this window
 * as a shortcut, and the keys pressed until then wait for it.
 */
export function clickMenuItem(id: string): Promise<void> {
  return changeDocuments(async () => {
    window.ipc.send("menu-provider", { command: "click-menu-item", payload: id });
  });
}
