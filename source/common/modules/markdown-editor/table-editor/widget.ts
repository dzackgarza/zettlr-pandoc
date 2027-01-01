/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TableEditor Widgets
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This module holds the graphical representations and
 *                  associated functions for the table editor.
 *
 * END HEADER
 */

import {
  EditorSelection,
  EditorState,
  type Extension,
  findClusterBreak,
  Prec,
  type Range,
  StateField,
  type Transaction,
} from "@codemirror/state";
import type { Rect } from "@codemirror/view";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { reportError } from "@common/util/error-reporting";
import { type CitationRequest, citationsOf } from "@common/util/rendered-citations";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import type {
  Table,
  TableCell,
  TableRow,
} from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { sourceOf } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/markdown-source";
import { parseTableNode } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/parse-table-node";
import { nodeToHTML } from "@dzack/pandoc-editor/markdown-utils/markdown-to-html";
import { WIDGET_LINE_STYLE_RESET_CLASS } from "@dzack/pandoc-editor/renderers/base-renderer";
import { drawEquation, type Equation } from "@dzack/pandoc-editor/renderers/draw-equation";
import {
  changedTexCommands,
  texCommandKeys,
  texCommandsAt,
} from "@dzack/pandoc-editor/util/document-tex-commands";
import {
  incrementalNodeDecorations,
  NO_CHANGED_VALUES,
  type NodeDrawing,
  ShownValues,
} from "@dzack/pandoc-editor/util/incremental-node-decorations";
import {
  previewSuppressionChangedRanges,
  type SourceRange,
} from "@dzack/pandoc-editor/util/range-in-preview-suppression";
import { revealingSelection } from "@dzack/pandoc-editor/util/revealing-selection";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import { isOnScrollbar } from "@dzack/pandoc-editor/util/scrollbar-press";
import type { SyntaxNode } from "@lezer/common";
import { followLinkAtClick } from "../plugins/click-listeners";
import { reviewSuggestionsInRange } from "../plugins/review-chunks";
import { citationSourceChanged, citationSourceOf } from "../util/citation-source";
import { configField } from "../util/configuration";
import { commandRuns, keysAreCommands } from "../util/document-keys";
import openMarkdownLink from "../util/open-markdown-link";
import { zettlrHost } from "../zettlr-host";
import { getCoordinatesForRange, getTableCellOffsets } from "./commands/util";
import { displayTableContextMenu } from "./context-menu";
import { cellEditorPlugin, closeSubview, createSubviewForCell, hiddenSpanField } from "./subview";
import { interceptAnchorClicks } from "./util/anchor-callbacks";
import { syncAnnotation, writtenInCell } from "./util/data-exchange";
import {
  generateColumnControls,
  generateEmptyTableWidgetElement,
  generateRowControls,
  TABLE_WIDGET_WRAPPER_CLASS,
  tableTD,
  tableTH,
  tableTR,
} from "./widget-dom";

function updateTableReviewIndicator(
  wrapper: HTMLElement,
  view: EditorView,
  from: number,
  to: number,
): void {
  const count = reviewSuggestionsInRange(view.state, from, to).length;
  wrapper.classList.toggle("cm-table-review-changed", count > 0);
  wrapper.dataset.reviewSuggestionCount = String(count);

  let indicator = wrapper.querySelector<HTMLElement>(":scope > .cm-table-review-indicator");
  if (count === 0) {
    indicator?.remove();
    return;
  }
  if (indicator === null) {
    indicator = document.createElement("span");
    indicator.className = "cm-table-review-indicator";
    indicator.setAttribute("role", "note");
    wrapper.prepend(indicator);
  }
  indicator.textContent =
    count === 1 ? "1 proposed table change" : `${count} proposed table changes`;
}

/**
 * This holds the last measured height of each rendered table to provide
 * values for the `estimatedHeight` getter. It implements a simple LRU
 * cache so that the cache size does not get out of hand, otherwise we
 * would end up with an entry for essentially every position in every
 * open document.
 */
const TABLE_HEIGHT_CACHE = new (class {
  private readonly cache = new Map<string, number>();
  private readonly maxSize = 100; // Limit the number of entries. Currently an arbitrary number.

  get(key: string): number | undefined {
    const value = this.cache.get(key);
    if (value !== undefined) {
      // Refresh the key's position
      this.cache.delete(key);
      this.cache.set(key, value);
    }
    return value;
  }

  set(key: string, value: number): void {
    // Refresh the key's position
    if (this.cache.has(key)) {
      this.cache.delete(key);
      // Prune the cache entries
    } else if (this.cache.size === this.maxSize) {
      const first = this.cache.keys().next().value;
      if (first !== undefined) {
        this.cache.delete(first);
      }
    }
    this.cache.set(key, value);
  }
})();

// This widget holds a visual DOM representation of a table.
export class TableWidget extends WidgetType {
  // TODO: This number appears to be highly important to preventing sudden
  // jumping behavior in editors with large tables that have wrapped lines. What
  // we have found so far is that this number simply needs to be larger than the
  // highest wrapped cell in a table to prevent any jumping. But I'll keep the
  // TODO here for as long as we don't really know why this works.
  // For more background, see issue #5940.
  private readonly meanRowHeight = 100;

  /**
   * The field below keeps a widget while the table block is unchanged, so a
   * widget holds no position of the table. `decoratedFrom` is where the table
   * was when the field made the widget; it only names the height cache entry.
   */
  constructor(
    readonly ast: Table,
    readonly decoratedFrom: number,
  ) {
    super();
  }

  // Okay, this is wild. So, this getter (plus the `coordsAt` overwrite below)
  // fixes the scroll-jumping issue that many users (incl. me) have experienced
  // and reported. It turns out that Codemirror really relies on estimates from
  // the widgets ESPECIALLY for large block ones like tables. If you don't give
  // it an estimated height (again, does not need to be pixel perfect), it will
  // apparently assume a zero height for calculating viewpoint positions. This
  // will cause scroll jumps, because Codemirror does not know how much space
  // our widget takes up. With even a rough estimate, Codemirror will jump just
  // a little bit the first time you select inside a cell (depending, of course,
  // on how wrong this estimate is), but then it will actually measure it and no
  // more jumping occurs. "Why does the jumping continue if we just don't
  // provide an estimate here?" you may ask now. Well, as far as I'm concerned,
  // I believe if the actual cursor position jumps out of the viewport,
  // Codemirror will re-calculate everything once you're back at the correct
  // position, because you changed the viewport, and only if not you but
  // Codemirror changed the viewport will it believe (itself). Anyways, now it
  // works -- much better than before.
  get estimatedHeight(): number {
    // A table that was never measured, or measured without layout, has no
    // height to reuse.
    const height = TABLE_HEIGHT_CACHE.get(this.cacheKey);
    if (height !== undefined && height > 0) {
      return height;
    }

    // We base our height estimate off the mean row height.
    return this.ast.rows.length * this.meanRowHeight;
  }

