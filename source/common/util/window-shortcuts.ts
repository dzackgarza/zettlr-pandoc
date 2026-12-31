/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Shortcuts of a window
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The window-level shortcuts: a component listens for their
 *                  names (`onWindowShortcut`), and a name comes from an item of
 *                  the application menu, from a gesture that the main process
 *                  sees, or from the window itself, which runs the shortcut of a
 *                  pressed key at once (`win-main/util/window-keys.ts`).
 *
 * END HEADER
 */

import type { ShortcutName } from "@dts/common/shortcut-names";

type ShortcutListener = (name: ShortcutName) => void;

const listeners = new Set<ShortcutListener>();
let stopMessages: (() => void) | undefined;

/** Listens for the shortcuts of this window. Returns the end of the listening. */
export function onWindowShortcut(listener: ShortcutListener): () => void {
  listeners.add(listener);
  stopMessages ??= window.ipc.on("shortcut", (_event, name) => {
    runWindowShortcut(name);
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopMessages?.();
      stopMessages = undefined;
    }
  };
}

/** Runs a shortcut in this window: each listener gets its name. */
export function runWindowShortcut(name: ShortcutName): void {
  for (const listener of [...listeners]) {
    listener(name);
  }
}
