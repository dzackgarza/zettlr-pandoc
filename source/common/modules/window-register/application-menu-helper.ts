/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Application Menu helper
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file controls two types of menus: The menu bar which is
 *                  shown on non-macOS platforms and the context menus. On macOS
 *                  this file will not show a custom context menu but rather
 *                  forward the menu template to the main process to render a
 *                  native context menu.
 *
 * END HEADER
 */
import { reportError } from "@common/util/error-reporting";
import { v4 as uuid } from "uuid";
import ACCELERATOR_GLYPHS from "./accelerator-glyphs.json";

interface SharedItemInfo {
  id?: string;
  enabled?: boolean;
  action?: () => void;
}

export interface CheckboxRadioItem extends SharedItemInfo {
  label: string;
  accelerator?: string;
  type: "checkbox" | "radio";
  checked: boolean;
}

export interface SeparatorItem {
  type: "separator";
}

export interface SubmenuItem {
  id?: string;
  label: string;
  type: "submenu";
  enabled?: boolean;
  submenu: Array<CheckboxRadioItem | SeparatorItem | SubmenuItem | NormalItem>;
}

export interface NormalItem extends SharedItemInfo {
  label: string;
  sublabel?: string;
  accelerator?: string;
  type: "normal";
}

export type AnyMenuItem = CheckboxRadioItem | SeparatorItem | SubmenuItem | NormalItem;

// Any menu item w/o separators
export type InteractiveMenuItem = CheckboxRadioItem | SubmenuItem | NormalItem;

export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

const ipcRenderer = window.ipc;

/** Closes the menu that the window shows now. */
let closeOpenMenu: () => void = () => {};

/** One menu on the screen: the first one, or the submenu of a row. */
interface MenuLevel {
  element: HTMLElement;
  /** The rows that the author can choose, from top to bottom. */
  rows: MenuRow[];
  marked: MenuRow | null;
}

interface MenuRow {
  item: InteractiveMenuItem;
  element: HTMLElement;
}

/**
 * Recursively removes any actions found in the provided menu item.
 *
 * @param   {AnyMenuItem}  item  The menu item
 *
 * @return  {AnyMenuItem}        The modified item
 */
function removeActions(item: AnyMenuItem): AnyMenuItem {
  if (item.type === "separator") {
    return { ...item };
  }

  if (item.type === "submenu") {
    return { ...item, submenu: item.submenu.map(removeActions) };
  }

  if (item.action !== undefined) {
    return { ...item, action: undefined };
  }

  return { ...item };
}

/**
 * Recursively checks that each item has an ID.
 *
 * @param   {AnyMenuItem}  item  The menu item
 *
 * @return  {AnyMenuItem}        The modified item
 */
function ensureID(item: AnyMenuItem): AnyMenuItem {
  if (item.type === "separator") {
    return { ...item };
  }

  if (item.type === "submenu") {
    return { ...item, submenu: item.submenu.map(ensureID) };
  }

  if (item.id === undefined) {
    return { ...item, id: uuid() };
  }

  return { ...item };
}

/**
 * Recursively searches the provided menu for an item.
 *
 * @param   {AnyMenuItem[]}  items  The menu
 * @param   {string}         id     The ID
 *
 * @return  {AnyMenuItem}           Either the matching item, or undefined.
 */
function findItemById(items: AnyMenuItem[], id: string): AnyMenuItem | undefined {
  for (const item of items) {
    if (item.type === "separator") {
      continue;
    }

    if (item.type === "submenu") {
      const foundItem = findItemById(item.submenu, id);
      if (foundItem !== undefined) {
        return foundItem;
      }
      continue;
    }

    if (item.id === id) {
      return item;
    }
  }

  return undefined;
}

/**
 * Shows a popup menu. An open menu owns the keyboard, as the menus of the
 * desktop do: no key reaches what lies under it, and the keys are those of the
 * menu pattern of the ARIA Authoring Practices
 * (https://www.w3.org/WAI/ARIA/apg/patterns/menubar/#keyboardinteraction).
 *
 * @param   {Point|Rect}     position     The place of the menu
 * @param   {AnyMenuItem[]}  items        The items
 * @param   {Function}       callback     Gets the ID of a chosen item without an action
 * @param   {Function}       onClose      Called one time when the menu closed; tells
 *                                        whether the author chose an item
 * @param   {Function}       toNeighbour  Shows the menu to the left or to the right in a menu bar
 *
 * @return  {Function}                    Closes the menu
 */
