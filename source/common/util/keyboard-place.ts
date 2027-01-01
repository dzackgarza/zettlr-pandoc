/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Keyboard place
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Where the keyboard goes when no element of the window has it.
 *                  Chromium leaves it nowhere when the element that has it is
 *                  removed, hidden or disabled, and after a press of the mouse
 *                  on something that takes no keys, and then each key is lost.
 *                  It goes back to the place before, as at the end of an HTML
 *                  dialog, and at last to the document, which in Vim and Kate
 *                  has the keyboard whenever nothing else asks for it.
 *
 * END HEADER
 */

import { EditorView } from "@codemirror/view";

/** The documents of a window. */
interface KeyboardHome {
  /** Whether an element belongs to a document. */
  has: (element: Element) => boolean;
  /** Gives the keyboard to the document that the author used last. */
  take: () => void;
}

let home: KeyboardHome | undefined;

/**
 * The elements that had the keyboard since it was last in a document, and that
 * element of the document before them.
 */
let places: HTMLElement[] = [];

/** Whether the document was asked since an element had the keyboard. */
let askedHome = false;

/** Sets the documents of this window. */
export function setKeyboardHome(documents: KeyboardHome | undefined): void {
  home = documents;
}

/** Whether this window shows documents. */
export function hasKeyboardHome(): boolean {
  return home !== undefined;
}

/** An element has the keyboard now. */
export function keyboardCameTo(element: HTMLElement): void {
  askedHome = false;
  places =
    home?.has(element) === true
      ? [element]
      : [...places.filter((place) => place !== element && place.isConnected), element];
}

/** The keys that write or move in a text. The others can be keys of the menu. */
export function isKeyOfText({ altKey, ctrlKey, key, metaKey }: KeyboardEvent): boolean {
  const moves = ["Backspace", "Delete", "End", "Enter", "Home", "PageDown", "PageUp"];
  return (
    !altKey &&
    !ctrlKey &&
    !metaKey &&
    ([...key].length === 1 || key.startsWith("Arrow") || moves.includes(key))
  );
}

/**
 * Whether the author goes on to write where the keyboard is after a press on a
 * button: in the text of a document or a field beside it, such as that of its
 * search bar, or in a field of the search view that has the button.
 */
export function goesOnWritingAfter(button: Element): boolean {
  const { activeElement } = document;
  return (
    activeElement instanceof HTMLElement &&
    (activeElement.isContentEditable || activeElement.matches(":read-write")) &&
    (home?.has(activeElement) === true ||
      activeElement.closest("[role='search']")?.contains(button) === true)
  );
}

/** Whether the author selected text beside the documents, such as that of a message. */
export function textIsSelectedElsewhere(): boolean {
  const selection = window.getSelection();
  const element = selection?.anchorNode?.parentElement ?? null;
  return selection?.isCollapsed === false && element !== null && home?.has(element) !== true;
}

/** The author acts again, so the document can be asked again. */
export function askHomeAgain(): void {
  askedHome = false;
}

function canTakeKeyboard(element: HTMLElement): boolean {
  return element.isConnected && element.checkVisibility() && !element.matches(":disabled");
}

/**
 * Gives the keyboard a place when it has none. Returns whether it did: the
 * document takes it as soon as its pane shows it.
 */
export function settleKeyboard(): boolean {
  const { activeElement } = document;
  const isNowhere = activeElement === null || activeElement === document.body;
  // A window without the keyboard gets it back with the element that had it.
  if (!isNowhere || !document.hasFocus()) {
    return false;
  }
  const place = places.findLast(canTakeKeyboard);
  if (place !== undefined) {
    const view = EditorView.findFromDOM(place);
    if (view?.contentDOM === place) {
      view.focus();
    } else {
      place.focus({ preventScroll: true });
    }
    return true;
  }
  // No key reaches a document behind a dialog.
  if (home === undefined || askedHome || document.querySelector('[aria-modal="true"]') !== null) {
    return false;
  }
  askedHome = true;
  home.take();
  return true;
}
