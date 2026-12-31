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

import { EditorSelection } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { caretPositionInCell, cellColumnAt, drawnTable, drawnTableAt } from "../widget";
import { getCoordinatesForRange, getTableCellOffsets } from "./util";

/** The distance of the caret from the left edge of the text, for `goalColumn`. */
function columnOf(view: EditorView): number {
  const { main } = view.state.selection;
  const { left } = view.contentDOM.getBoundingClientRect();
  return main.goalColumn ?? (view.coordsAtPos(main.head)?.left ?? left) - left;
}

function moveCaret(view: EditorView, pos: number, assoc?: -1 | 1, column?: number): void {
  const caret = EditorSelection.cursor(pos, assoc, undefined, column);
  view.dispatch({ selection: caret, scrollIntoView: true, userEvent: "select" });
}

/** The caret beside a drawn table: on the line above or below it. */
function moveCaretOutOfTable(
  view: EditorView,
  table: { from: number; to: number },
  forward: boolean,
  column?: number,
): void {
  const edge = forward ? table.to : table.from;
  const beside = forward
    ? Math.min(table.to + 1, view.state.doc.length)
    : Math.max(table.from - 1, 0);
  if (column === undefined) {
    moveCaret(view, beside);
    return;
  }
  const start = EditorSelection.cursor(edge, forward ? -1 : 1, undefined, column);
  const { head, assoc } = view.moveVertically(start, forward);
  const outside = forward ? head >= beside : head <= beside;
  moveCaret(view, outside ? head : beside, assoc < 0 ? -1 : 1, column);
}

/**
 * Takes the caret from a cell to the one below or above it, from the last or
 * first row to the text beside the table, and from that text into the table.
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
    const { state } = view;
    const { main } = state.selection;
    if (!main.empty) {
      return false;
    }

    const around = drawnTableAt(state, main.head);
    const ast = around === null ? undefined : drawnTable(state, around.from);
    const cell = ast === undefined ? undefined : getCoordinatesForRange(main, ast);
    if (around !== null && ast !== undefined && cell !== undefined) {
      const goal = column ?? columnOf(view);
      const row = cell.row + (forward ? 1 : -1);
      if (row < 0 || row >= ast.rows.length) {
        moveCaretOutOfTable(view, around, forward, goal);
      } else {
        moveCaret(view, caretPositionInCell(view, ast, { ...cell, row }, forward, goal), 1, goal);
      }
      return true;
    }

    // A table on the next line. The caret can still have a line of its own
    // paragraph to go to.
    const line = state.doc.lineAt(main.head);
    const beside = line.number + (forward ? 1 : -1);
    const next = beside < 1 || beside > state.doc.lines ? line : state.doc.line(beside);
    const table = around ?? drawnTableAt(state, next.from, next.to);
    const tableAst = table === null ? undefined : drawnTable(state, table.from);
    if (table === null || tableAst === undefined) {
      return false;
    }
    if (around === null) {
      const { head } = view.moveVertically(main, forward);
      if (forward ? head < table.from : head > table.to) {
        return false;
      }
    } else if (forward ? main.head !== table.from : main.head !== table.to) {
      return false;
    }
    const goal = columnOf(view);
    const row = forward ? 0 : tableAst.rows.length - 1;
    const entered = { row, col: cellColumnAt(view, tableAst, row, goal) };
    moveCaret(view, caretPositionInCell(view, tableAst, entered, forward, goal), 1, goal);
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
    moveCaretOutOfTable(view, table, forward);
  } else {
    moveCaret(view, next[forward ? 0 : 1]);
  }
  return true;
}
