/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Default context menu handler
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file registers a few event listeners that will display
 *                  a default context menu for text input elements, containing
 *                  generic operations such as copy, cut, and paste.
 *
 * END HEADER
 */

import { platformAccelerator } from "@common/commands/command-registry";
import { trans } from "@common/i18n-renderer";
import showPopupMenu, {
  type AnyMenuItem,
  type Point,
} from "@common/modules/window-register/application-menu-helper";

const ipcRenderer = window.ipc;

// The following type-attributes can receive copy and paste commands
const TEXT_INPUT_TYPES = ["text", "password", "email", "number", "search", "tel", "url"];

// Holds the current close callback
let currentCallback: null | (() => void) = null;

/**
 * Registers listeners for default context menus for anything text related
 */
export default function registerDefaultContextMenu(): void {
  window.addEventListener("contextmenu", (event) => {
    if (currentCallback !== null) {
      currentCallback();
      currentCallback = null;
    }

    const target = event.target as HTMLElement;
    let type = target.getAttribute("type");
    if (type === null) {
      type = "";
    } else {
      type = type.toLowerCase();
    }

    const isTextarea = target.tagName === "TEXTAREA";
    const isInput = target.tagName === "INPUT";
    const canReceive = TEXT_INPUT_TYPES.includes(type);

    if (isTextarea || (isInput && canReceive)) {
      displayContextMenu(event.clientX, event.clientY, target as HTMLInputElement);
    }
  });

  window.addEventListener("click", (event) => {
    if (currentCallback !== null) {
      currentCallback();
      currentCallback = null;
    }
  });
}

/** The edit actions of the menu: each is a command of the window-controls channel. */
const EDIT_COMMANDS = ["cut", "copy", "paste", "selectAll"] as const;

function isEditCommand(id: string): id is (typeof EDIT_COMMANDS)[number] {
  return EDIT_COMMANDS.some((command) => command === id);
}

function displayContextMenu(posX: number, posY: number, target: HTMLInputElement): void {
  // First build the menu
  const items: AnyMenuItem[] = [
    {
      id: "cut",
      label: trans("Cut"),
      accelerator: platformAccelerator("cut"),
      type: "normal",
      enabled: !target.readOnly, // Only enable if target is not readonly
    },
    {
      id: "copy",
      label: trans("Copy"),
      accelerator: platformAccelerator("copy"),
      type: "normal",
    },
    {
      id: "paste",
      label: trans("Paste"),
      accelerator: platformAccelerator("paste"),
      type: "normal",
      enabled: !target.readOnly, // Only enable if target is not readonly
    },
    {
      type: "separator",
    },
    {
      id: "selectAll",
      label: trans("Select all"),
      accelerator: platformAccelerator("select-all"),
      type: "normal",
    },
  ];

  const point: Point = { x: posX, y: posY };
  currentCallback = showPopupMenu(point, items, (clickedID: string) => {
    // The id of an item of this menu is the window-controls command of its
    // edit action.
    if (!isEditCommand(clickedID)) {
      throw new Error(`The context menu of a text field has no item ${clickedID}.`);
    }
    ipcRenderer.send("window-controls", { command: clickedID });
    // ... and re-focus the input
    target.focus();
  });
}
