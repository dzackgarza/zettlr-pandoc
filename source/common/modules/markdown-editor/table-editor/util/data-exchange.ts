/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Data exchange functions
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file contains the data exchange functionality to
 *                  exchange transaction data between a subview of the table
 *                  editor, and the main view.
 *
 * END HEADER
 */

import {
  Annotation,
  ChangeSet,
  type ChangeSpec,
  EditorSelection,
  type SelectionRange,
  StateEffect,
  Transaction,
} from "@codemirror/state";
import { type EditorView } from "@codemirror/view";

/**
 * This syncAnnotation is used to tag all transactions originating from the main
 * EditorView when dispatching them to the subview to ensure they don't get
 * re-emitted.
 */
export const syncAnnotation = Annotation.define<boolean>();

/** The sync marker plus the user event that a synced transaction carries over. */
type SyncAnnotations = Array<Annotation<boolean> | Annotation<string>>;

/** A transaction with this annotation comes from the other one of the two views. */
function isSynced(tr: Transaction): boolean {
  return tr.annotation(syncAnnotation) !== undefined;
}

function syncAnnotations(tr: Transaction): SyncAnnotations {
  const annotations: SyncAnnotations = [syncAnnotation.of(true)];
  const userEvent = tr.annotation(Transaction.userEvent);
  if (userEvent !== undefined) {
    annotations.push(Transaction.userEvent.of(userEvent));
  }
  return annotations;
}

/**
 * The effects for the other one of the two views. The extensions of a view are
 * its own: a command that adds a panel, such as Go to line, adds it there only.
 */
function sharedEffects(tr: Transaction): ReadonlyArray<StateEffect<unknown>> {
  return tr.effects.filter(
    (effect) => !effect.is(StateEffect.appendConfig) && !effect.is(StateEffect.reconfigure),
  );
}

/**
 * The selection for the other one of the two views. The column that a vertical
 * movement keeps is a distance in one view, so it stays behind.
 */
function withoutColumn(range: SelectionRange): SelectionRange {
  return range.empty
    ? EditorSelection.cursor(range.head, range.assoc)
    : EditorSelection.range(range.anchor, range.head);
}

/**
 * The selection of a cell editor for a selection of the document. The cell
 * editor holds no range outside of its cell: a document with such a range gives
 * it the main range alone.
 *
 * @param   {EditorSelection}   selection  The selection of the main view
 * @param   {[number, number]}  cell       The range of the cell
 *
 * @return  {EditorSelection|undefined}    The selection, or undefined if the
 *                                         caret is not in the cell
 */
export function selectionInCell(
  selection: EditorSelection,
  [from, to]: [number, number],
): EditorSelection | undefined {
  const inside = (range: SelectionRange): boolean => range.from >= from && range.to <= to;
  if (!inside(selection.main)) {
    return undefined;
  }
  return selection.ranges.every(inside)
    ? EditorSelection.create(selection.ranges.map(withoutColumn), selection.mainIndex)
    : EditorSelection.create([withoutColumn(selection.main)]);
}

/**
 * Whether a change of the document that does not come from the editor of a cell
 * reaches over an edge of the cell. What follows that edge is then no longer
 * known: a position that maps through such a change can be in another cell.
 *
 * @param   {Transaction}       tr    The transaction of the main view
 * @param   {[number, number]}  cell  The range of the cell before it
 */
export function leavesCell(tr: Transaction, [from, to]: [number, number]): boolean {
  if (!tr.docChanged || isSynced(tr)) {
    return false;
  }
  let leaves = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const touches = fromA <= to && toA >= from;
    const inside = fromA >= from && toA <= to;
    leaves ||= touches && (!inside || inserted.lines > 1);
  });
  return leaves;
}

/**
 * What the author writes in a cell stays in it: a row of a table is one line, so
 * a line break becomes a space, and a line break alone is nothing. A change that
 * reaches over an edge of the cell is left out.
 *
 * @param   {Transaction}       tr         The transaction of the author
 * @param   {[number, number]}  cell       The range of the cell before it
 * @param   {boolean}           elsewhere  Whether changes that do not touch the
 *                                         cell remain
 *
 * @return  {object|undefined}             The changes and the selection, or
 *                                         undefined if the transaction can stay
 */
export function changesInCell(
  tr: Transaction,
  [from, to]: [number, number],
  elsewhere: boolean,
): { changes: ChangeSet; selection: EditorSelection } | undefined {
  const { startState } = tr;
  const changes: ChangeSpec[] = [];
  let changed = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const inside = fromA >= from && toA <= to;
    const beside = toA < from || fromA > to;
    if (!inside) {
      if (beside && elsewhere) {
        changes.push({ from: fromA, to: toA, insert: inserted });
      } else {
        changed = true;
      }
      return;
    }
    const text = inserted.toString();
    const isBreak = inserted.lines > 1 && text.trim() === "";
    const insert = isBreak ? "" : text.replace(/\n+/gu, " ");
    changed ||= insert !== text;
    changes.push({ from: fromA, to: toA, insert });
  });
  if (!changed) {
    return undefined;
  }
  const confined = ChangeSet.of(changes, startState.doc.length);
  const { ranges, mainIndex } = startState.selection;
  return {
    changes: confined,
    selection: EditorSelection.create(
      ranges.map((range) => EditorSelection.cursor(confined.mapPos(range.to, 1))),
      mainIndex,
    ),
  };
}

/**
 * Takes the transactions of a cell editor to the document. The caret of the
 * document is the caret of the cell, so that a command of the document acts
 * where the author is.
 */
export function dispatchFromSubview(
  mainView: EditorView,
): (tr: Transaction, subview: EditorView) => void {
  return (tr: Transaction, subview: EditorView) => {
    subview.update([tr]);
    if (isSynced(tr)) {
      return;
    }
    const annotations = syncAnnotations(tr);
    const effects = sharedEffects(tr);
    if ((tr.docChanged || effects.length > 0) && effects.length === tr.effects.length) {
      // The transaction keeps its other annotations, and the new ones are
      // appended to them.
      mainView.dispatch(tr, { annotations });
    } else if (tr.docChanged || effects.length > 0 || tr.selection !== undefined) {
      const { ranges, mainIndex } = tr.newSelection;
      mainView.dispatch({
        changes: tr.changes,
        effects,
        selection: tr.selection && EditorSelection.create(ranges.map(withoutColumn), mainIndex),
        annotations,
        scrollIntoView: tr.scrollIntoView,
      });
    }
  };
}

/**
 * This function takes a transaction coming from the main EditorView (i.e., the
 * document itself), and applies that transaction to a subview (i.e., an
 * EditorView that only handles editing a single table cell). It does not apply
 * transactions marked as syncAnnotation, because those originate from the
 * subview and thus cannot be applied again.
 *
 * @param  {EditorView}        subview    The subview to have the transaction applied to
 * @param  {[number, number]}  cellRange  The range of its cell before the transaction
 * @param  {Transaction}       tr         The transaction from the main view
 */
export function maybeDispatchToSubview(
  subview: EditorView,
  cellRange: [number, number],
  tr: Transaction,
): void {
  if (isSynced(tr)) {
    return;
  }
  const selection =
    tr.selection &&
    selectionInCell(tr.selection, [
      tr.changes.mapPos(cellRange[0], -1),
      tr.changes.mapPos(cellRange[1], 1),
    ]);
  const effects = sharedEffects(tr);
  if (tr.docChanged || effects.length > 0 || selection !== undefined) {
    subview.dispatch({
      changes: tr.changes,
      effects,
      selection,
      annotations: syncAnnotations(tr),
    });
  }
}
