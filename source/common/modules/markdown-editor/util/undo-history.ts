/**
 * The undo history of an editor: CodeMirror's `history()` with the undo steps
 * of VS Code (#279).
 *
 * CodeMirror joins all typing without a pause of half a second to one step, so
 * one undo removes a paragraph that was written without a stop. VS Code starts
 * a step where the kind of the edit changes: a space after a word, text after a
 * deletion, a deletion after text. A deletion of more than one character, such
 * as that of a word, is a step of its own. A pause and a move of the cursor
 * start a step as before. So does each command of Vim, as in Vim.
 */

import { history } from "@codemirror/commands";
import { type Extension, StateField, Transaction } from "@codemirror/state";
import { commandRuns } from "./document-keys";

/** The kinds of an edit that VS Code tells apart (`EditOperationType`). */
type EditKind = "other" | "delete-left" | "delete-right" | "text" | "first-space" | "more-space";

function kindOf(tr: Transaction, previous: EditKind): EditKind {
  let deleted = 0;
  let inserted = "";
  let changes = 0;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, text) => {
    changes++;
    deleted = Math.max(deleted, [...tr.startState.sliceDoc(fromA, toA)].length);
    inserted = text.toString();
  });
  if (tr.isUserEvent("delete")) {
    if (deleted > 1 || changes === 0) {
      return "other";
    }
    return tr.isUserEvent("delete.forward") ? "delete-right" : "delete-left";
  }
  if (!tr.isUserEvent("input.type") && tr.annotation(Transaction.userEvent) !== "input") {
    return "other";
  }
  if (inserted !== " ") {
    return "text";
  }
  return previous === "first-space" || previous === "more-space" ? "more-space" : "first-space";
}

/** Whether an undo step ends between two edits, as VS Code decides it. */
function endsStep(previous: EditKind, next: EditKind): boolean {
  if (previous === "other" || next === "other") {
    return true;
  }
  if (previous === "first-space") {
    // One space belongs to the word that follows it.
    return next !== "text" && next !== "more-space";
  }
  const isSpace = (kind: EditKind): boolean => kind === "first-space" || kind === "more-space";
  return previous !== next && !(isSpace(previous) && isSpace(next));
}

const lastEdit = StateField.define<EditKind>({
  create: () => "other",
  update(previous, tr) {
    return !tr.docChanged || tr.annotation(Transaction.addToHistory) === false
      ? previous
      : kindOf(tr, previous);
  },
});

/** The steps that an editor keeps: the default of Vim's `undolevels`. */
const STEPS = 1000;

export function undoHistory(): Extension {
  return [
    lastEdit,
    history({
      minDepth: STEPS,
      joinToEvent(tr, isAdjacent) {
        const previous = tr.startState.field(lastEdit);
        return (
          isAdjacent && !commandRuns(tr.startState) && !endsStep(previous, kindOf(tr, previous))
        );
      },
    }),
  ];
}