export default function showPopupMenu(
  position: Point | Rect,
  items: AnyMenuItem[],
  callback?: (clickedID: string) => void,
  onClose?: (chose: boolean) => void,
  toNeighbour?: (step: -1 | 1) => void,
): () => void {
  // A window shows one menu, and its submenus.
  closeOpenMenu();

  let targetRect: Rect = {
    top: 0,
    left: 0,
    width: 0,
    height: 0,
  };

  if ("width" in position && "height" in position) {
    targetRect = position;
  } else {
    // A point is basically a rect with no width or height
    targetRect.top = position.y;
    targetRect.left = position.x;
  }

  if (process.platform === "darwin") {
    // NOTE: On macOS, we don't want the custom styled menus, but rather we want
    // the native context menus (since the custom styled menus are only
    // necessary on those platforms where you have a menu bar we have to manage)

    // Since we MUST make a round through the main process for a native context
    // menu, we must ensure each item has an ID attached to it so that our
    // callback can look up the action/callback.
    items = items.map(ensureID);

    // Furthermore, since the JSON stringifier whines when we try to pass
    // functions, we have to remove them before sending the stuff over the pipe.
    const safeItems = items.map(removeActions);

    ipcRenderer
      .invoke("menu-provider", {
        command: "display-native-context-menu",
        payload: {
          menu: safeItems,
          x: targetRect.left,
          y: targetRect.top,
        },
      })
      .catch((err): undefined => {
        reportError(err);
      })
      .then((clickedID: string | undefined) => {
        onClose?.(clickedID !== undefined);
        if (clickedID === undefined) {
          return;
        }

        // If the user did click a menu item, notify the caller
        const foundItem = findItemById(items, clickedID);
        if (foundItem === undefined) {
          return;
        } else if (foundItem.type === "separator" || foundItem.type === "submenu") {
          return;
        } else if (foundItem.action !== undefined) {
          foundItem.action();
        } else if (callback !== undefined) {
          callback(clickedID);
        } else {
          console.warn(
            `Could not trigger action for context menu item ${clickedID}: Neither action nor callback provided.`,
          );
        }
      })
      .catch((err) => {
        reportError(err);
      });
    return () => {
      /* Noop-function, since no cleanup is required */
    };
  } // END darwin specific code

  // The window listeners live as long as the menu. Every way the menu closes
  // goes through close(): a listener left behind would take every later key.
  const life = new AbortController();
  const levels: MenuLevel[] = [];
  const deepest = (): MenuLevel => levels[levels.length - 1];
  const closeFor = (chose: boolean): void => {
    if (closeOpenMenu !== close) {
      return;
    }
    closeOpenMenu = () => {};
    closeBelow(0);
    life.abort();
    onClose?.(chose);
  };
  const close = (): void => closeFor(false);

  /** Closes the menus from this depth on; 0 is the first menu. */
  const closeBelow = (depth: number): void => {
    for (const level of levels.splice(depth)) {
      level.element.remove();
    }
  };

  /** Marks one row, the one that Enter chooses. Another open submenu closes. */
  const mark = (level: MenuLevel, row: MenuRow | null): void => {
    if (level.marked === row) {
      return;
    }
    closeBelow(levels.indexOf(level) + 1);
    level.marked?.element.classList.remove("marked");
    level.marked = row;
    if (row !== null) {
      row.element.classList.add("marked");
      scrollToRow(level.element, row.element);
    }
  };

  /** Runs the item after the menu closed, as a choice in a native menu does. */
  const choose = (item: CheckboxRadioItem | NormalItem): void => {
    closeFor(true);
    if (item.action !== undefined) {
      item.action();
    } else if (item.id !== undefined && callback !== undefined) {
      callback(item.id);
    } else {
      console.warn(
        `Registered click on menu item "${item.label}", but it had neither an action, nor an ID attached to it.`,
      );
    }
  };

  const showLevel = (levelItems: AnyMenuItem[], target: Rect): MenuLevel => {
    const element = document.createElement("div");
    element.classList.add("application-menu");
    element.setAttribute("role", "menu");
    element.style.zIndex = "99999"; // Ensure it always stays on top of anything
    const level: MenuLevel = { element, rows: [], marked: null };

    for (const item of levelItems) {
      const row = renderMenuItem(item);
      element.appendChild(row);
      if (item.type === "separator" || item.enabled === false) {
        continue;
      }
      const menuRow: MenuRow = { item, element: row };
      level.rows.push(menuRow);
      row.addEventListener("mousemove", () => {
        mark(level, menuRow);
        if (item.type === "submenu") {
          openSubmenu(level, item, row);
        }
      });
      if (item.type !== "submenu") {
        row.addEventListener("mousedown", () => choose(item));
      }
    }
    // A press beside the menu closes it; one inside does not get that far, and
    // it leaves the focus where it is.
    element.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    document.body.appendChild(element);
    // Only an element of the page has a size to position it by.
    positionMenu(element, target);
    levels.push(level);
    return level;
  };

  const openSubmenu = (level: MenuLevel, item: SubmenuItem, row: HTMLElement): MenuLevel => {
    const depth = levels.indexOf(level) + 1;
    // The submenu goes to the other side of the row where it finds no room.
    return levels.at(depth) ?? showLevel(item.submenu, row.getBoundingClientRect());
  };

  /** Marks the next row from the marked one that fits, around the end. */
  const markNext = (step: -1 | 1, fits: (row: MenuRow) => boolean = () => true): void => {
    const level = deepest();
    const { rows, marked } = level;
    const start = marked === null ? (step === 1 ? -1 : rows.length) : rows.indexOf(marked);
    for (let i = 1; i <= rows.length; i++) {
      const row = rows[(start + step * i + 2 * rows.length) % rows.length];
      if (fits(row)) {
        mark(level, row);
        return;
      }
    }
  };

  /** Enters the submenu of the marked row; false when that row has none. */
  const enterSubmenu = (): boolean => {
    const level = deepest();
    if (level.marked?.item.type !== "submenu") {
      return false;
    }
    const submenu = openSubmenu(level, level.marked.item, level.marked.element);
    mark(submenu, submenu.rows.at(0) ?? null);
    return true;
  };

  const onKey = (event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const level = deepest();
    switch (event.key) {
      case "ArrowDown":
        markNext(1);
        break;
      case "ArrowUp":
        markNext(-1);
        break;
      case "Home":
        mark(level, level.rows.at(0) ?? null);
        break;
      case "End":
        mark(level, level.rows.at(-1) ?? null);
        break;
      case "ArrowRight":
        if (!enterSubmenu()) {
          toNeighbour?.(1);
        }
        break;
      case "ArrowLeft":
        if (levels.length > 1) {
          closeBelow(levels.length - 1);
        } else {
          toNeighbour?.(-1);
        }
        break;
      case "Enter":
      case " ":
        if (!enterSubmenu() && level.marked !== null && level.marked.item.type !== "submenu") {
          choose(level.marked.item);
        }
        break;
      case "Escape":
        if (levels.length > 1) {
          closeBelow(levels.length - 1);
        } else {
          close();
        }
        break;
      case "Tab":
        close();
        break;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
          const typed = event.key.toLocaleLowerCase();
          markNext(1, ({ item }) => item.label.toLocaleLowerCase().startsWith(typed));
        }
    }
  };

  if (window.config.get("debug") === true) {
    // In debug mode, add an "inspect element" menu item to each and every
    // context menu that is being opened.
    items = [
      ...items,
      { type: "separator" },
      {
        label: "Inspect Element",
        type: "normal",
        action() {
          ipcRenderer.send("window-controls", {
            command: "inspect-element",
            payload: {
              // If we only have a point, width and height will be 0,
              // and 0/2 = 0 ¯\_(ツ)_/¯
              x: targetRect.left + targetRect.width / 2,
              y: targetRect.top + targetRect.height / 2,
            },
          });
        },
      },
    ];
  }

  closeOpenMenu = close;
  showLevel(items, targetRect);
  // The first listener of a key, before the document and the shortcuts of the window.
  window.addEventListener("keydown", onKey, { capture: true, signal: life.signal });
  // A press beside the menu, or another window that takes the keyboard, closes it.
  window.addEventListener("mousedown", close, { signal: life.signal });
  window.addEventListener("blur", close, { signal: life.signal });

  // The caller closes the menu programmatically with this function
  return close;
}

