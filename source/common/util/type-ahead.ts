/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Type-ahead
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Keeps the keys that the author presses while the keyboard is on
 *                  its way to another place of the window: another document, a
 *                  panel, a dialog. The place that has the keyboard at the press
 *                  gets none of them. They go in their order to the place that
 *                  has the keyboard at the end of the change, as Vim keeps
 *                  typed keys while a command runs (`:help typeahead`).
 *
 * END HEADER
 */

import { EditorView } from "@codemirror/view";
import { reportError } from "@common/util/error-reporting";
import { nextTick } from "vue";
import { settleKeyboard } from "./keyboard-place";

/** A key press, or the text that an input method made from key presses. */
type Held = { event: KeyboardEvent } | { text: string };

/** The changes under way that move the keyboard. */
let changes = 0;
let held: Held[] = [];
let delivering = false;
let listening = false;

/**
 * Runs a change that gives the keyboard to another place, and keeps the keys
 * that the author presses until it ended. The change ends when the new place
 * has the keyboard, or when the change is refused; then the keys go to the
 * place that has the keyboard. A change can hold the keys while another one
 * holds them.
 *
 * @param  change   The change. No key reaches the window until it settles.
 * @param  pressed  A key press that waits for this change, before all others
 */
export async function holdKeys<T>(change: () => Promise<T>, pressed?: KeyboardEvent): Promise<T> {
  listenForKeys();
  changes++;
  if (pressed !== undefined) {
    held.unshift({ event: pressed });
  }
  try {
    return await change();
  } finally {
    // The watchers of the window react to what the change did, and one of them
    // can hold the keys further: the document of the new tab loads.
    await nextTick();
    endChange();
  }
}

function endChange(): void {
  changes--;
  deliverHeld().catch((err) => reportError(err));
}

/** Ends each wait that the author gave up (`waitForWindow`). */
const endWaits = new Set<() => void>();

/**
 * Waits for something that happens in the window, inside a change that holds
 * the keys. A window without the keyboard gets no keys, and an author who
 * presses the mouse or Escape does not wait any more: the wait ends then too.
 *
 * @param  start  Begins to listen; it calls `done` at the end and stops with `signal`
 */
export async function waitForWindow(
  start: (done: () => void, signal: AbortSignal) => void,
): Promise<void> {
  const settled = new AbortController();
  const { signal } = settled;
  await new Promise<void>((resolve) => {
    const done = (): void => resolve();
    endWaits.add(done);
    signal.addEventListener("abort", () => endWaits.delete(done));
    window.addEventListener("blur", done, { signal });
    window.addEventListener("pointerdown", done, { signal, capture: true });
    start(done, signal);
  });
  settled.abort();
}

/**
 * Waits until the keyboard is in an element, for a change that shows a field
 * which takes the focus itself.
 *
 * @param  find  Finds the element; it can come into the window later
 */
export async function keyboardIn(find: () => Element | null | undefined): Promise<void> {
  const isThere = (): boolean => find()?.contains(document.activeElement) === true;
  await nextTick();
  if (isThere() || !document.hasFocus()) {
    return;
  }
  await waitForWindow((done, signal) => {
    document.addEventListener("focusin", () => isThere() && done(), { signal });
  });
}

/** Whether keys wait for a change or are on the way to their place. */
export function holdsKeys(): boolean {
  return changes > 0 || delivering;
}

const MODIFIER_KEYS = ["Alt", "AltGraph", "CapsLock", "Control", "Fn", "Meta", "NumLock", "Shift"];