  // By setting the cache key to the node's `from` position,
  // we stabilize the cache while edits happen within the table.
  private get cacheKey(): string {
    return `${this.decoratedFrom}`;
  }

  /** Reads the height of the table in the editor's next measure phase. */
  private measureHeight(table: HTMLTableElement, view: EditorView): void {
    const key = this.cacheKey;
    view.requestMeasure({
      read() {
        TABLE_HEIGHT_CACHE.set(key, table.getBoundingClientRect().height);
      },
      key,
    });
  }

  toDOM(view: EditorView): HTMLElement {
    try {
      const { wrapper, table } = generateEmptyTableWidgetElement();
      // This block widget cannot route through base-renderer, so it opts into
      // the shared line-style reset itself (see WIDGET_LINE_STYLE_RESET_CLASS).
      wrapper.classList.add(WIDGET_LINE_STYLE_RESET_CLASS);
      const node = tableNodeOf(view.state, this);
      const tableAST = parseTableNode(node, sourceOf(view.state));
      if (tableAST.type !== "Table") {
        throw new Error("Cannot render table: Likely malformed");
      }

      updateTable(table, tableAST, view);
      updateTableReviewIndicator(wrapper, view, node.from, node.to);

      this.measureHeight(table, view);

      interceptAnchorClicks(wrapper, (href) => openMarkdownLink(href, view));

      return wrapper;
    } catch (err: unknown) {
      reportError(err);
      const error = document.createElement("div");
      error.classList.add("error");
      error.textContent = `Could not render table: ${err instanceof Error ? err.message : "Unknown error"}`;
      return error;
    }
  }

  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    // `dom` is the widget wrapper.
    const table: HTMLTableElement | null = dom.querySelector("table");

    // This check allows us to, e.g., create error divs
    if (table === null) {
      return false;
    }

    const node = tableNodeOf(view.state, this);
    const tableAST = parseTableNode(node, sourceOf(view.state));
    if (tableAST.type === "Table") {
      updateTable(table, tableAST, view);
      updateTableReviewIndicator(dom, view, node.from, node.to);
      // Instruct the editor to remeasure its height; see
      // https://discuss.codemirror.net/t/5604
      this.measureHeight(table, view);
      return true;
    }

    return false;
  }

  destroy(dom: HTMLElement): void {
    closeSubviewsIn(dom);
  }

  // This is the second secret to preventing scroll jumping-issues: Give
  // Codemirror approximate pixel positions of a position its requesting within
  // the table widget.
  coordsAt(dom: HTMLElement, pos: number, side: number): Rect | null {
    // The editor of a cell knows the place of each character in it.
    // `findFromDOM` takes the first editor inside an element, so it gets the
    // element of the document's editor: the table can hold that of a cell.
    const editor = dom.closest<HTMLElement>(".cm-editor");
    const view = editor === null ? null : EditorView.findFromDOM(editor);
    const inEditor = view
      ?.plugin(cellEditorPlugin)
      ?.coordsAt(view.posAtDOM(dom) + pos, side < 0 ? -1 : 1);
    if (inEditor != null) {
      return inEditor;
    }

    // We use this helper function to help Codemirror determine the exact, pixel
    // perfect position of a given position inside our table so that it can
    // correctly calculate viewpoint positions where necessary.
    const cells = [...dom.querySelectorAll<HTMLDivElement>("td, th")].map((cell) => {
      return {
        td: cell,
        from: parseInt(cell.dataset.cellFrom!, 10),
        to: parseInt(cell.dataset.cellTo!, 10),
      };
    });

    const realPos = pos; // NOTE that `pos` is an offset, and so are the cell positions.

    // NOTE: This code ignores the "side" parameter. Also, it ignores the offset
    // into the table cell itself.
    for (const cell of cells) {
      const { from, to, td } = cell;
      if ((from <= realPos && to >= realPos) || realPos < from) {
        // Found it: The pos is somewhere within this cell, or it was after the
        // previous cell (but before this one), or in the leading formatting
        // characters of the table. In any case, report back the correct pixel
        // position of this cell
        const content = td.querySelector(".content");
        if (content !== null) {
          // Found via https://github.com/codemirror/view/blob/45268f0eb62d1c6a0d70952ebdeb2e5ac898109d/src/dom.ts#L89
          // This seems to improve the situation marginally.
          const { left, top, bottom } = content.getBoundingClientRect();
          return { left, right: left, top, bottom };
        } else {
          console.warn(
            "[TableEditor] Cannot provide accurate client rect: no `.content`-element found in table cell.",
          );
          return td.getBoundingClientRect();
        }
      }
    }

    // Not found in the table -> fall back to the rect of the entire table
    return dom.getBoundingClientRect();
  }

  /**
   * The cells and the handles of the table handle what happens on them. The
   * wrapper itself is the room around them, where the handles stand. A point in
   * it shows no text of the table, so the editor answers it as it answers a
   * point to the right of the table: with the place before or after the block.
   */
  ignoreEvent(event: Event): boolean {
    const isInRoomAroundTable =
      event instanceof MouseEvent &&
      event.target instanceof Element &&
      event.target.classList.contains(TABLE_WIDGET_WRAPPER_CLASS) &&
      !isOnScrollbar(event);
    return !isInRoomAroundTable;
  }
}

/**
 * The table of a Table node, if the editor can draw it. It cannot draw grid
 * tables, since they can have (a) colspans and rowspans, and (b) multiple
 * lines, which is just too difficult to represent using our approach here.
 * (Also, grids are much easier to parse visually than pipes and less common,
 * reducing the need for us to support them.) A table with a row that has a cell
 * too many stays source as well: the cells of a Table are the ones that Pandoc
 * keeps, and drawing those alone would hide what the author wrote after them.
 *
 * @param   {EditorState}  state  The EditorState
 * @param   {SyntaxNode}   node   The Table node
 *
 * @return  {Table|undefined}     The table
 */
function drawableTable(state: EditorState, node: SyntaxNode): Table | undefined {
  const ast = parseTableNode(node, sourceOf(state));
  if (ast.type !== "Table" || ast.tableType !== "pipe") {
    return undefined;
  }
  const holdsWholeRow = ({ cells, to }: TableRow): boolean =>
    /^\|?\s*$/u.test(state.sliceDoc(cells[cells.length - 1].padding.to, to));
  return ast.rows.every(holdsWholeRow) ? ast : undefined;
}

