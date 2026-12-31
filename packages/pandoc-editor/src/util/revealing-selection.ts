import { type EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type EditorView, ViewPlugin } from "@codemirror/view";

const pointerReleased = StateEffect.define();

/**
 * The end of a press of the pointer. The listeners are on the window, after
 * those of CodeMirror on the document: its last selection of a press comes
 * first. A press that ends outside the window sends no `mouseup`; the next
 * move of the pointer has no button then.
 */
const pointerRelease = ViewPlugin.fromClass(
  class {
    readonly window: Window;

    constructor(readonly view: EditorView) {
      this.window = view.dom.ownerDocument.defaultView ?? window;
      this.window.addEventListener("mouseup", this.release);
      this.window.addEventListener("mousemove", this.move);
    }

    readonly release = (): void => {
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
);

/**
 * The selection whose constructs show their source. It is the selection of
 * the editor, except while a press of the pointer makes the selection: then
 * it stays what it was, and follows on the release. A construct that turned
 * into its source under a pressed pointer would move the text that the author
 * is selecting. Obsidian does the same.
 */
export const revealingSelectionField = StateField.define<EditorSelection>({
  create: (state) => state.selection,
  update(value, transaction) {
    if (transaction.effects.some((effect) => effect.is(pointerReleased))) {
      return transaction.newSelection;
    }
    if (transaction.isUserEvent("select.pointer")) {
      return transaction.docChanged ? value.map(transaction.changes) : value;
    }
    return transaction.docChanged || transaction.selection !== undefined
      ? transaction.newSelection
      : value;
  },
  provide: () => pointerRelease,
});

export function revealingSelection(state: EditorState): EditorSelection {
  return state.field(revealingSelectionField);
}