function listenForKeys(): void {
  if (listening) {
    return;
  }
  listening = true;
  window.addEventListener(
    "keydown",
    (event) => {
      // The keys that this file delivers are not trusted: they pass.
      if (!event.isTrusted || !holdsKeys() || MODIFIER_KEYS.includes(event.key)) {
        return;
      }
      if (event.isComposing || event.keyCode === 229 || event.key === "Dead") {
        catchComposition();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      held.push({ event });
      if (event.key === "Escape") {
        endWaits.forEach((end) => end());
      }
    },
    true,
  );
  // Another window took the keyboard, such as a dialog of the system that asks
  // about this change: the keys before it were for that window.
  window.addEventListener("blur", () => {
    held = [];
  });
}

// An input method (a dead key, pinyin) writes into the element that has the
// keyboard, and no key press of it can be held. So a field of this file takes the
// keyboard for it, and the text that comes out waits with the keys.
let catcher: HTMLTextAreaElement | undefined;
let caughtFrom: Element | null = null;

/** Whether an element is the field that catches the text of an input method. */
export function isTypeAheadField(element: Element | null): boolean {
  return element !== null && element === catcher;
}

function catchComposition(): void {
  catcher ??= createCatcher();
  if (document.activeElement !== catcher) {
    caughtFrom = document.activeElement;
    catcher.focus({ preventScroll: true });
  }
}

function createCatcher(): HTMLTextAreaElement {
  const field = document.createElement("textarea");
  field.setAttribute("aria-hidden", "true");
  field.tabIndex = -1;
  field.style.cssText = "position: fixed; width: 1px; height: 1px; opacity: 0; border: 0;";
  document.body.appendChild(field);
  field.addEventListener("compositionstart", () => {
    changes++;
  });
  field.addEventListener("compositionend", () => {
    keepText();
    endChange();
  });
  field.addEventListener("input", (event) => {
    if (event instanceof InputEvent && !event.isComposing) {
      keepText();
      deliverHeld().catch((err) => reportError(err));
    }
  });
  const keepText = (): void => {
    if (field.value !== "") {
      held.push({ text: field.value });
      field.value = "";
    }
  };
  return field;
}

/** Gives the held keys to the place that has the keyboard now, in their order. */
async function deliverHeld(): Promise<void> {
  if (holdsKeys()) {
    return;
  }
  if (isTypeAheadField(document.activeElement) && caughtFrom instanceof HTMLElement) {
    caughtFrom.focus({ preventScroll: true });
  }
  if (settleKeyboard()) {
    await nextTick(); // A document takes it in a change of its own.
    if (holdsKeys()) {
      return;
    }
  }
  delivering = true;
  try {
    // A delivered key can begin a change of its own: the rest waits for that.
    while (changes === 0 && held.length > 0) {
      const [next] = held.splice(0, 1);
      deliver(next, document.activeElement ?? document.body);
      // What the key did reaches the window before the next key, as between two
      // presses.
      await nextTask();
    }
  } finally {
    delivering = false;
  }
  if (changes === 0 && held.length > 0) {
    await deliverHeld(); // A key came after the last look at the list.
  }
}

async function nextTask(): Promise<void> {
  await nextTick();
  await new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

/** Does to an element what the key press or the text does to it. */
function deliver(next: Held, target: Element): void {
  if ("text" in next) {
    insertText(target, next.text);
    return;
  }
  const { event } = next;
  const { altKey, code, ctrlKey, key, keyCode, location, metaKey, repeat, shiftKey } = event;
  const notTaken = target.dispatchEvent(
    new KeyboardEvent("keydown", {
      altKey,
      code,
      ctrlKey,
      key,
      keyCode,
      location,
      metaKey,
      repeat,
      shiftKey,
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
  // The browser runs no default action for an event of a script.
  if (notTaken) {
    runDefaultAction(event, target);
  }
}

/** Whether a key press writes its character: AltGr, and Option on macOS, choose one. */
function writesText(event: KeyboardEvent): boolean {
  if ([...event.key].length !== 1) {
    return false;
  }
  if (event.getModifierState("AltGraph")) {
    return true;
  }
  const altChoosesCharacter = process.platform === "darwin";
  return !event.ctrlKey && !event.metaKey && (!event.altKey || altChoosesCharacter);
}

function runDefaultAction(event: KeyboardEvent, target: Element): void {
  if (writesText(event)) {
    if (event.key === " " && target instanceof HTMLButtonElement) {
      target.click();
    } else {
      insertText(target, event.key);
    }
  } else if (event.key === "Enter" && target instanceof HTMLButtonElement) {
    target.click();
  } else if (event.key === "Enter" && target instanceof HTMLTextAreaElement) {
    insertText(target, "\n");
  } else if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    editField(event, target);
  }
}

/** The keys of a text field that write nothing. */
function editField(event: KeyboardEvent, field: HTMLInputElement | HTMLTextAreaElement): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return;
  }
  const { selectionEnd, selectionStart, value } = field;
  if (event.key === "Backspace") {
    document.execCommand("delete");
  } else if (event.key === "Delete") {
    document.execCommand("forwardDelete");
  } else if (selectionStart === null || selectionEnd === null) {
    return; // A field without a caret, such as a number
  } else if (event.key === "ArrowLeft") {
    const caret = selectionStart < selectionEnd ? selectionStart : Math.max(0, selectionStart - 1);
    field.setSelectionRange(caret, caret);
  } else if (event.key === "ArrowRight") {
    const caret = selectionStart < selectionEnd ? selectionEnd : selectionEnd + 1;
    field.setSelectionRange(caret, caret);
  } else if (event.key === "Home") {
    field.setSelectionRange(0, 0);
  } else if (event.key === "End") {
    field.setSelectionRange(value.length, value.length);
  }
}

/** Writes text at the caret of an editor or a field, as typing does. */
function insertText(target: Element, text: string): void {
  const editor = target.closest<HTMLElement>(".cm-editor");
  const view = editor === null ? null : EditorView.findFromDOM(editor);
  if (view === null || !view.contentDOM.contains(target)) {
    document.execCommand("insertText", false, text); // A field, also one of a panel
    return;
  }
  // As CodeMirror applies a typed character (applyDOMChangeInner of
  // @codemirror/view, src/domchange.ts): an input handler can take it.
  const { from, to } = view.state.selection.main;
  const insert = () =>
    view.state.update(view.state.replaceSelection(text), {
      scrollIntoView: true,
      userEvent: "input.type",
    });
  const taken = view.state
    .facet(EditorView.inputHandler)
    .some((handler) => handler(view, from, to, text, insert));
  if (!taken && !view.state.readOnly) {
    view.dispatch(insert());
  }
}