/** The Table node that touches a position. */
function tableNodeAt(state: EditorState, pos: number): SyntaxNode | null {
  for (const side of [-1, 1] as const) {
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side);
    while (node !== null && node.name !== "Table") {
      node = node.parent;
    }
    if (node !== null) {
      return node;
    }
  }
  return null;
}

interface TypedTable {
  /** The caret is where the author types source, not in a drawn table. */
  typing: boolean;
  /** The start of the table that shows its source, because the author types it. */
  from: number | null;
}

function typedTableAfter(value: TypedTable, transaction: Transaction): TypedTable {
  const { startState, state, changes, docChanged } = transaction;
  const before = revealingSelection(startState).main;
  const caret = revealingSelection(state).main;
  const moved = !docChanged && !before.eq(caret);
  if (!docChanged && !moved && syntaxTree(startState) === syntaxTree(state)) {
    return value;
  }

  const wasTyping = docChanged ? drawnTableAt(startState, before.head) === null : value.typing;
  const typedFrom = value.from === null ? null : changes.mapPos(value.from, -1);
  if (typedFrom !== null) {
    // The line below the table is where its next row goes.
    const typed = tableNodeAt(state, typedFrom);
    const touches = (table: SyntaxNode): boolean =>
      caret.head >= table.from &&
      (caret.head <= table.to || state.doc.lineAt(caret.head).from === table.to + 1);
    if (typed?.from === typedFrom && touches(typed)) {
      return { typing: true, from: typedFrom };
    }
  }

  const typing = wasTyping && !moved;
  const table = tableNodeAt(state, caret.head);
  if (table === null) {
    return { typing, from: null };
  }
  if (!docChanged) {
    return { typing, from: typing ? table.from : null };
  }

  // A change inside a drawn table, such as an undone one, and a table that came
  // as a whole, such as a pasted one, are not typed as source.
  let drawn = !typing;
  const old = drawnTableAt(startState, changes.invertedDesc.mapPos(table.from, 1));
  if (old !== null) {
    drawn ||= changes.mapPos(old.from, -1) === table.from && changes.mapPos(old.to, 1) === table.to;
  }
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    drawn ||= fromB <= table.from && toB >= table.to;
  });
  // A drawn table shows no caret that a change left between its cells. That of
  // a command goes into a cell (see `caretOfCommand`).
  if (
    drawn &&
    !commandRuns(startState) &&
    caret.empty &&
    caret.head > table.from &&
    caret.head < table.to
  ) {
    const ast = drawableTable(state, table);
    drawn = ast === undefined || getCoordinatesForRange(caret, ast) !== undefined;
  }
  return { typing, from: drawn ? null : table.from };
}

/**
 * The table that the author types. It shows its source until the caret leaves
 * it, as each construct of the preview does while the caret is in its source: a
 * table that is drawn under the caret takes the caret out of the typed line.
 * In a drawn table the caret is in a cell, and it stays drawn.
 */
const typedTable = StateField.define<TypedTable>({
  create: () => ({ typing: false, from: null }),
  update: typedTableAfter,
});

/** The table whose source shows, or no longer does, after a transaction. */
function changedTypedTable(transaction: Transaction): SourceRange[] {
  const { startState, state, changes } = transaction;
  const old = startState.field(typedTable).from;
  const before = old === null ? null : changes.mapPos(old, -1);
  const after = state.field(typedTable).from;
  if (before === after) {
    return [];
  }
  return [before, after]
    .filter((from) => from !== null)
    .map((from) => tableNodeAt(state, from))
    .filter((table) => table !== null)
    .map(({ from, to }) => ({ from, to }));
}

/**
 * Returns the TableWidgets of the Table nodes that touch a range.
 *
 * @param   {EditorState}  state  The EditorState
 * @param   {number}       from   The start of the range
 * @param   {number}       to     The end of the range
 *
 * @return  {NodeDrawing}  The decorations
 */
function tableDecorationsBetween(state: EditorState, from: number, to: number): NodeDrawing {
  const newDecos: Array<Range<Decoration>> = [];
  const shownValues: Array<Range<ShownValues>> = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.name !== "Table") {
        return;
      }
      if (node.from === state.field(typedTable).from) {
        return false;
      }
      const ast = drawableTable(state, node.node);
      if (ast !== undefined) {
        newDecos.push(
          Decoration.replace({
            widget: new TableWidget(ast, node.from),
            // inclusive: false,
            block: true,
          }).range(node.from, node.to),
        );
        shownValues.push(
          new ShownValues([
            CELL_SETTINGS,
            ...texCommandKeys(state.sliceDoc(node.from, node.to)),
          ]).range(node.from, node.to),
        );
      }
      return false;
    },
  });
  return { decorations: newDecos, shownValues };
}

/** The settings that a cell reads to render a wikilink and a citation. */
const CELL_SETTINGS = "cell-settings";

function cellSettingsChanged(before: EditorState, after: EditorState): boolean {
  const previous = before.field(configField);
  const config = after.field(configField);
  return previous.zknLinkFormat !== config.zknLinkFormat || citationSourceChanged(before, after);
}

/**
 * Holds a TableWidget for each Table node of the state. A transaction makes
 * again only the widgets of the tables that it can change.
 */
export const tableDecorations = incrementalNodeDecorations({
  decorate: tableDecorationsBetween,
  changedValues: (before, after) => {
    const changed = new Set(changedTexCommands(before, after));
    return cellSettingsChanged(before, after) ? changed.add(CELL_SETTINGS) : changed;
  },
  // The selection (the cell that holds it is an editor) and the review
  // suggestions (a table shows how many touch it) decide more of a table
  // than its own source; the review field names the extents of the
  // suggestions that a transaction changed.
  // A caret that moves in the editor of its cell changes nothing of the table.
  changedReach: (transaction) =>
    transaction.annotation(syncAnnotation) === true && !transaction.docChanged
      ? []
      : [...previewSuppressionChangedRanges(transaction), ...changedTypedTable(transaction)],
});

/**
 * The drawn table that touches a range, or null.
 *
 * @param   {EditorState}  state  The EditorState
 * @param   {number}       from   The start of the range
 * @param   {number}       to     The end of the range
 */
export function drawnTableAt(
  state: EditorState,
  from: number,
  to: number = from,
): SourceRange | null {
  let table: SourceRange | null = null;
  state.field(tableDecorations, false)?.decorations.between(from, to, (tableFrom, tableTo) => {
    table = { from: tableFrom, to: tableTo };
    return false;
  });
  return table;
}

