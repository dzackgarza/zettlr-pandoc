/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TableEditor keymap
 * CVM-Role:        Utility
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The keys of the editor of a table cell. That editor is nested
 *                  in the editor of the document, so it follows the rule of
 *                  ProseMirror for a CodeMirror editor inside its document
 *                  (https://prosemirror.net/examples/codemirror/): the inner
 *                  editor handles the keys that move in its own text and
 *                  delete from it, an arrow key at an edge of that text takes
 *                  the caret out of it, and every other key belongs to the
 *                  document.
 *
 * END HEADER
 */

import { deleteBracketPair } from "@codemirror/autocomplete";
import {
  copyLineDown,
  copyLineUp,
  cursorCharLeft,
  cursorCharRight,
  cursorGroupLeft,
  cursorGroupRight,
  cursorLineBoundaryBackward,
  cursorLineBoundaryForward,
  cursorLineBoundaryLeft,
  cursorLineBoundaryRight,
  cursorLineDown,
  cursorLineEnd,
  cursorLineStart,
  cursorLineUp,
  cursorMatchingBracket,
  cursorSyntaxLeft,
  cursorSyntaxRight,
  deleteCharBackward,
  deleteCharForward,
  deleteGroupBackward,
  deleteGroupForward,
  deleteLine,
  deleteLineBoundaryBackward,
  deleteLineBoundaryForward,
  deleteToLineEnd,
  indentLess,
  indentMore,
  indentSelection,
  insertBlankLine,
  insertNewlineAndIndent,
  moveLineDown,
  moveLineUp,
  selectAll,
  selectCharLeft,
  selectCharRight,
  selectGroupLeft,
  selectGroupRight,
  selectLine,
  selectLineBoundaryBackward,
  selectLineBoundaryForward,
  selectLineBoundaryLeft,
  selectLineBoundaryRight,
  selectLineDown,
  selectLineEnd,
  selectLineStart,
  selectLineUp,
  selectParentSyntax,
  selectSyntaxLeft,
  selectSyntaxRight,
  splitLine,
  toggleComment,
  transposeChars,
} from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import { type Extension } from "@codemirror/state";
import {
  type Command,
  Direction,
  EditorView,
  type KeyBinding,
  keymap,
  runScopeHandlers,
} from "@codemirror/view";
import { handleAutocorrectEnter, handleBackspace } from "../commands/autocorrect";
import { selectFootnoteBeforeDelete } from "../commands/footnotes";
import {
  customMoveLineDown,
  customMoveLineUp,
  maybeIndentList,
  maybeUnindentList,
} from "../commands/lists";
import { applyTaskList, insertTabOrSpace } from "../commands/markdown";
import { moveCaretAcrossCells, moveCaretAcrossRows } from "../table-editor/commands/caret";
import { hiddenSpanField } from "../table-editor/subview";
import { configField } from "../util/configuration";
import {
  caretToLineAbove,
  caretToLineBelow,
  caretToRowAbove,
  caretToRowBelow,
  mainEditorKeybindings,
  pasteAsPlainText,
  selectToLineAbove,
  selectToLineBelow,
} from "./default";
import { type CustomEditorShortcut } from "./shortcuts";

/**
 * This command can be used to override the default selectAll functionality.
 * Instead of selecting the entire state (= document) it will only select the
 * cell boundaries.
 *
 * @param   {EditorView}  view  The editor view
 *
 * @return  {boolean}           Returns true
 */
export function selectAllCommand(view: EditorView): boolean {
  const cursor = view.state.field(hiddenSpanField).cellRange;
  view.dispatch({ selection: { anchor: cursor[0], head: cursor[1] } });
  return true;
}

/** A command of a cell editor that can also move the caret of the document. */
type CellCommand = (cell: EditorView, document: EditorView) => boolean;

/**
 * Moves in the text of a cell, and from the edge of that text to the cell beside
 * it.
 *
 * @param   {Command}   move   The movement in the text
 * @param   {boolean}   right  Whether the caret goes to the right
 */
function acrossCells(move: Command, right: boolean): CellCommand {
  return (cell, document) => {
    const { main, ranges } = cell.state.selection;
    const forward = right === (cell.textDirectionAt(main.head) === Direction.LTR);
    const edge = cell.state.field(hiddenSpanField).cellRange[forward ? 1 : 0];
    return ranges.length === 1 && main.empty && main.head === edge
      ? moveCaretAcrossCells(document, forward)
      : move(cell);
  };
}

/**
 * Moves between the lines that the text of a cell wraps to, and from the first
 * or last one to the cell above or below.
 *
 * @param   {Command}   move     The movement in the text
 * @param   {boolean}   forward  Whether the caret goes down
 */
function acrossRows(move: Command, forward: boolean): CellCommand {
  return (cell, document) => {
    const { main, ranges } = cell.state.selection;
    const [from, to] = cell.state.field(hiddenSpanField).cellRange;
    if (ranges.length > 1 || !main.empty) {
      return move(cell);
    }
    const lineEdge = cell.moveToLineBoundary(main, forward).head;
    if (forward ? lineEdge < to : lineEdge > from) {
      return move(cell);
    }
    // The caret keeps its distance from the edge of the text, which each of the
    // two editors measures from its own.
    const cellLeft = cell.contentDOM.getBoundingClientRect().left;
    const textLeft = document.contentDOM.getBoundingClientRect().left;
    const column =
      main.goalColumn === undefined
        ? document.state.selection.main.goalColumn
        : main.goalColumn + cellLeft - textLeft;
    const caret = cell.coordsAtPos(main.head, main.assoc || undefined)?.left ?? cellLeft;
    return moveCaretAcrossRows(forward, column ?? caret - textLeft)(document);
  };
}

/**
 * The commands that act on the text of a cell, and how the cell runs them. The
 * modules of the commands and of the table import each other, so the list is
 * made when a cell asks for it.
 */
const commandsOfCell = (): ReadonlyMap<Command | undefined, CellCommand> =>
  new Map<Command | undefined, CellCommand>([
    [cursorCharLeft, acrossCells(cursorCharLeft, false)],
    [cursorCharRight, acrossCells(cursorCharRight, true)],
    [cursorGroupLeft, acrossCells(cursorGroupLeft, false)],
    [cursorGroupRight, acrossCells(cursorGroupRight, true)],
    // It starts a line before it corrects the word.
    [handleAutocorrectEnter, () => false],
    // The lines of the cell come first; `acrossRows` leaves the cell after them.
    [caretToRowAbove, () => false],
    [caretToRowBelow, () => false],
    [caretToLineAbove, () => false],
    [caretToLineBelow, () => false],
    [selectToLineAbove, () => false],
    [selectToLineBelow, () => false],
    [cursorLineUp, acrossRows(cursorLineUp, false)],
    [cursorLineDown, acrossRows(cursorLineDown, true)],
    [selectAll, selectAllCommand],
    // The cell is the line that its editor shows.
    [selectLine, selectAllCommand],
    ...[
      cursorLineBoundaryBackward,
      cursorLineBoundaryForward,
      cursorLineBoundaryLeft,
      cursorLineBoundaryRight,
      cursorLineEnd,
      cursorLineStart,
      cursorMatchingBracket,
      cursorSyntaxLeft,
      cursorSyntaxRight,
      selectCharLeft,
      selectCharRight,
      selectGroupLeft,
      selectGroupRight,
      selectLineBoundaryBackward,
      selectLineBoundaryForward,
      selectLineBoundaryLeft,
      selectLineBoundaryRight,
      selectLineDown,
      selectLineEnd,
      selectLineStart,
      selectLineUp,
      selectParentSyntax,
      selectSyntaxLeft,
      selectSyntaxRight,
      selectFootnoteBeforeDelete,
      handleBackspace,
      deleteMarkupBackward,
      deleteBracketPair,
      deleteCharBackward,
      deleteCharForward,
      deleteGroupBackward,
      deleteGroupForward,
      deleteLineBoundaryBackward,
      deleteLineBoundaryForward,
      deleteToLineEnd,
      transposeChars,
      pasteAsPlainText,
    ].map((command): [Command, CellCommand] => [command, command]),
  ]);

/**
 * The commands that act on whole lines. A line of the source is a row of the
 * table, so a cell takes their keys and does nothing.
 */
const commandsOfLine = (): ReadonlySet<Command | undefined> =>
  new Set<Command | undefined>([
    applyTaskList,
    copyLineDown,
    copyLineUp,
    customMoveLineDown,
    customMoveLineUp,
    deleteLine,
    indentLess,
    indentMore,
    indentSelection,
    insertBlankLine,
    insertNewlineAndIndent,
    insertNewlineContinueMarkup,
    insertTabOrSpace,
    maybeIndentList,
    maybeUnindentList,
    moveLineDown,
    moveLineUp,
    splitLine,
    toggleComment,
  ]);

/**
 * The keys of the editor of a table cell. It handles the keys of the document
 * that run one of the commands above, and it lets none of them reach the source
 * around the cell. Every other key goes to the document.
 *
 * NOTE that this keymap is not updated when the shortcuts change. The author
 * leaves the cell to change them, and the cell gets a new editor when the author
 * comes back.
 *
 * @param   {EditorView}              mainView           The main editor view
 * @param   {CustomEditorShortcut[]}  customShortcutMap  The custom shortcut map
 *
 * @return  {Extension}                                  The keymap
 */
export function tableEditorKeymap(
  mainView: EditorView,
  customShortcutMap: CustomEditorShortcut[],
): Extension {
  const config = mainView.state.field(configField);
  const bindings = mainEditorKeybindings(customShortcutMap, config);

  const cellCommands = commandsOfCell();
  const lineCommands = commandsOfLine();

  const isOfCell = ({ run }: KeyBinding): boolean => cellCommands.has(run) || lineCommands.has(run);
  // As the keymap of CodeMirror reads a binding: `mac` replaces `key` on macOS.
  const nameOf = ({ key, mac }: KeyBinding): string | undefined =>
    process.platform === "darwin" ? (mac ?? key) : key;
  const cellKeys = new Set(bindings.filter(isOfCell).map(nameOf));
  cellKeys.delete(undefined);
  const held = bindings.filter((binding) => cellKeys.has(nameOf(binding)));

  return [
    keymap.of([
      ...held.map((binding) => {
        const { run, shift } = binding;
        const inCell = (command: Command): Command => {
          const cellCommand = cellCommands.get(command);
          return cellCommand === undefined
            ? () => lineCommands.has(command) || command(mainView)
            : (cell) => cellCommand(cell, mainView);
        };
        return { ...binding, run: run && inCell(run), shift: shift && inCell(shift) };
      }),
      ...held.map(({ key, mac, shift }) => ({
        key,
        mac,
        run: () => true,
        shift: shift && (() => true),
      })),
    ]),
    EditorView.domEventHandlers({
      keydown: (event) => runScopeHandlers(mainView, event, "editor"),
    }),
  ];
}
