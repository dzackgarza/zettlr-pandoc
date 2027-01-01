/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Table commands (utility functions)
 * CVM-Role:        Utility Functions
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file contains a few utility functions intended for use
 *                  with the table commands defined within this directory.
 *
 * END HEADER
 */

import type { EditorState, Line, SelectionRange, TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import type { Table } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { sourceOf } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/markdown-source";
import { parseTableNode } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/parse-table-node";
import type { SyntaxNode, Tree } from "@lezer/common";

/**
 * Describes a cell offset struct returned by `getTableCellOffsets`. It contains
 * the cell ranges (from and to) for both inner (just the content) and outer
 * (including padding) offsets.
 */
export interface TableCellOffsets {
  /**
   * The inner cell `[from, to]` offsets, indexed by row and cell.
   */
  inner: [number, number][][];
  /**
   * The outer cell `[from, to]` offsets, indexed by row and cell.
   */
  outer: [number, number][][];
}

/**
 * Describes a single context for a call to mapSelectionsWithTables. Passed to
 * the callback and can be used to access the selection range, the table as both
 * Syntax and AST node, and the table cell offsets.
 */
export interface SelectionTableContext {
  /**
   * An array of all selection ranges that are contained within this table.
   */
  ranges: SelectionRange[];
  /**
   * The table SyntaxNode in question.
   */
  tableNode: SyntaxNode;
  /**
   * The parsed AST node for the table SyntaxNode.
   */
  tableAST: Table;
  /**
   * The cell offsets within the table.
   */
  offsets: ReturnType<typeof getTableCellOffsets>;
}

/**
 * Checks whether a provided string looks like a pipe table delimiter row.
 *
 * @param   {string}   line  The line text
 *
 * @return  {boolean}        Whether it appears to be a delimiter row.
 */
export function isPipeTableDelimRow(line: string): boolean {
  return /^[\s|+:-]+$/.test(line) && line.includes("-");
}

/**
 * Checks whether a provided string looks like a grid table delimiter row. NOTE:
 * This function does not distinguish between regular delimiters and a header
 * row. Check for the presence of `=` for that.
 *
 * @param   {string}   line  The line text
 *
 * @return  {boolean}        Whether it appears to be a delimiter row.
 */
export function isGridTableDelimRow(line: string): boolean {
  return /^[+=:-]+$/.test(line);
}

/**
 * Takes a table node and the corresponding Markdown source and returns an
 * object with both the inner and outer list of cell offsets `[from, to]` for
 * every cell in the table, sorted by rows. Inner offsets refer to the offsets
 * of the cell's actual content (without padding whitespace), whereas the outer
 * offsets refer to the table cell's maximum extend up until the delimiting
 * characters. The structure of each list is `[rows][cells][from, to]`.
 *
 * @param   {Table}             tableAST  The table AST node
 *
 * @return  {TableCellOffsets}            The set of inner and outer cell offsets
 */
export function getTableCellOffsets(tableAST: Table): TableCellOffsets {
  return {
    inner: tableAST.rows.map((row) => {
      return row.cells.map((cell) => [cell.from, cell.to]);
    }),
    outer: tableAST.rows.map((row) => {
      return row.cells.map((cell) => [cell.padding.from, cell.padding.to]);
    }),
  };
}

/**
 * Takes a SelectionRange and a list of cell offsets (produced, e.g., by
 * `getTableCellOffsets`), and returns the column index that corresponds to the
 * selection's head or anchor.
 *
 * @param   {SelectionRange}   range        The range
 * @param   {number[][]}       cellOffsets  The matrix of cell offsets
 * @param   {'head'|'anchor'}  where        The selection part that matters,
 *                                          defaults to `head`
 *
 * @return  {number|undefined}              The cell index (or undefined)
 */
export function findColumnIndexByRange(
  range: SelectionRange,
  cellOffsets: [number, number][][],
  where: "head" | "anchor" = "head",
): number | undefined {
  const cellIndex = cellOffsets
    .map((row) => {
      return row.findIndex((cell) => cell[0] <= range[where] && cell[1] >= range[where]);
    })
    .filter((sel) => sel > -1);

  // Now cellIndex should contain exactly one index
  if (cellIndex.length !== 1) {
    return undefined;
  }

  return cellIndex[0];
}

/**
 * The equivalent function to `findColumnIndexByRange` for finding the table's
 * row index according to the selection range.
 *
 * @return  {number|undefined}  The row index, or undefined
 */
export function findRowIndexByRange(
  range: SelectionRange,
  cellOffsets: [number, number][][],
  where: "head" | "anchor" = "head",
): number | undefined {
  const rowIndex = cellOffsets.findIndex((row) => {
    const offsets = row.flat();
    return range[where] >= Math.min(...offsets) && range[where] <= Math.max(...offsets);
  });

  return rowIndex < 0 ? undefined : rowIndex;
}

/**
 * Takes an array of ranges and a set of cell offsets and returns a set of all
 * row indices that contain at least one of these ranges.
 *
 * @return  {number[]}  An array of (unique) row indices
 */
export function getRowIndicesByRanges(
  ranges: SelectionRange[],
  cellOffsets: [number, number][][],
  where: "head" | "anchor" = "head",
): number[] {
  return [
    ...new Set(
      ranges
        .map((range) => findRowIndexByRange(range, cellOffsets, where))
        .filter((i) => i !== undefined),
    ),
  ];
}

/**
 * Takes an array of ranges and a set of cell offsets and returns a set of all
 * column indices that contain at least one of these ranges.
 *
 * @return  {number[]}  An array of (unique) column indices
 */
export function getColIndicesByRanges(
  ranges: SelectionRange[],
  cellOffsets: [number, number][][],
  where: "head" | "anchor" = "head",
): number[] {
  return [
    ...new Set(
      ranges
        .map((range) => findColumnIndexByRange(range, cellOffsets, where))
        .filter((i) => i !== undefined),
    ),
  ];
}

/**
 * The parts of a row of dashes, such as `|:--|--:|`, that belong to the columns
 * of a table. Each part says how its column is aligned.
 *
 * @param   {EditorState}         state      The state that holds the table
 * @param   {SyntaxNode}          row        The node of the row
 * @param   {"pipe"|"grid"}       tableType  The form of the table. In a pipe table
 *                                           a `+` divides as a `|` does, which is
 *                                           how Emacs writes that row.
 *
 * @return  {[number, number][]}             The range of each part, up to the
 *                                           characters that divide them
 */
export function delimiterCells(
  state: EditorState,
  row: SyntaxNode,
  tableType: Table["tableType"],
): [number, number][] {
  const parts: [number, number][] = [];
  let from = row.from;
  for (const part of state.sliceDoc(row.from, row.to).split(tableType === "pipe" ? /[|+]/u : "+")) {
    parts.push([from, from + part.length]);
    from += part.length + 1;
  }
  // Nothing but space is before the first character that divides, or after the
  // last one, if they are at the edges of the table.
  const isColumn = ([start, end]: [number, number]): boolean =>
    state.sliceDoc(start, end).trim() !== "";
  return parts.filter(isColumn);
}

/**
 * For a given selection range and a parsed Table node, returns the column and
 * row indices for the selection range.
 *
 * @param   {SelectionRange}                 range  The SelectionRange
 * @param   {Table}                          table  The table in question
 *
 * @return  {{ col: number, row: number }?}         Either the coordinates, or undefined
 */
export function getCoordinatesForRange(
  range: SelectionRange,
  table: Table,
): { col: number; row: number } | undefined {
  const offsets = getTableCellOffsets(table);
  const col = findColumnIndexByRange(range, offsets.outer);
  const row = findRowIndexByRange(range, offsets.outer);
  return col !== undefined && row !== undefined ? { col, row } : undefined;
}

/** The cell of a table that holds a position, from delimiter to delimiter. */
export function cellAt(state: EditorState, pos: number): [number, number] | undefined {
  const table = getTableNodes(syntaxTree(state)).find(({ from, to }) => from <= pos && pos <= to);
  const ast = table && parseTableNode(table, sourceOf(state));
  return ast?.type !== "Table"
    ? undefined
    : getTableCellOffsets(ast)
        .outer.flat()
        .find(([from, to]) => from <= pos && pos <= to);
}

export function getTableNodes(tree: Tree): SyntaxNode[] {
  const nodes: SyntaxNode[] = [];
  tree.iterate({
    enter(node) {
      if (node.name === "Table") {
        nodes.push(node.node);
      }
    },
  });
  return nodes;
}

/**
 * Helper function that makes implementing the table commands simpler by
 * centrally collecting the required logic. Will call `callback` for every
 * `Table` node with all containing selection ranges. The `callback` can return
 * anything, but usually something that can be turned into a transaction.
 *
 * NOTEs:
 *
 * * `callback` can return `undefined` if a command doesn't apply to a selection
 *   and this command will already filter those out
 * * Each `callback` is guaranteed to receive valid ranges, in a valid table
 *   with all arguments valid
 * * The `offsets` to receive can be controlled by the third optional parameter.
 *
 * @param   {EditorView}     target        The target EditorView on which to
 *                                         perform the operation.
 * @param   {Callable}       callback      The callback receives 4 arguments:
 *                                         * `range`: The SelectionRange
 *                                         * `tableNode`: The SyntaxNode
 *                                         * `tableAST`: The ASTNode
 *                                         * `offsets`: The Table's cell offsets
 *
 * @return  {T[]}                          Returns an array of whatever type the
 *                                         user callback returns.
 */
export function mapSelectionsWithTables<T>(
  target: EditorView,
  callback: (ctx: SelectionTableContext) => T | undefined,
): T[] {
  const tableNodes = getTableNodes(syntaxTree(target.state));

  // First, collect all tables and their contained selections, since there may
  // be multiple selections in each table. This ensures that each table will
  // only visited once.
  const tablesWithSelections: Array<{ tableNode: SyntaxNode; ranges: SelectionRange[] }> = [];
  for (const range of target.state.selection.ranges) {
    const tableNode = tableNodes.find((node) => node.from <= range.head && node.to >= range.head);
    if (tableNode === undefined) {
      continue;
    }

    const existingTable = tablesWithSelections.find((item) => item.tableNode === tableNode);
    if (existingTable !== undefined) {
      existingTable.ranges.push(range);
    } else {
      tablesWithSelections.push({ tableNode, ranges: [range] });
    }
  }

  // Then, iterate over all collected tables
  return tablesWithSelections
    .map((item) => {
      const { tableNode, ranges } = item;
      // The AST parser may spit out a TextNode instead of a Table if there was
      // something going on with the SyntaxNode. This means that table offsets
      // aren't guaranteed for any Table node. Here we account for that fact.
      const tableAST = parseTableNode(tableNode, sourceOf(target.state));
      if (tableAST.type !== "Table") {
        return undefined;
      }

      const offsets = getTableCellOffsets(tableAST);
      return callback({ ranges, tableNode, tableAST, offsets });
    })
    .filter((sel) => sel !== undefined); // Filter out undefineds
}

/**
 * Makes an empty row for a pipe table, with the delimiters of a row that it has.
 * The cells tell what a delimiter is: a `|` in a formula or in code is not one.
 *
 * @param   {Line}                line   The line of that row
 * @param   {[number, number][]}  cells  The outer offsets of its cells
 *
 * @return  {{ text: string, carets: number[] }}  The row, and the place of the
 *                                                caret in each of its cells
 */
export function emptyPipeRow(
  line: Line,
  cells: Array<[number, number]>,
): { text: string; carets: number[] } {
  let text = "";
  let end = line.from;
  const carets = cells.map(([from, to]) => {
    text += line.text.slice(end - line.from, from - line.from) + "  ";
    end = to;
    return text.length - 1;
  });
  return { text: text + line.text.slice(end - line.from), carets };
}

/**
 * Dispatches the changes of a command that makes a table again, and keeps the
 * caret in the cell that it was in, or in the nearest one if that cell is gone.
 * The changes replace the source under the caret, so they cannot map it.
 *
 * @param   {EditorView}         target  The target EditorView
 * @param   {TransactionSpec[]}  specs   The changes
 */
export function dispatchWithCaretInCell(target: EditorView, specs: TransactionSpec[]): void {
  const { main } = target.state.selection;
  const [cell] = mapSelectionsWithTables(target, ({ tableAST, offsets }) => {
    if (main.head < tableAST.from || main.head > tableAST.to) {
      return undefined;
    }
    const coordinates = getCoordinatesForRange(main, tableAST);
    if (coordinates === undefined) {
      return undefined;
    }
    const { row, col } = coordinates;
    return { row, col, offset: main.head - offsets.inner[row][col][0], from: tableAST.from };
  });
  const transaction = target.state.update(...specs);
  if (cell === undefined) {
    target.dispatch(transaction);
    return;
  }

  const from = transaction.changes.mapPos(cell.from, -1);
  const node = getTableNodes(syntaxTree(transaction.state)).find((table) => table.from === from);
  const table = node === undefined ? undefined : parseTableNode(node, sourceOf(transaction.state));
  if (table?.type !== "Table") {
    target.dispatch(transaction);
    return;
  }
  const row = getTableCellOffsets(table).inner[Math.min(cell.row, table.rows.length - 1)];
  const [cellFrom, cellTo] = row[Math.min(cell.col, row.length - 1)];
  target.dispatch(...specs, {
    selection: { anchor: Math.min(cellFrom + Math.max(cell.offset, 0), cellTo) },
    sequential: true,
  });
}