/** The table that a drawn table at a position shows. */
export function drawnTable(state: EditorState, from: number): Table | undefined {
  const node = tableNodeAt(state, from);
  return node === null ? undefined : drawableTable(state, node);
}

/**
 * Where the caret goes in a drawn table: a position that is in no cell, such as
 * the start of a row or the row of dashes, stands for the cell that follows it.
 * A table at an edge of the document leaves that edge to the caret, which is
 * where text before or after the table is written.
 */
function caretInCell(state: EditorState, pos: number): number {
  const table = drawnTableAt(state, pos);
  if (
    table === null ||
    (pos === table.from && pos === 0) ||
    (pos === table.to && pos === state.doc.length)
  ) {
    return pos;
  }
  const ast = drawnTable(state, table.from);
  if (ast === undefined) {
    return pos;
  }
  const { inner, outer } = getTableCellOffsets(ast);
  const ended = outer.findLast((row) => row[row.length - 1][1] < pos);
  if (ended !== undefined && state.doc.lineAt(pos).from <= ended[0][0]) {
    return inner[outer.indexOf(ended)].at(-1)![1]; // After the last cell of a row
  }
  const cell = outer.flat().findIndex(([, to]) => to >= pos);
  if (cell === -1) {
    return inner.flat().at(-1)![1];
  }
  return outer.flat()[cell][0] <= pos ? pos : inner.flat()[cell][0];
}

/** The row of a drawn table whose line holds a position. */
function drawnRowAt(state: EditorState, pos: number): TableRow | undefined {
  const drawn = drawnTableAt(state, pos);
  const table = drawn === null ? undefined : drawnTable(state, drawn.from);
  const line = state.doc.lineAt(pos);
  return table?.rows.find(({ from }) => line.from <= from && from <= line.to);
}

/** The last character of a cell, or the space in the middle of an empty cell. */
function lastCharacterOf(state: EditorState, { from, to }: TableCell): number {
  const line = state.doc.lineAt(from);
  return Math.max(from, line.from + findClusterBreak(line.text, to - line.from, false));
}

/**
 * Where the caret of a command, such as those of Vim, rests in a drawn table. A
 * table hides the delimiters of its cells, so the caret goes past them to the
 * next character that the author sees, and it stays in its row.
 *
 * @param   {EditorState}  state    The state of the document
 * @param   {number}       pos      Where the command puts the caret
 * @param   {number}       before   Where the caret was
 * @param   {boolean}      writing  Whether the next keys are text, which can
 *                                  also go after the last character of a cell
 * @param   {number[]}     shown    The text that the editor of a cell shows,
 *                                  with the spaces that the author left there
 */
export function caretOfCommand(
  state: EditorState,
  pos: number,
  before: number,
  writing: boolean,
  shown?: readonly [number, number],
): number {
  const row = drawnRowAt(state, pos);
  if (row === undefined) {
    return caretInCell(state, pos);
  }
  const holds = ({ from, to, padding }: TableCell): boolean =>
    padding.from <= pos && (pos < padding.to || ((writing || from === to) && pos === padding.to));
  const inside = row.cells.find(holds);
  if (inside !== undefined) {
    if (writing || (shown !== undefined && shown[0] <= pos && pos < shown[1])) {
      return pos;
    }
    return Math.min(Math.max(pos, inside.from), lastCharacterOf(state, inside));
  }
  const back = before > pos && before <= state.doc.lineAt(pos).to;
  const cell = back
    ? (row.cells.findLast(({ padding }) => padding.to <= pos) ?? row.cells[0])
    : (row.cells.find(({ padding }) => padding.from > pos) ?? row.cells.at(-1)!);
  if (cell.from > pos) {
    return cell.from;
  }
  return writing ? cell.to : lastCharacterOf(state, cell);
}

/**
 * The character beside a caret in the row of a drawn table, past the delimiters
 * of the cells.
 *
 * @return  {number|undefined}  The position, or undefined outside of a row. At
 *                              the end of the row it is that of the caret.
 */
export function besideInRow(state: EditorState, pos: number, forward: boolean): number | undefined {
  const cells = drawnRowAt(state, pos)?.cells;
  const index = cells?.findIndex(({ padding }) => padding.from <= pos && pos <= padding.to) ?? -1;
  if (cells === undefined || index === -1) {
    return undefined;
  }
  const { from } = cells[index];
  const last = lastCharacterOf(state, cells[index]);
  const line = state.doc.lineAt(pos);
  if (forward ? pos < last : pos > from) {
    return line.from + findClusterBreak(line.text, pos - line.from, forward);
  }
  const next = cells.at(index + (forward ? 1 : -1));
  if (next === undefined || (!forward && index === 0)) {
    return pos;
  }
  return forward ? next.from : lastCharacterOf(state, next);
}

/** Keeps a caret that moves into a drawn table in one of its cells. */
const caretInCellFilter = EditorState.transactionFilter.of((transaction) => {
  const { selection, docChanged, startState } = transaction;
  // The caret of a command rests in a cell once the command is done.
  if (selection === undefined || docChanged || commandRuns(startState)) {
    return transaction;
  }
  const ranges = selection.ranges.map((range) => {
    const pos = range.empty ? caretInCell(startState, range.head) : range.head;
    return pos === range.head ? range : EditorSelection.cursor(pos);
  });
  return ranges.every((range, index) => range === selection.ranges[index])
    ? transaction
    : [transaction, { selection: EditorSelection.create(ranges, selection.mainIndex) }];
});

/**
 * The caret after a table that ends the document, or before one that starts it.
 * No line of text is there, as at the gap cursor of ProseMirror.
 */
function gapBesideTable(state: EditorState): "before" | "after" | undefined {
  const { main, ranges } = state.selection;
  const table = drawnTableAt(state, main.head);
  if (table === null || ranges.length > 1 || !main.empty) {
    return undefined;
  }
  if (main.head === table.to && table.to === state.doc.length) {
    return "after";
  }
  return main.head === table.from && table.from === 0 ? "before" : undefined;
}

/**
 * What the author writes in a drawn table while its cell has no editor, because
 * the table is out of view, stays in the cell of the caret as well. A command on
 * the text, such as one of Vim that deletes a row, is not written in a cell.
 */
