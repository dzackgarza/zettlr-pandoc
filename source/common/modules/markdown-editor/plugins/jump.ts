/**
 * How a command goes to another place of a document (#298). The caret goes to
 * the place and selects nothing, because the next letter replaces a selected
 * text. As VS Code does for a definition (`goToCommands.ts`: the start of the
 * target, and `symbolHighlight` for 350 ms), the target has the color of a
 * search match for a moment. In Vim too, a jump, an entry of the quickfix list
 * and a match put the cursor at their start.
 */

import { StateEffect } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import type { EditorDocument } from "./editor-document";

const markTarget = StateEffect.define<SourceRange | null>();

// The search plugin has the look of cm-selectionMatch.
const targetMark = Decoration.mark({ class: "cm-selectionMatch" });

/** The mark belongs to the view: another document in the view starts without. */
export const jumpTarget = ViewPlugin.fromClass(
  class {
    target: DecorationSet = Decoration.none;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(private readonly view: EditorView) {}

    update({ changes, transactions }: ViewUpdate): void {
      this.target = this.target.map(changes);
      for (const effect of transactions.flatMap((tr) => tr.effects)) {
        if (!effect.is(markTarget)) {
          continue;
        }
        clearTimeout(this.timer);
        const range = effect.value;
        if (range === null || range.from === range.to) {
          this.target = Decoration.none;
        } else {
          this.target = Decoration.set(targetMark.range(range.from, range.to));
          this.timer = setTimeout(() => this.view.dispatch({ effects: markTarget.of(null) }), 350);
        }
      }
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
  { decorations: ({ target }) => target },
);

/** Goes to a range: the caret at `caret`, and no text selected. */
export function jumpTo(
  document: Pick<EditorDocument, "dispatch">,
  { from, to }: SourceRange,
  caret = from,
  ...effects: Array<StateEffect<unknown>>
): void {
  document.dispatch({
    selection: { anchor: caret },
    effects: [
      markTarget.of({ from, to }),
      EditorView.scrollIntoView(caret, { y: "center" }),
      ...effects,
    ],
    userEvent: "select",
  });
}
