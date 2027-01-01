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
  type EditorState,
  type SelectionRange,
  StateEffect,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { type EditorView } from "@codemirror/view";
import { cellAt } from "../commands/util";
import { keepCells, setTypedEscapes, typedEscapes } from "./row-cells";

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
 * The selection of a cell editor for a selection of the document: the part that
 * is in its cell, since the cell editor holds no range outside of it.
 *
 * @param   {EditorSelection}   selection  The selection of the main view
 * @param   {[number, number]}  cell       The range of the cell
 *
 * @return  {EditorSelection|undefined}    The selection, or undefined if nothing
 *                                         of it is in the cell
 */
export function selectionInCell(
  { main, ranges }: EditorSelection,
  [from, to]: [number, number],
): EditorSelection | undefined {
  const here = ranges.filter((range) => range.from <= to && range.to >= from);
  const inCell = (pos: number): number => Math.min(Math.max(pos, from), to);
  const parts = here.map((range) =>
    range.from >= from && range.to <= to
      ? withoutColumn(range)
      : EditorSelection.range(inCell(range.anchor), inCell(range.head)),
  );
  return parts.length === 0
    ? undefined
    : EditorSelection.create(parts, Math.max(0, here.indexOf(main)));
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
function changesInCell(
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
 * The transaction that writes in a cell what the author wrote: it stays in the
 * cell, and the row keeps its cells.
 *
 * @param   {Transaction}       tr         The transaction of the author
 * @param   {[number, number]}  cell       The range of the cell before it
 * @param   {boolean}           elsewhere  Whether changes that do not touch the
 *                                         cell remain
 * @param   {EditorSelection}   selection  The selection after it
 *
 * @return  {TransactionSpec}              The transaction
 */
export function writtenInCell(
  tr: Transaction,
  cell: [number, number],
  elsewhere: boolean,
  selection: EditorSelection = tr.newSelection,
): TransactionSpec {
  const confined = changesInCell(tr, cell, elsewhere) ?? { changes: tr.changes, selection };
  const { changes } = confined;
  const kept = keepCells(tr.startState, changes, cell);
  const before = tr.startState.field(typedEscapes);
  const typed = kept.typed.length + before.length === 0 ? [] : [setTypedEscapes.of(kept.typed)];
  if (
    changes === tr.changes &&
    confined.selection === tr.newSelection &&
    kept.changes.empty &&
    typed.length === 0
  ) {
    return tr;
  }
  return {
    ...tr,
    changes: changes.compose(kept.changes),
    selection: confined.selection.map(kept.changes),
    effects: [...StateEffect.mapEffects(tr.effects, kept.changes), ...typed],
  };
}

/**
 * What the author writes in a cell is written at each other caret of the
 * document too, as in the document itself: the editor of the cell has the caret
 * of its own cell alone. The others can be in the rows of a block that Vim
 * writes in.
 *
 * @param   {EditorState}  state  The state of the document
 * @param   {Transaction}  tr     The transaction of the cell editor
 *
 * @return  {object|undefined}    The changes and the selection, after the ones
 *                                of the transaction
 */
function writtenAtOtherCarets(
  state: EditorState,
  tr: Transaction,
): { changes: ChangeSet; selection: EditorSelection } | undefined {
  const { main } = tr.startState.selection;
  const { ranges } = state.selection;
  const cell = tr.docChanged && ranges.length > 1 ? cellAt(state, main.head) : undefined;
  const others = cell ? ranges.filter(({ from, to }) => to < cell[0] || from > cell[1]) : [];
  if (others.length === 0) {
    return undefined;
  }
  const changes: ChangeSpec[] = [];
  for (const range of others) {
    const line = state.doc.lineAt(range.head);
    const [start, end] = cellAt(state, range.head) ?? [line.from, line.to];
    const there = (pos: number): number => {
      const moved = pos <= main.from ? range.from + pos - main.from : range.to + pos - main.to;
      return Math.min(Math.max(moved, start), end);
    };
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, insert) => {
      if (fromA <= main.to && toA >= main.from) {
        changes.push({ from: there(fromA), to: there(toA), insert });
      }
    });
  }
  let after = ChangeSet.of(changes, state.doc.length).map(tr.changes);
  let written = tr.changes.compose(after);
  for (const { head } of others) {
    const there = cellAt(state, head);
    if (there !== undefined) {
      const kept = keepCells(state, written, there);
      written = written.compose(kept.changes);
      after = after.compose(kept.changes);
    }
  }
  const carets = others.map(({ to }) =>
    EditorSelection.cursor(after.mapPos(tr.changes.mapPos(to, 1), 1)),
  );
  const { ranges: carried, mainIndex } = tr.newSelection;
  return {
    changes: after,
    selection: EditorSelection.create(
      [...carets, ...carried.map((range) => withoutColumn(range.map(after)))],
      carets.length + mainIndex,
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
    const elsewhere = writtenAtOtherCarets(mainView.state, tr);
    if (elsewhere !== undefined) {
      subview.dispatch({ changes: elsewhere.changes, annotations });
    }
    const others = elsewhere === undefined ? [] : [{ ...elsewhere, sequential: true }];
    if ((tr.docChanged || effects.length > 0) && effects.length === tr.effects.length) {
      // The transaction keeps its other annotations, and the new ones are
      // appended to them.
      mainView.dispatch(tr, ...others, { annotations });
    } else if (tr.docChanged || effects.length > 0 || tr.selection !== undefined) {
      const { ranges, mainIndex } = tr.newSelection;
      const spec = {
        changes: tr.changes,
        effects,
        selection: tr.selection && EditorSelection.create(ranges.map(withoutColumn), mainIndex),
        annotations,
        scrollIntoView: tr.scrollIntoView,
      };
      mainView.dispatch(spec, ...others);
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