const writtenInCellFilter = EditorState.transactionFilter.of((transaction) => {
  const { startState } = transaction;
  const isWritten = transaction.isUserEvent("input") || transaction.isUserEvent("delete");
  if (
    !transaction.docChanged ||
    !isWritten ||
    commandRuns(startState) ||
    transaction.annotation(syncAnnotation) !== undefined
  ) {
    return transaction;
  }
  const { main } = startState.selection;
  const drawn = drawnTableAt(startState, main.from, main.to);
  const table = drawn === null ? undefined : drawnTable(startState, drawn.from);
  const cell =
    table &&
    getTableCellOffsets(table)
      .outer.flat()
      .find(([from, to]) => main.from >= from && main.to <= to);
  return cell === undefined ? transaction : writtenInCell(transaction, cell, true);
});

/** What the author writes in the gap beside a table becomes a paragraph there. */
const paragraphBesideTable = EditorState.transactionFilter.of((transaction) => {
  const { startState, changes, state } = transaction;
  if (!transaction.docChanged || !transaction.isUserEvent("input")) {
    return transaction;
  }
  const gap = gapBesideTable(startState);
  if (gap === undefined) {
    return transaction;
  }
  const { head } = startState.selection.main;
  const from = changes.mapPos(head, -1);
  const to = changes.mapPos(head, 1);
  const inserted = state.sliceDoc(from, to);
  if (inserted.trim() === "") {
    return transaction;
  }
  const breaks = gap === "after" ? /^\n*/u.exec(inserted) : /\n*$/u.exec(inserted);
  const missing = "\n".repeat(Math.max(0, 2 - (breaks?.[0].length ?? 0)));
  return [
    transaction,
    { changes: { from: gap === "after" ? from : to, insert: missing }, sequential: true },
  ];
});

/** The browser has no place for that caret, and types into the line next to it. */
const typeBesideTable = Prec.highest(
  EditorView.inputHandler.of((view, _from, _to, text) => {
    if (gapBesideTable(view.state) === undefined) {
      return false;
    }
    view.dispatch(view.state.replaceSelection(text), {
      userEvent: "input.type",
      scrollIntoView: true,
    });
    return true;
  }),
);

/** Draws the tables of a document. */
export const drawnTables: Extension = [
  typedTable,
  tableDecorations,
  caretInCellFilter,
  writtenInCellFilter,
  paragraphBesideTable,
  typeBesideTable,
];

/**
 * Returns the Table node that a widget replaces in a state.
 *
 * @param   {EditorState}  state   The state that holds the widget
 * @param   {TableWidget}  widget  The widget
 *
 * @return  {SyntaxNode}           The Table node
 */
function tableNodeOf(state: EditorState, widget: TableWidget): SyntaxNode {
  const decorations = state.field(tableDecorations).decorations;
  let tableFrom: number | undefined;
  const isWidget = (from: number, _to: number, value: Decoration): false | undefined => {
    if (value.spec.widget !== widget) {
      return undefined;
    }
    tableFrom = from;
    return false;
  };
  // The widget is where the field made it, unless a later transaction of the
  // same update moved the table.
  decorations.between(widget.decoratedFrom, widget.decoratedFrom, isWidget);
  if (tableFrom === undefined) {
    decorations.between(0, state.doc.length, isWidget);
  }
  if (tableFrom === undefined) {
    throw new Error("Cannot render table: the editor state does not hold this table widget");
  }

  let node: SyntaxNode | null = syntaxTree(state).resolveInner(tableFrom, 1);
  while (node !== null && (node.name !== "Table" || node.from !== tableFrom)) {
    node = node.parent;
  }
  if (node === null) {
    throw new Error(`Cannot render table: no table starts at position ${tableFrom}`);
  }
  return node;
}

/**
 * Renders the content of a cell into its content wrapper. A citation shows
 * its source until the citation provider answers, and an equation until it is
 * typeset.
 *
 * @param  {HTMLDivElement}  contentWrapper  The content wrapper of the cell
 * @param  {TableCell}       cell            The table cell
 * @param  {EditorView}      view            The EditorView
 */
function renderCellContent(
  contentWrapper: HTMLDivElement,
  cell: TableCell,
  view: EditorView,
): void {
  const { zknLinkFormat } = view.state.field(configField);
  const source = citationSourceOf(view.state);
  const texCommands = texCommandsAt(view.state, cell.from);
  const rendering = JSON.stringify([
    cell.textContent,
    zknLinkFormat,
    source.library,
    source.labels && [...source.labels].filter(([key]) => cell.textContent.includes(key)),
    texCommands.usedBy(cell.textContent),
  ]);
  if (contentWrapper.dataset.rendering === rendering) {
    return;
  }
  contentWrapper.dataset.rendering = rendering;

  const citations: CitationRequest[] = [];
  const equations: Equation[] = [];
  const html = nodeToHTML(
    cell.children,
    {
      onCitation: (items, composite) => {
        citations.push({ items, composite });
        return undefined;
      },
      mathToHTML: (source, mode, definitions) => {
        equations.push({ source, mode, definitions });
        return '<span class="table-math"></span>';
      },
      texCommands,
      zknLinkFormat,
    },
    0,
  ).trim();
  if (html.length > 0) {
    setSanitizedHTML(contentWrapper, html, "document");
  } else {
    contentWrapper.textContent = " ";
  }
  interceptAnchorClicks(contentWrapper, (href) => openMarkdownLink(href, view));

  contentWrapper.querySelectorAll<HTMLElement>("span.table-math").forEach((span, index) => {
    drawEquation(view, span, zettlrHost.math, equations[index]);
  });

  const render = citationsOf(source);
  contentWrapper.querySelectorAll<HTMLElement>("span.citation").forEach((span, index) => {
    const { items, composite } = citations[index];
    render(items, composite).then(
      (rendered) => {
        if (rendered !== undefined && contentWrapper.dataset.rendering === rendering) {
          setSanitizedHTML(span, rendered, "document");
        }
      },
      (err: unknown) => {
        reportError("Citation preview IPC failed", err);
      },
    );
  });
}

/**
 * This function takes a DOM-node and a string representing the same Markdown
 * table and ensures that the DOM-node representation conforms to the string.
 *
 * @param  {HTMLTableElement}  table     The DOM-element containing the table
 * @param  {Table}             tableAST  The table AST node
 * @param  {EditorView}        view      The EditorView
 */
