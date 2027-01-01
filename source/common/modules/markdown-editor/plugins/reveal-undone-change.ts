/**
 * Shows where an undo or a redo changed the document when that place was out of
 * view (#279). CodeMirror scrolls just far enough that the cursor is at the edge
 * of the view, and nothing says that the text there is another part of the
 * document. The place goes to the middle of the view and its lines get the range
 * highlight that VS Code gives a line it goes to. The highlight stays until the
 * author's next act.
 */

import { type Range, StateEffect, StateField, Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, type ViewUpdate } from "@codemirror/view";

/** The changed places of an undo that happened out of view. */
const showUndone = StateEffect.define<Array<{ from: number; to: number }>>();

const undoneLine = Decoration.line({ class: "cm-undone-line" });

const undoneLines = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(lines, tr) {
    for (const effect of tr.effects) {
      if (effect.is(showUndone)) {
        const marks: Array<Range<Decoration>> = [];
        for (const { from, to } of effect.value) {
          for (let pos = tr.state.doc.lineAt(from).from; pos <= to; ) {
            const line = tr.state.doc.lineAt(pos);
            marks.push(undoneLine.range(line.from));
            pos = line.to + 1;
          }
        }
        return Decoration.set(marks, true);
      }
    }
    return tr.annotation(Transaction.userEvent) === undefined
      ? lines.map(tr.changes)
      : Decoration.none;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The text that the author saw at the moment of the update, before it scrolls. */
function textInView(view: EditorView): { from: number; to: number } {
  const { top, bottom } = view.scrollDOM.getBoundingClientRect();
  return {
    from: view.lineBlockAtHeight(top - view.documentTop).from,
    to: view.lineBlockAtHeight(bottom - view.documentTop).to,
  };
}

function reveal(update: ViewUpdate): void {
  const undone = update.transactions.find(
    (tr) => tr.docChanged && (tr.isUserEvent("undo") || tr.isUserEvent("redo")),
  );
  if (undone === undefined) {
    return;
  }
  const { view, state } = update;
  const places: Array<{ from: number; to: number }> = [];
  update.changes.iterChangedRanges((_fromA, _toA, from, to) => places.push({ from, to }));
  const seen = textInView(view);
  const isSeen = (pos: number): boolean => pos >= seen.from && pos <= seen.to;
  if (places.some(({ from, to }) => isSeen(from) || isSeen(to))) {
    return;
  }
  view.dispatch({
    effects: [
      showUndone.of(places),
      EditorView.scrollIntoView(state.selection.main, { y: "center" }),
    ],
  });
}

export const revealUndoneChange = [
  undoneLines,
  EditorView.updateListener.of(reveal),
  EditorView.baseTheme({
    "&light .cm-undone-line": { backgroundColor: "#fdff0033" },
    "&dark .cm-undone-line": { backgroundColor: "#ffffff1a" },
  }),
];
