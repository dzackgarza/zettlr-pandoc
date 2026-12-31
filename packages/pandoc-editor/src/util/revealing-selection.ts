import {
  type EditorSelection,
  type EditorState,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

const pointerReleased = StateEffect.define();

/** The user event of a selection that Page Up and Page Down move. */
export const PAGE_USER_EVENT = "select.page";

/**
 * The end of a press of the pointer. The listeners are on the window, after
 * those of CodeMirror on the document: its last selection of a press comes
 * first. A press that ends outside the window sends no `mouseup`; the next
 * move of the pointer has no button then.
 */
const pointerRelease = ViewPlugin.fromClass(
  class {
    readonly window: Window;
    /** Whether a press in this editor goes on. */
    pressed = false;

    constructor(readonly view: EditorView) {
      this.window = view.dom.ownerDocument.defaultView ?? window;
      this.window.addEventListener("mouseup", this.release);
      this.window.addEventListener("mousemove", this.move);
    }

    update(update: ViewUpdate): void {
      this.pressed ||= update.transactions.some((tr) => tr.isUserEvent("select.pointer"));
    }

    readonly release = (): void => {
      if (!this.pressed) {
        return;
      }
      this.pressed = false;
      if (!revealingSelection(this.view.state).eq(this.view.state.selection)) {
        this.view.dispatch({ effects: pointerReleased.of(null) });
      }
    };

    readonly move = (event: MouseEvent): void => {
      if (event.buttons === 0) {
        this.release();
      }
    };

    destroy(): void {
      this.window.removeEventListener("mouseup", this.release);
      this.window.removeEventListener("mousemove", this.move);
    }
  },
  {
    eventObservers: {
      // A click where the caret is already makes no selection.
      mousedown(event) {
        this.pressed ||= event.button === 0;
      },
    },
  },
);

/**
 * The selection whose constructs show their source. It is the selection of
 * the editor, except in two cases, in which it stays what it was.
 *
 * - While a press of the pointer makes the selection. It follows on the
 *   release. A construct that turned into its source under a pressed pointer
 *   would move the text that the author is selecting. Obsidian does the same.
 * - After Page Up and Page Down, until the next act of the author in the text.
 *   Who turns pages reads, and the caret comes along to wherever the page
 *   ends. In Vim the text stays as it is under such a caret.
 */
export const revealingSelectionField = StateField.define<EditorSelection>({
  create: (state) => state.selection,
  update(value, transaction) {
    if (transaction.effects.some((effect) => effect.is(pointerReleased))) {
      return transaction.newSelection;
    }
    if (transaction.isUserEvent("select.pointer") || transaction.isUserEvent(PAGE_USER_EVENT)) {
      return transaction.docChanged ? value.map(transaction.changes) : value;
    }
    if (transaction.selection !== undefined) {
      return transaction.newSelection;
    }
    if (!transaction.docChanged) {
      return value;
    }
    // A change that is no act of the author, such as one from another window,
    // opens nothing under a caret that turned pages.
    const ofAuthor = transaction.annotation(Transaction.userEvent) !== undefined;
    return ofAuthor || value.eq(transaction.startState.selection)
      ? transaction.newSelection
      : value.map(transaction.changes);
  },
  provide: () => pointerRelease,
});

export function revealingSelection(state: EditorState): EditorSelection {
  return state.field(revealingSelectionField);
}