function updateTable(table: HTMLTableElement, tableAST: Table, view: EditorView): void {
  // Before we get started in updating the table, we need to find and remove all
  // handle elements we have in the table. They will be re-inserted in the
  // updateRow function calls below.
  table
    .querySelectorAll("div.grab-handle")
    .forEach((handle) => handle.parentElement!.removeChild(handle));
  table.querySelectorAll("div.plus").forEach((plus) => plus.parentElement!.removeChild(plus));

  const trs = [...table.querySelectorAll("tr")];
  // Remove now-superfluous TRs. The for-loop below accounts for too few.
  while (trs.length > tableAST.rows.length) {
    const tr = trs.pop()!;
    closeSubviewsIn(tr);
    tr.remove();
  }

  const coords = getCoordinatesForRange(view.state.selection.main, tableAST);
  const edited = editedCells(view.state, tableAST);

  for (let i = 0; i < tableAST.rows.length; i++) {
    const row = tableAST.rows[i];
    if (i === trs.length) {
      // We have to create a new TR
      const tr = tableTR();
      table.appendChild(tr);
      trs.push(tr);
    }
    // Transfer the contents
    updateRow(trs[i], row, i, tableAST.alignment, view, tableAST.from, edited, coords);
  }
}

interface CellPlace {
  col: number;
  row: number;
}

/**
 * The cells of a table that are editors: the one of the caret, and while the
 * keys are commands each one in which a selection begins or ends, since only
 * an editor shows a part of its text as selected.
 */
function editedCells(state: EditorState, table: Table): CellPlace[] {
  const { main, ranges } = state.selection;
  const ends = ranges
    .filter((range) => !range.empty && keysAreCommands(state))
    .flatMap(({ anchor, head }) => [EditorSelection.cursor(anchor), EditorSelection.cursor(head)]);
  return [main, ...ends]
    .map((range) => getCoordinatesForRange(range, table))
    .filter((place) => place !== undefined);
}

/**
 * This function takes a single table row to update it. This is basically the
 * second level of recursion for those tree structures, but since it is
 * noticeably different from the first level function above, and also the last
 * layer of recursion here, we use a second function for that.
 *
 * @param  {HTMLTableRowElement}  tr      The table row element
 * @param  {TableRow}             astRow  The AST table row element
 * @param  {number}               idx     The row's index in the table
 * @param  {EditorView}           view    The EditorView
 * @param  {number}               tableFrom  The start of the table
 * @param  {CellPlace[]}          edited  The cells that are editors
 */