/** Scrolls a menu that is higher than the window until the row is in it. */
function scrollToRow(menu: HTMLElement, row: HTMLElement): void {
  if (row.offsetTop < menu.scrollTop) {
    menu.scrollTop = row.offsetTop;
  } else if (row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight) {
    menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight;
  }
}

/**
 * Renders a single submenu item
 *
 * @param   {any}          item          The item with necessary properties
 * @param   {string}       elementClass  An optional elementClass to apply to the container
 *
 * @return  {HTMLElement}                The rendered element
 */
function renderMenuItem(item: AnyMenuItem, elementClass?: string): HTMLElement {
  // First create the item
  const menuItem = document.createElement("div");
  menuItem.classList.add("menu-item");
  if (item.type !== "separator" && item.enabled === false) {
    menuItem.classList.add("disabled");
  }

  menuItem.classList.add(item.type);
  menuItem.setAttribute("role", item.type === "separator" ? "separator" : "menuitem");
  if (item.type === "submenu") {
    menuItem.setAttribute("aria-haspopup", "menu");
  }
  if ("id" in item) {
    menuItem.dataset.id = item.id;
  }

  // In case the caller wants an additional class on the item
  if (elementClass !== undefined) {
    menuItem.classList.add(elementClass);
  }

  // Then the optional status element
  const statusElement = document.createElement("div");
  statusElement.classList.add("status");
  menuItem.appendChild(statusElement);

  // Specials for checkboxes and radios
  if (item.type === "checkbox" && item.checked) {
    const icon = document.createElement("cds-icon");
    icon.setAttribute("shape", "check");
    statusElement.appendChild(icon);
  } else if (item.type === "radio") {
    const icon = document.createElement("cds-icon");
    icon.setAttribute("shape", item.checked ? "dot-circle" : "circle");
    statusElement.appendChild(icon);
  }

  const labelElement = document.createElement("div");
  labelElement.classList.add("label");
  if (item.type !== "separator") {
    labelElement.textContent = item.label;
  }
  menuItem.appendChild(labelElement);

  // After the label, an additional accelerator (or submenu) indicator
  const afterElement = document.createElement("div");
  afterElement.classList.add("after-element");
  menuItem.appendChild(afterElement);

  if (item.type === "submenu") {
    const submenuIndicator = document.createElement("cds-icon");
    submenuIndicator.setAttribute("shape", "angle");
    submenuIndicator.setAttribute("direction", "right");
    afterElement.appendChild(submenuIndicator);
  } else if (item.type !== "separator" && item.accelerator != null) {
    const accel = document.createElement("span");
    let acc = item.accelerator;
    // Make the accelerator system-specific
    acc = acc.replace("CmdOrCtrl", process.platform === "darwin" ? "Cmd" : "Ctrl");
    acc = acc.replace("CommandOrControl", process.platform === "darwin" ? "Cmd" : "Ctrl");

    // Some improvements to legibility
    acc = acc.replace("Command", "Cmd");
    acc = acc.replace("Control", "Ctrl");
    acc = acc.replace("Minus", "-");
    acc = acc.replace("Delete", "Del");

    // Replace some common keycodes with their correct symbols
    const glyphs =
      process.platform === "darwin"
        ? { ...ACCELERATOR_GLYPHS.allPlatforms, ...ACCELERATOR_GLYPHS.darwin }
        : ACCELERATOR_GLYPHS.allPlatforms;
    for (const [keyName, glyph] of Object.entries(glyphs)) {
      acc = acc.replace(keyName, glyph);
    }

    // Afterwards, remove all plus signs for macOS. Windows and Linux still
    // use Plus-signs to display accelerators
    if (process.platform === "darwin") {
      acc = acc.replace(/\+/g, " "); // Use a thin space (U+2009)
      acc = acc.replace("Plus", "+"); // Obviously, needs to come last
    }

    accel.textContent = acc;
    afterElement.appendChild(accel);
  }

  return menuItem;
}

