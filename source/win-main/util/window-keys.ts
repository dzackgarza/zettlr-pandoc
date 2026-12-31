/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Keys of the main window
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Runs the command of a pressed key in the window. The
 *                  application menu shows the same keys, and the main window
 *                  gets a key before the menu does. As in Visual Studio Code,
 *                  whose menu only shows the keys (`registerAccelerator:
 *                  false`), the window acts on the key itself: a key that went
 *                  through the menu would come back from the main process while
 *                  the keys after it are already in the old document.
 *
 * END HEADER
 */

import {
  type CommandRegistration,
  commandRegistry,
  getConfiguredShortcut,
  type ShortcutConfig,
} from "@common/commands/command-registry";
import { changeDocuments, clickMenuItem } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { normalizeShortcut } from "@common/util/shortcuts";
import { waitForWindow } from "@common/util/type-ahead";
import { runWindowShortcut } from "@common/util/window-shortcuts";
import { computed } from "vue";
import { base, keyName, shift } from "w3c-keyname";

/**
 * The spellings under which a key press can be bound, the first one first, in
 * the form of `normalizeShortcut`. Reference: `runHandlers` of @codemirror/view
 * (src/keymap.ts), so a window command and an editor command of one spelling
 * have one key.
 */
export function shortcutsOfKey(event: KeyboardEvent): string[] {
  const withModifiers = (name: string, withShift: boolean): string =>
    [
      withShift && event.shiftKey ? "Shift-" : "",
      event.metaKey ? "Meta-" : "",
      event.ctrlKey ? "Ctrl-" : "",
      event.altKey ? "Alt-" : "",
      name,
    ].join("");
  const name = keyName(event);
  const isCharacter = [...name].length === 1 && name !== " ";
  const names = [withModifiers(name, !isCharacter)];
  if (!isCharacter) {
    return names;
  }
  // Ctrl+Alt is AltGr on Windows, and Option types characters on macOS.
  const typesCharacter =
    (process.platform === "win32" && event.ctrlKey && event.altKey) ||
    (process.platform === "darwin" && event.altKey && !event.ctrlKey && !event.metaKey);
  const baseName = base[event.keyCode];
  if (
    (event.altKey || event.metaKey || event.ctrlKey) &&
    !typesCharacter &&
    baseName !== undefined &&
    baseName !== name
  ) {
    names.push(withModifiers(baseName, true));
    if (event.shiftKey && shift[event.keyCode] !== undefined) {
      names.push(withModifiers(shift[event.keyCode], false));
    }
  } else if (event.shiftKey) {
    names.push(withModifiers(name, true));
  }
  return names;
}

/** The commands with a menu item, by the key that the author gave them. */
function commandsByKey(shortcuts: ShortcutConfig): Map<string, CommandRegistration> {
  const commands = new Map<string, CommandRegistration>();
  for (const command of commandRegistry.all()) {
    const key = "menuItems" in command ? getConfiguredShortcut(command.id, shortcuts) : undefined;
    if (key !== undefined) {
      commands.set(normalizeShortcut(key, process.platform), command);
    }
  }
  return commands;
}

/** Cut, Copy and Paste: Chromium sends their event when it carries them out. */
const CLIPBOARD_EVENTS: Record<string, string> = { copy: "copy", cut: "cut", paste: "paste" };

/**
 * Runs the menu item of a key. The menu of the application would run it too,
 * but the window would not know that another window opens, and the menu does
 * not see a key that waited for a change (`holdKeys`).
 */
async function runMenuItem({ id, menuItems }: CommandRegistration): Promise<void> {
  const item = menuItems?.[0];
  if (item === undefined) {
    return;
  }
  const event = CLIPBOARD_EVENTS[id];
  if (event === undefined) {
    await clickMenuItem(item);
    return;
  }
  await changeDocuments(async () => {
    const done = waitForWindow((end, signal) => {
      window.addEventListener(event, end, { capture: true, signal });
    });
    await Promise.all([clickMenuItem(item), done]);
  });
}

/**
 * Runs each window command on its key. A key that an element of the window took
 * (`preventDefault`), as the keymap of the editor does, runs no window command.
 *
 * @param  shortcuts  Reads the configured keys
 */
export function listenForWindowKeys(shortcuts: () => ShortcutConfig): void {
  const commands = computed(() => commandsByKey(shortcuts()));
  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) {
      return;
    }
    const command = shortcutsOfKey(event)
      .map((name) => commands.value.get(name))
      .find((candidate) => candidate !== undefined);
    if (command === undefined) {
      return;
    }
    if (command.shortcut !== undefined) {
      event.preventDefault();
      runWindowShortcut(command.shortcut);
    } else if (!event.isTrusted || command.fixed !== true) {
      // The platform itself carries out its keys, such as Copy.
      event.preventDefault();
      runMenuItem(command).catch((err) => reportError(err));
    }
  });
}
