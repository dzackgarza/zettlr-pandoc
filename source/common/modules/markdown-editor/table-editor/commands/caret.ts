/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Table commands (caret)
 * CVM-Role:        Utility Functions
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     These commands take the caret of the document from a cell to
 *                  the next one, out of a drawn table and into it, as the arrow
 *                  keys of ProseMirror do for an editor inside its document and
 *                  those of LibreOffice Writer for the cells of a table.
 *
 * END HEADER
 */

import { EditorSelection, type SelectionRange } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import type { Table } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { caretPositionInCell, cellColumnAt, drawnTable, drawnTableAt } from "../widget";
import { getCoordinatesForRange, getTableCellOffsets } from "./util";

/** The distance of a caret from the left edge of the text, for `goalColumn`. */
function columnOf(view: EditorView, { head, goalColumn }: SelectionRange): number {
  const { left } = view.contentDOM.getBoundingClientRect();
  return goalColumn ?? (view.coordsAtPos(head)?.left ?? left) - left;
}

function moveCaret(view: EditorView, caret: SelectionRange): void {
  view.dispatch({ selection: caret, scrollIntoView: true, userEvent: "select" });
}

/** The caret beside a drawn table: on the line above or below it. */
function caretBesideTable(
  view: EditorView,
  table: { from: number; to: number },
  forward: boolean,
  column?: number,
): SelectionRange {
  const edge = forward ? table.to : table.from;
  const beside = forward
    ? Math.min(table.to + 1, view.state.doc.length)
    : Math.max(table.from - 1, 0);
  if (column === undefined) {
    return EditorSelection.cursor(beside);
  }
  const start = EditorSelection.cursor(edge, forward ? -1 : 1, undefined, column);
  const { head, assoc } = view.moveVertically(start, forward);
  const outside = forward ? head >= beside : head <= beside;
  const side = assoc < 0 ? -1 : 1;
  return EditorSelection.cursor(outside ? head : beside, side, undefined, column);
}

/**
 * Where a caret goes from a cell to the one below or above it, from the last or
 * first row to the text beside the table, and from that text into the table.
 *
 * @param   {EditorView}      view     The view of the document
 * @param   {SelectionRange}  caret    The caret, with the column that it keeps
 * @param   {boolean}         forward  Whether the caret goes down
 *
 * @return  {SelectionRange|undefined}  The caret after it, or undefined for
 *                                      every other movement
 */
export function caretAcrossRows(
  view: EditorView,
  caret: SelectionRange,
  forward: boolean,
): SelectionRange | undefined {
  const { state } = view;
  const inCell = (
    ast: Table,
    cell: { row: number; col: number },
    column: number,
  ): SelectionRange => {
    const pos = caretPositionInCell(view, ast, cell, forward, column);
    return EditorSelection.cursor(pos, 1, undefined, column);
  };

  const around = drawnTableAt(state, caret.head);
  const ast = around === null ? undefined : drawnTable(state, around.from);
  const cell = ast === undefined ? undefined : getCoordinatesForRange(caret, ast);
  if (around !== null && ast !== undefined && cell !== undefined) {
    const goal = columnOf(view, caret);
    const row = cell.row + (forward ? 1 : -1);
    return row < 0 || row >= ast.rows.length
      ? caretBesideTable(view, around, forward, goal)
      : inCell(ast, { ...cell, row }, goal);
  }

  // A table on the next line. The caret can still have a line of its own
  // paragraph to go to.
  const line = state.doc.lineAt(caret.head);
  const beside = line.number + (forward ? 1 : -1);
  const next = beside < 1 || beside > state.doc.lines ? line : state.doc.line(beside);
  const table = around ?? drawnTableAt(state, next.from, next.to);
  const tableAst = table === null ? undefined : drawnTable(state, table.from);
  if (table === null || tableAst === undefined) {
    return undefined;
  }
  if (around === null) {
    const { head } = view.moveVertically(caret, forward);
    if (forward ? head < table.from : head > table.to) {
      return undefined;
    }
  } else if (forward ? caret.head !== table.from : caret.head !== table.to) {
    return undefined;
  }
  const goal = columnOf(view, caret);
  const row = forward ? 0 : tableAst.rows.length - 1;
  return inCell(tableAst, { row, col: cellColumnAt(view, tableAst, row, goal) }, goal);
}

/**
 * Takes the caret of the document across the rows of a table.
 *
 * @param   {boolean}  forward  Whether the caret goes down
 * @param   {number}   column   The distance of the caret from the left edge of
 *                              the text, if not that of the caret of the view
 *
 * @return  {Command}           The command. It leaves every other movement to
 *                              the next binding of the key.
 */
export function moveCaretAcrossRows(forward: boolean, column?: number): Command {
  return (view) => {
    const { main } = view.state.selection;
    if (!main.empty) {
      return false;
    }
    const caret =
      column === undefined
        ? main
        : EditorSelection.cursor(main.head, main.assoc || undefined, undefined, column);
    const moved = caretAcrossRows(view, caret, forward);
    if (moved === undefined) {
      return false;
    }
    moveCaret(view, moved);
    return true;
  };
}

/**
 * Takes the caret from the end of a cell to the start of the next one, or from
 * its start to the end of the one before it, and from the last or first cell to
 * the text beside the table.
 *
 * @param   {EditorView}  view     The view of the document
 * @param   {boolean}     forward  Whether the caret goes to the next cell
 *
 * @return  {boolean}              Whether the caret was in a cell
 */
export function moveCaretAcrossCells(view: EditorView, forward: boolean): boolean {
  const { state } = view;
  const { main } = state.selection;
  const table = drawnTableAt(state, main.head);
  const ast = table === null ? undefined : drawnTable(state, table.from);
  const cell = ast === undefined ? undefined : getCoordinatesForRange(main, ast);
  if (table === null || ast === undefined || cell === undefined) {
    return false;
  }
  const { inner } = getTableCellOffsets(ast);
  const index = cell.row * ast.alignment.length + cell.col + (forward ? 1 : -1);
  const next = inner.flat().at(index);
  if (index < 0 || next === undefined) {
    moveCaret(view, caretBesideTable(view, table, forward));
  } else {
    moveCaret(view, EditorSelection.cursor(next[forward ? 0 : 1]));
  }
  return true;
}
