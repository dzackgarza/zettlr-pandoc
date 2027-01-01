/**
 * The undo history of an editor: CodeMirror's `history()` with the undo steps
 * of VS Code (#279).
 *
 * CodeMirror joins all typing without a pause of half a second to one step, so
 * one undo removes a paragraph that was written without a stop. VS Code starts
 * a step where the kind of the edit changes: a space after a word, text after a
 * deletion, a deletion after text. A deletion of more than one character, such
 * as that of a word, is a step of its own. A pause and a move of the cursor
 * start a step as before. An input mode with steps of its own decides them
 * (`undoStep`).
 *
 * A change that the author makes outside of this editor is a step too, in the
 * place where it was made: an edit of several documents, such as the rename of
 * a label (#339), a load of the file (#345), and a decision on a proposed
 * change (#346). The document authority makes it and marks it (`SharedStep`).
 * An undo of that step here tells the authority, which takes it back for the
 * other editors, and the step leaves their histories.
 */

import { history, invertedEffects } from "@codemirror/commands";
import { type Extension, Facet, StateField, Transaction } from "@codemirror/state";
import { sharedStepEffect } from "@common/util/serialize-change-set";
import { UNDO_STEPS } from "@common/util/undo-steps";

/**
 * Whether an edit belongs to the step before it or starts a new one, or
 * undefined where the input mode leaves that to the history.
 */
export const undoStep = Facet.define<(tr: Transaction) => "same" | "new" | undefined>();

/** The step of an edit in the first input mode that decides it. */
function stepInMode(tr: Transaction): "same" | "new" | undefined {
  for (const stepOf of tr.startState.facet(undoStep)) {
    const step = stepOf(tr);
    if (step !== undefined) {
      return step;
    }
  }
  return undefined;
}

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

/** What undoes a shared step names that step too. */
const sharedStepInverse = invertedEffects.of(({ effects }) =>
  effects
    .filter((effect) => effect.is(sharedStepEffect))
    .map(({ value: { id, change, kind } }) =>
      sharedStepEffect.of({ id, change: change === "undo" ? "redo" : "undo", kind }),
    ),
);

export function undoHistory(): Extension {
  return [
    lastEdit,
    history({
      minDepth: UNDO_STEPS,
      joinToEvent(tr, isAdjacent) {
        const previous = tr.startState.field(lastEdit);
        return isAdjacent && stepInMode(tr) !== "new" && !endsStep(previous, kindOf(tr, previous));
      },
      continuesEvent: (tr) => stepInMode(tr) === "same",
      sharedEdit: (effect) =>
        effect.is(sharedStepEffect)
          ? { id: effect.value.id, undoes: effect.value.change === "undo" }
          : undefined,
    }),
    sharedStepInverse,
  ];
}
