/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TableEditor keymap
 * CVM-Role:        Utility
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This is the primary keymap for the TableEditor. It is
 *                  collocated with the other keymaps because it needs to
 *                  correspond to the `markdownKeymap`, and so it makes sense to
 *                  keep it here, and merely keep in mind that it heavily
 *                  relates to the TableEditor component.
 *
 * END HEADER
 */

import { acceptCompletion, closeCompletion } from "@codemirror/autocomplete";
import { redo, undo } from "@codemirror/commands";
import { type Extension } from "@codemirror/state";
import { type EditorView, keymap } from "@codemirror/view";
import {
  acceptFocusedCompletion,
  askForCompletions,
  moveInCompletions,
} from "../autocomplete/completion-focus";
import {
  addColAfter,
  addColBefore,
  moveNextCell,
  movePrevCell,
  swapNextCol,
  swapPrevCol,
} from "../table-editor/commands/columns";
import {
  addRowAfter,
  addRowBefore,
  moveNextRow,
  movePrevRow,
  swapNextRow,
  swapPrevRow,
} from "../table-editor/commands/rows";
import { setAlignment } from "../table-editor/commands/tables";
import { hiddenSpanField } from "../table-editor/subview";
import { configField } from "../util/configuration";
import { zettlrKeymap } from ".";
import { type CustomEditorShortcut, type EditorShortcutName, getCustomShortcut } from "./shortcuts";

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

/**
 * This is the table editor keymap that will be assigned to the subviews created
 * as soon as a user edits a cell. NOTE: This keymap already includes the
 * primary Zettlr keymap so that all keybindings remain consistent. NOTE further
 * that this keymap -- unlike the Zettlr one -- is not updated whenever the
 * shortcuts change. This should not be a problem as the table cell cannot be
 * focused when the user changes a key binding, and it will take in the correct
 * keybindings as soon as the user re-focuses the cell (and the subview gets
 * recreated).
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
  // Utility function to make retrieval much easier
  const sc = (name: EditorShortcutName) => {
    return getCustomShortcut(name, customShortcutMap);
  };

  const config = mainView.state.field(configField);

  const alignLeft = setAlignment("left");
  const alignCenter = setAlignment("center");
  const alignRight = setAlignment("right");

  // The main view shows the completions of a cell, so it also gets their keys.
  // Without an open list these commands leave the key to the next binding.
  const completionKeymap = keymap.of([
    { key: "Enter", run: () => config.autocompleteWithEnter && acceptFocusedCompletion(mainView) },
    { key: "Tab", run: () => config.autocompleteWithTab && acceptFocusedCompletion(mainView) },
    { key: "Escape", run: () => closeCompletion(mainView) },
    { key: "ArrowUp", run: () => moveInCompletions(false)(mainView) },
    { key: "ArrowDown", run: () => moveInCompletions(true)(mainView) },
    { key: "PageUp", run: () => moveInCompletions(false, "page")(mainView) },
    { key: "PageDown", run: () => moveInCompletions(true, "page")(mainView) },
    { key: sc("autocomplete-invoke"), run: () => askForCompletions(mainView) },
    { key: sc("autocomplete-accept"), run: () => acceptCompletion(mainView) },
  ]);

  return [
    completionKeymap,
    // This is a custom keymap that overrides some of the commands of the Zettlr
    // keymap to make them work within table editors.
    keymap.of([
      // Prevent programmatic insertion of newlines by disabling some
      // keybindings (except Enter which should move the cursor to the next
      // row if possible)
      {
        key: "Enter",
        // Enter is handled even when there is no row to move to, so that no
        // other keybinding inserts a newline character into the cell.
        run: (_v) => {
          moveNextRow(mainView);
          return true;
        },
        shift: (_v) => {
          movePrevRow(mainView);
          return true;
        },
      },
      // Same for these two commands which disables these keybindings.
      { key: "Ctrl-Enter", run: (_v) => true },
      { key: "Mod-Enter", run: (_v) => true },
      // Map the undo/redo keys to the main view
      {
        key: "Mod-z",
        run: (_v) => undo(mainView),
        shift: (_v) => redo(mainView),
        preventDefault: true,
      },
      // Override the select all command
      { key: "Mod-a", run: selectAllCommand, preventDefault: true },
      // Add a few more keyboard shortcuts.
      { key: "Tab", run: (_v) => moveNextCell(mainView), shift: (_v) => movePrevCell(mainView) },
      { key: sc("table-align-col-left"), run: (_v) => alignLeft(mainView), preventDefault: true },
      {
        key: sc("table-align-col-center"),
        run: (_v) => alignCenter(mainView),
        preventDefault: true,
      },
      { key: sc("table-align-col-right"), run: (_v) => alignRight(mainView), preventDefault: true },

      // These commands strictly speaking are block-based (or, rather, they go
      // beyond the current cell), but because they are very useful, we support
      // them here (but providing the main view which will handle them accordingly)
      // NOTE: They are beind `sharedKeymap` since the sharedKeymap for navigation
      // *within* the table cell needs to take precedence.
      { key: sc("table-swap-prev-row"), run: (_v) => swapPrevRow(mainView) },
      { key: sc("table-swap-next-row"), run: (_v) => swapNextRow(mainView) },
      { key: sc("table-swap-prev-col"), run: (_v) => swapPrevCol(mainView) },
      { key: sc("table-swap-next-col"), run: (_v) => swapNextCol(mainView) },
      { key: sc("table-add-row-before"), run: (_v) => addRowBefore(mainView) },
      { key: sc("table-add-row-after"), run: (_v) => addRowAfter(mainView) },
      { key: sc("table-add-col-before"), run: (_v) => addColBefore(mainView) },
      { key: sc("table-add-col-after"), run: (_v) => addColAfter(mainView) },
    ]),
    // Also include the sharedKeymap. The subview transaction filter will
    // automatically ensure that nothing spanning multiple lines will be executed.
    zettlrKeymap(customShortcutMap, config),
    // CodeMirror gives the first Tab after an Escape that nothing handled to the
    // next control of the window. In a table Tab moves between the cells.
    keymap.of([{ key: "Escape", run: () => true }]),
  ];
}