/**
 * The lower edge of the title bar that the app draws (see WindowChrome.vue). The
 * window's own buttons lie above every menu there. 0 without such a bar.
 */
function windowContentTop(): number {
  const value = getComputedStyle(document.body).getPropertyValue("--window-content-top");
  return value === "" ? 0 : Number.parseFloat(value);
}

/**
 * Positions a menu correctly on the screen so that it is completely visible.
 *
 * @param   {HTMLElement}  menu    The menu to position
 * @param   {Rect}         target  The target rectancle
 */
function positionMenu(menu: HTMLElement, target: Rect): void {
  // Now position the element: First generally where it is supposed to be.
  const PADDING = 10; // Generic padding to the edges of the window
  menu.style.top = `${target.top}px`;
  menu.style.left = `${target.left + target.width}px`;
  const bounds = menu.getBoundingClientRect();

  const spaceToTheLeft = bounds.x;
  const spaceToTheRight = window.innerWidth - bounds.right;

  // Second, we have to check if it's on the right side. If not, and if on the
  // other side is more space, swap it to there.
  if (bounds.right > window.innerWidth && spaceToTheRight < spaceToTheLeft) {
    // Swap the menu to the other side
    menu.style.left = `${target.left - bounds.width}px`;
  }

  // Third, check the height: Move it up until it's aligned with the bottom, at
  // most to the title bar. A menu that is higher than this room scrolls in it.
  if (bounds.bottom > window.innerHeight) {
    const highest = windowContentTop() + PADDING;
    const room = window.innerHeight - highest - PADDING;
    menu.style.top = `${highest + Math.max(0, room - bounds.height)}px`;
    if (bounds.height > room) {
      menu.style.height = `${room}px`;
    }
  }
}