function updateRow(
  tr: HTMLTableRowElement,
  astRow: TableRow,
  idx: number,
  align: Array<"left" | "center" | "right" | null>,
  view: EditorView,
  tableFrom: number,
  edited: CellPlace[],
  selectionCoords?: CellPlace,
): void {
  const tds = [...tr.querySelectorAll(astRow.isHeaderOrFooter ? "th" : "td")];
  // Remove now-superfluous TDs. The for-loop below accounts for too few.
  while (tds.length > astRow.cells.length) {
    const td = tds.pop()!;
    closeSubviewsIn(td);
    td.remove();
  }

  const { row, col } = selectionCoords !== undefined ? selectionCoords : { row: -1, col: -1 };

  for (let i = 0; i < astRow.cells.length; i++) {
    const cell = astRow.cells[i];
    const isEdited = edited.some((place) => place.row === idx && place.col === i);
    if (i === tds.length) {
      // We have to create a new TD
      const td = astRow.isHeaderOrFooter ? tableTH() : tableTD();

      const contentWrapper = document.createElement("div");
      contentWrapper.classList.add("content");
      td.appendChild(contentWrapper);

      renderCellContent(contentWrapper, cell, view);

      // NOTE: This handle gets attached once and then remains on the TD for
      // the existence of the table. Since the `view` will always be the same,
      // we only have to save the cellFrom and cellTo to the TDs dataset each
      // time around (see below).
      td.addEventListener("mousedown", (event) => {
        if (EditorView.findFromDOM(contentWrapper) !== null) {
          // There is already a subview inside this cell to handle selections.
          return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (!followLinkAtClick(event, view, clickedPosition(td, view, event))) {
          setSelectionToCell(td, view, event);
        }
      });

      td.addEventListener("contextmenu", (event) => {
        const ctxEvent = event instanceof PointerEvent && event.button === 2;
        if (!ctxEvent) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();

        const subview = EditorView.findFromDOM(td);

        if (subview === null) {
          setSelectionToCell(td, view, event);
        }

        displayTableContextMenu(event, view, subview ?? view);
      });

      tr.appendChild(td);
      tds.push(td);
    }

    // At this point, there is guaranteed to be an element at i. We need to do
    // // two update operations here. First, insert handles to first row/col
    // cells, and second verify if we have to simply transfer the contents, or
    // add/remove a subview in this cell based on selection.
    if (idx === 0 && col === i) {
      // Selection is in this column
      for (const elem of generateColumnControls(view)) {
        tds[i].appendChild(elem);
      }
    }

    if (i === 0 && row === idx) {
      // Selection is in this row
      for (const elem of generateRowControls(view)) {
        tds[i].appendChild(elem);
      }
    }

    // Like the cell selection of prosemirror-tables.
    tds[i].classList.toggle(
      "selectedCell",
      !isEdited &&
        view.state.selection.ranges.some(
          (range) => !range.empty && range.from <= cell.from && cell.to <= range.to,
        ),
    );

    // Save the corresponding offsets from the table start appropriately. NOTE
    // that we include whitespace here (minus one space padding if applicable).
    // An edit before the table moves the table and leaves these offsets valid.
    tds[i].dataset.cellFrom = String(cell.from - tableFrom);
    tds[i].dataset.cellTo = String(cell.to - tableFrom);
    const alignment = align[i];
    if (alignment === undefined) {
      throw new Error(`Table column ${i} has no alignment entry`);
    }
    // A column without an alignment marker uses the alignment of the table.
    if (alignment === null) {
      tds[i].style.removeProperty("text-align");
    } else {
      tds[i].style.textAlign = alignment;
    }

    const contentWrapper: HTMLDivElement = tds[i].querySelector("div.content")!;
    const subview = EditorView.findFromDOM(contentWrapper);
    // An editor that a change left with the text of another place, or that is
    // no longer in the cell of the caret, ends here.
    const staysOpen = subview !== null && isEdited && subviewShowsCell(view.state, subview, cell);
    if (subview !== null && !staysOpen) {
      closeSubview(subview);
    }

    if (!isEdited) {
      renderCellContent(contentWrapper, cell, view);
    } else if (!staysOpen) {
      // Before we mount a subview, we need to normalize the selection if
      // necessary. The table commands are allowed to place the new selection
      // anywhere inside the table cell delimiters, and this will make
      // `isEdited` turn `true` because that only checks if we are
      // anywhere between the table cell delimiters. However, especially when
      // the selection is inside an empty cell with more than two spaces, it is
      // entirely arbitrary where the (synthetic) content span will end up.
      // Our AST parser will just decide on something, so before this point we
      // actually don't know if the selection will literally end up where the
      // AST has placed the cell content span. But that is important, because
      // that is where the subview will place the editable span of the cell. If
      // the selection is inside the table cell delimiters, but outside of what
      // the AST considers "content," this will lead to weird transactions that
      // won't pass either the transaction filter of the subview, or, worse, add
      // the inserted characters at completely arbitrary positions of the table.
      // So, here we enforce that the main selection is definitely somewhere
      // inside the table cell *content*.
      // NOTE: This entire code runs during updates (since that's when the
      // widget's updateDOM function will be called), so we must wait until that
      // update is complete before we do anything. The next key of the author
      // comes after that, so no key finds the cell without its editor.
      queueMicrotask(() => {
        if (!contentWrapper.isConnected) {
          return; // The view drew the table again, shows another document, or closed
        }
        if (EditorView.findFromDOM(contentWrapper) !== null) {
          return; // Two updates in one task asked for the same cell editor
        }
        // A key that came since the update is in the document already, so the
        // cell and the selection are read now.
        const cellRange = cellRangeOf(tds[i], view);
        const sel = view.state.selection.main;
        const tableNow = drawnTable(view.state, cellRange.from);
        const isHere = ({ row, col }: CellPlace): boolean =>
          row === tr.rowIndex && col === tds[i].cellIndex;
        if (tableNow === undefined || !editedCells(view.state, tableNow).some(isHere)) {
          return; // The caret went on to another place
        }
        // What a command selects may begin in another cell or outside of the
        // table. It belongs to the document, and the cell shows its part of it.
        if (sel.empty || !keysAreCommands(view.state)) {
          const inCell = (pos: number): number =>
            Math.min(Math.max(pos, cellRange.from), cellRange.to);
          const [anchor, head] = [inCell(sel.anchor), inCell(sel.head)];
          if (anchor !== sel.anchor || head !== sel.head) {
            view.dispatch({ selection: { anchor, head } });
          }
        }

        createSubviewForCell(view, contentWrapper, cellRange);
      });
    } // Else: The cell has a subview and the selection is still in there.
  }
}

/**
 * Closes the cell editors in a part of a table that is about to leave the page.
 * One that stays open would take the focus that belongs to the next cell.
 *
 * @param  {HTMLElement}  dom  The table, or a row or a cell of it
 */
function closeSubviewsIn(dom: HTMLElement): void {
  // Every cell editor is in the content wrapper of its cell.
  for (const cell of dom.querySelectorAll<HTMLDivElement>("div.content")) {
    const subview = EditorView.findFromDOM(cell);
    if (subview !== null) {
      closeSubview(subview);
    }
  }
}

/**
 * Tells whether the editor of a cell edits the text of that cell: only
 * whitespace, which the parser gives to no cell, is between it and the
 * delimiters of the cell.
 *
 * @param   {EditorState}  state    The state of the document
 * @param   {EditorView}   subview  The editor of the cell
 * @param   {TableCell}    cell     The table cell
 */
function subviewShowsCell(state: EditorState, subview: EditorView, cell: TableCell): boolean {
  const [from, to] = subview.state.field(hiddenSpanField).cellRange;
  const { padding } = cell;
  return (
    padding.from <= from &&
    to <= padding.to &&
    state.sliceDoc(padding.from, from).trim() === "" &&
    state.sliceDoc(to, padding.to).trim() === ""
  );
}

/**
 * Returns where the content of a drawn cell is in the document now.
 *
 * @param   {HTMLTableCellElement}  td    The table cell element
 * @param   {EditorView}            view  The EditorView
 */
function cellRangeOf(td: HTMLTableCellElement, view: EditorView): { from: number; to: number } {
  const wrapper = td.closest<HTMLElement>(`.${TABLE_WIDGET_WRAPPER_CLASS}`);
  if (wrapper === null) {
    throw new Error("Cannot find a table cell outside of a table widget");
  }
  if (td.dataset.cellFrom === undefined || td.dataset.cellTo === undefined) {
    throw new Error("Cannot find a table cell that carries no source offsets");
  }
  // The cell holds offsets from the table start; the view knows where the
  // table is now.
  const tableFrom = view.posAtDOM(wrapper);
  return {
    from: tableFrom + parseInt(td.dataset.cellFrom, 10),
    to: tableFrom + parseInt(td.dataset.cellTo, 10),
  };
}

/**
 * Puts the cursor of the main view into a cell, at the character under the
 * mouse.
 *
 * @param   {HTMLTableCellElement}  td     The clicked table cell element
 * @param   {EditorView}            view   The EditorView
 * @param   {MouseEvent}            event  The mouse event on that cell
 */
function setSelectionToCell(td: HTMLTableCellElement, view: EditorView, event: MouseEvent): void {
  // The author points at the document, so the keyboard goes there too.
  view.focus();
  view.dispatch({ selection: { anchor: clickedPosition(td, view, event) } });
}

/** The position in the document of a click on a drawn cell. */
function clickedPosition(td: HTMLTableCellElement, view: EditorView, event: MouseEvent): number {
  return positionInCell(td, cellRangeOf(td, view), view, event.clientX, event.clientY);
}

/**
 * The position in the source of a drawn cell that a point of the window shows.
 *
 * @param   {HTMLTableCellElement}  td    The cell
 * @param   {SourceRange}           cell  Its content in the document
 * @param   {EditorView}            view  The EditorView
 * @param   {number}                x     The x coordinate in the window
 * @param   {number}                y     The y coordinate in the window
 *
 * @return  {number}                      The position, or the start of the cell
 *                                        if the point shows none
 */
function positionInCell(
  td: HTMLTableCellElement,
  { from, to }: SourceRange,
  view: EditorView,
  x: number,
  y: number,
): number {
  // The window's own selection still is where the last click put it.
  const caret = document.caretPositionFromPoint(x, y);
  if (caret === null || !td.contains(caret.offsetNode)) {
    return from;
  }
  const nodeOffset = estimateNodeOffset(caret.offsetNode, td, view.state.sliceDoc(from, to));
  return Math.min(from + nodeOffset + caret.offset, to);
}

/** The cells of a row of a drawn table, or none while the editor shows no such table. */
function cellElements(view: EditorView, table: Table, row: number): HTMLTableCellElement[] {
  const wrappers = view.contentDOM.querySelectorAll<HTMLElement>(`.${TABLE_WIDGET_WRAPPER_CLASS}`);
  const wrapper = [...wrappers].find((element) => view.posAtDOM(element) === table.from);
  return [...(wrapper?.querySelector("table")?.rows[row].cells ?? [])];
}

/**
 * The column of a drawn table at a distance from the left edge of the text.
 *
 * @param   {EditorView}  view    The EditorView
 * @param   {Table}       table   The table
 * @param   {number}      row     The row in which the column is searched
 * @param   {number}      column  The distance from the left edge of the text
 */
export function cellColumnAt(view: EditorView, table: Table, row: number, column: number): number {
  const x = view.contentDOM.getBoundingClientRect().left + column;
  const cells = cellElements(view, table, row);
  const cell = cells.findIndex((td) => td.getBoundingClientRect().right > x);
  return cell === -1 ? Math.max(cells.length - 1, 0) : cell;
}

/**
 * Where a caret that moves up or down enters a cell: in its first or last line,
 * at the distance from the left edge of the text that the caret keeps.
 *
 * @param   {EditorView}  view     The EditorView
 * @param   {Table}       table    The table
 * @param   {object}      cell     The row and the column of the cell
 * @param   {boolean}     forward  Whether the caret goes down
 * @param   {number}      column   The distance from the left edge of the text
 */
export function caretPositionInCell(
  view: EditorView,
  table: Table,
  cell: { row: number; col: number },
  forward: boolean,
  column: number,
): number {
  const { from, to } = table.rows[cell.row].cells[cell.col];
  const td = cellElements(view, table, cell.row).at(cell.col);
  const content = td?.querySelector(".content");
  if (td === undefined || content == null || from === to) {
    return from;
  }
  td.scrollIntoView({ block: "nearest" });
  const text = document.createRange();
  text.selectNodeContents(content);
  const line = [...text.getClientRects()].at(forward ? 0 : -1);
  if (line === undefined) {
    return from;
  }
  const { left, right } = content.getBoundingClientRect();
  const x = view.contentDOM.getBoundingClientRect().left + column;
  return positionInCell(
    td,
    { from, to },
    view,
    Math.min(Math.max(x, left), right - 1),
    (line.top + line.bottom) / 2,
  );
}

/**
 * Estimates the offset of the provided `anchorNode` within a table cell element
 * in terms of Markdown source code that may have been used to generate the DOM
 * tree. NOTE: This is merely an estimation, since the function is only used to
 * roughly place the cursor where it should be within the Markdown source. If
 * the substring is unique within `cellContent`, returns the precise beginning
 * of the node's value, so that the value returned from this function plus the
 * selection `focusOffset` are an exact substring (except there are too many
 * spaces in front of this table cell).
 *
 * @param   {Node}                  anchorNode   The clicked node
 * @param   {HTMLTableCellElement}  td           The surrounding TD
 * @param   {string}                cellContent  The Markdown source
 *
 * @return  {number}                             An estimated offset of
 *                                               `anchorNode` within `td`
 */
function estimateNodeOffset(
  anchorNode: Node,
  td: HTMLTableCellElement,
  cellContent: string,
): number {
  // BUG: Somehow this function returns numbers that are WAY too high, there is
  // still some bug in here. I can reproduce this sometimes in empty cells/an
  // empty table, but I couldn't find a specific pattern yet.
  if (anchorNode === td || anchorNode.parentNode === td) {
    // Clicked node was the target itself, but realistically this doesn't happen
    return 0;
  }

  // If the anchorNode is a text node, and the text content of that anchor is
  // unique within the table cell's content, then we can calculate the correct
  // offset and return that one.
  if (anchorNode instanceof Text && anchorNode.nodeValue !== null) {
    const firstIdx = cellContent.indexOf(anchorNode.nodeValue);
    const lastIdx = cellContent.lastIndexOf(anchorNode.nodeValue);

    if (firstIdx > -1 && firstIdx === lastIdx) {
      // --> Unique substring
      return firstIdx;
    }
  }

  // If we're here, the anchor's substring was not unique, so we have to instead
  // use the DOM of the table cell's HTML sub tree to estimate the offset as
  // good as possible.

  let nodeOffset = 0;
  // Here we assume that we're somewhere in the td's sub-tree. We'll start
  // navigating node by node backwards until we end up at the td.
  let currentNode = anchorNode;
  while (currentNode !== td) {
    if (currentNode.previousSibling !== null) {
      currentNode = currentNode.previousSibling;
    } else if (currentNode.parentNode !== null) {
      currentNode = currentNode.parentNode;
      // The parentNode includes all the children we may have already went
      // through so we have to immediately select the previous sibling of it.
      if (currentNode.previousSibling === null) {
        break; // Shouldn't happen, but who knows
      } else {
        currentNode = currentNode.previousSibling;
      }
    } else {
      break; // Something went wrong ...?
    }

    if (currentNode instanceof Text) {
      // Simple text node -> offset increases by its nodeValue
      nodeOffset += currentNode.data.length;
    } else if (currentNode instanceof Element) {
      // Element node --> offset increases by its textContent as well as a rough
      // formatting character estimation
      nodeOffset += currentNode.textContent.length;
      nodeOffset += guessFormattingCharsFor(currentNode);
    }
  }

  return nodeOffset;
}

/**
 * Takes an HTML element and estimates the possible number of formatting
 * characters needed to generate this HTML from some Markdown code. NOTE: This
 * excludes block elements as it is intended to serve as an estimator for
 * table cells in pipe tables which do not support block elements in their
 * content.
 *
 * @param   {Element}  element  The element to estimate for
 *
 * @return  {number}            A guess of how many formatting characters the
 *                              Markdown source used.
 */
function guessFormattingCharsFor(element: Element): number {
  let chars = 0;
  const all = (selector: string): Element[] => [
    ...(element.matches(selector) ? [element] : []),
    ...element.querySelectorAll(selector),
  ];

  // This function should count anything that is not included in `textContent`

  // Simple inlines
  chars += all("strong").length * 4;
  chars += all("em").length * 2;
  chars += all("mark").length * 4;
  chars += all(".escape").length;

  // Links and images have 4/5 formatting characters plus however long the href
  // or src is.
  for (const a of all("a")) {
    chars += (a.getAttribute("href")?.length ?? 0) + 4;
  }
  for (const img of all("img")) {
    chars += (img.getAttribute("src")?.length ?? 0) + 5;
  }

  // NOTE: Headings and other block-level nodes are ignored because they can't
  // occur in pipe tables. We may have to add that functionality later should it
  // turn out that our guesses are way too bad. Because a few block level
  // elements (such as lists etc.) can occur at least in grid tables.

  return chars;
}
