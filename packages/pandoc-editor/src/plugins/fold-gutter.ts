/**
 * The gutter with the fold arrows, which works like `foldGutter` of
 * `@codemirror/language` (the same classes, signs and phrases). That one asks
 * whether each visible line folds before each letter is painted; the arrows of
 * this one follow the text (see `margin-marks.ts`).
 */

import { type Extension, type StateEffect } from "@codemirror/state";
import { type BlockInfo, EditorView, GutterMarker } from "@codemirror/view";
import { foldable, foldEffect, foldedRanges, unfoldEffect } from "../language";
import { marginMarks } from "./margin-marks";

class FoldArrow extends GutterMarker {
  constructor(private readonly open: boolean) {
    super();
  }

  eq(other: FoldArrow): boolean {
    return other.open === this.open;
  }

  toDOM(view: EditorView): Node {
    const arrow = document.createElement("span");
    arrow.textContent = this.open ? "⌄" : "›";
    arrow.title = view.state.phrase(this.open ? "Fold line" : "Unfold line");
    return arrow;
  }
}

const canFold = new FoldArrow(true);
const canUnfold = new FoldArrow(false);

/** The first folded range that begins in a line. */
function foldedIn(view: EditorView, line: BlockInfo): { from: number; to: number } | null {
  let folded: { from: number; to: number } | null = null;
  foldedRanges(view.state).between(line.from, line.to, (from, to) => {
    if (folded === null || folded.from > from) {
      folded = { from, to };
    }
  });
  return folded;
}

/**
 * Text typed while the caret is in folded text opens the fold first, as in Vim.
 * The browser has no place for a caret in text that is not drawn, and puts the
 * letter somewhere else or nowhere.
 */
const typingOpensFold = EditorView.domEventHandlers({
  beforeinput(_event, view) {
    const { head } = view.state.selection.main;
    const effects: Array<StateEffect<unknown>> = [];
    foldedRanges(view.state).between(head, head, (from, to) => {
      if (from < head && head < to) {
        effects.push(unfoldEffect.of({ from, to }));
      }
    });
    if (effects.length > 0) {
      view.dispatch({ effects });
    }
    return false;
  },
});

export const foldGutter: Extension = [
  typingOpensFold,
  marginMarks(
    (view, line) => {
      if (foldedIn(view, line) !== null) {
        return canUnfold;
      }
      return foldable(view.state, line.from, line.to) === null ? null : canFold;
    },
    {
      class: "cm-foldGutter",
      initialSpacer: () => canUnfold,
      domEventHandlers: {
        click(view, line) {
          const folded = foldedIn(view, line);
          const range = folded ?? foldable(view.state, line.from, line.to);
          if (range === null) {
            return false;
          }
          view.dispatch({ effects: (folded === null ? foldEffect : unfoldEffect).of(range) });
          return true;
        },
      },
    },
  ),
  EditorView.baseTheme({ ".cm-foldGutter span": { padding: "0 1px", cursor: "pointer" } }),
];
