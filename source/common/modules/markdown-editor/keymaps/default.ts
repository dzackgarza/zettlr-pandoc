/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Default Keymap
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This is the default Zettlr keymap that is valid for every
 *                  CodeMirror editor. It combines a series of factory keymaps
 *                  that ship with CodeMirror in addition to custom commands
 *                  that Zettlr defines.
 *
 * END HEADER
 */

import {
  clearSnippet,
  closeCompletion,
  deleteBracketPair,
  nextSnippetField,
  prevSnippetField,
} from "@codemirror/autocomplete";
import {
  copyLineDown,
  copyLineUp,
  cursorCharLeft,
  cursorCharRight,
  cursorDocEnd,
  cursorDocStart,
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
  insertBlankLine,
  insertNewlineAndIndent,
  moveLineDown,
  moveLineUp,
  redo,
  selectAll,
  selectCharLeft,
  selectCharRight,
  selectDocEnd,
  selectDocStart,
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
  selectSyntaxLeft,
  selectSyntaxRight,
  simplifySelection,
  splitLine,
  transposeChars,
  undo,
} from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import { closeSearchPanel } from "@codemirror/search";
import { type Command, type KeyBinding } from "@codemirror/view";
import type { EditorCommandId } from "@common/commands/command-registry";
import {
  acceptFocusedCompletion,
  isInTable,
  moveInCompletions,
} from "../autocomplete/completion-focus";
import {
  handleAutocorrectEnter,
  handleAutocorrectSpace,
  handleBackspace,
  handleQuote,
} from "../commands/autocorrect";
import { selectFootnoteBeforeDelete } from "../commands/footnotes";
import { moveToPassedLine } from "../commands/line-moves";
import {
  customMoveLineDown,
  customMoveLineUp,
  maybeIndentList,
  maybeUnindentList,
} from "../commands/lists";
import { insertTabOrSpace } from "../commands/markdown";
import { cursorPageDown, cursorPageUp, selectPageDown, selectPageUp } from "../commands/page-moves";
import { editorCommand } from "../commands/registered-commands";

import { deleteInsertedDelimiter, openLineInDelimiter } from "../plugins/inserted-brackets";
import { jumping } from "../plugins/jump";
import { expandQuickTexOnSpace } from "../quicktex";
import { moveCaretAcrossRows } from "../table-editor/commands/caret";
import { moveNextCell, movePrevCell } from "../table-editor/commands/columns";
import { moveNextRow, movePrevRow } from "../table-editor/commands/rows";
import { configField, type EditorConfiguration } from "../util/configuration";

import { type CustomEditorShortcut, getCustomShortcut } from "./shortcuts";

export const caretToRowAbove = moveCaretAcrossRows(false);
export const caretToRowBelow = moveCaretAcrossRows(true);
export const caretToLineAbove = moveToPassedLine(false, false);
export const caretToLineBelow = moveToPassedLine(true, false);
export const selectToLineAbove = moveToPassedLine(false, true);
export const selectToLineBelow = moveToPassedLine(true, true);

/**
 * Returns the main editor keybindings, taking into account any custom editor
 * shortcuts the user may have set. This keymap is a mixture of many of the
 * keymaps Codemirror ships with, plus some others that we personally need.
 *
 * @return  {Keybinding[]}  The keybindings. Must be passed to `keymap.of()`
 */
export function mainEditorKeybindings(
  customShortcutMap: CustomEditorShortcut[],
  config: Pick<EditorConfiguration, "autocompleteWithEnter" | "autocompleteWithTab">,
): KeyBinding[] {
  /** The key that the author gave a registered command, and its handler. */
  const bind = (
    id: EditorCommandId,
    options: Omit<KeyBinding, "key" | "run"> = {},
  ): KeyBinding => ({
    key: getCustomShortcut(id, customShortcutMap),
    run: editorCommand(id),
    ...options,
  });

  // Read autocomplete preferences when the key actually runs. This means the
  // keymap does not need to be rebuilt merely because a checkbox changed.
  const acceptCompletionWithTab: Command = (view) =>
    acceptFocusedCompletion(
      view,
      view.state.field(configField, false)?.autocompleteWithTab ?? config.autocompleteWithTab,
    );
  const acceptCompletionWithEnter: Command = (view) =>
    acceptFocusedCompletion(
      view,
      view.state.field(configField, false)?.autocompleteWithEnter ?? config.autocompleteWithEnter,
    );

  return [
    bind("annotate-selection"),

    // NOTE: This keymap is SORTED by two factors:
    // 1. The key name
    // 2. Specificity/context.
    // Since previous shortcuts override later ones, the more specific they are
    // the further atop they need to be.

    // Tabulator
    { key: "Tab", run: acceptCompletionWithTab },
    { key: "Tab", run: nextSnippetField },
    { key: "Tab", run: moveNextCell },
    { key: "Tab", run: maybeIndentList },
    { key: "Tab", run: insertTabOrSpace },
    { key: "Tab", run: indentMore },
    { key: "Shift-Tab", run: prevSnippetField },
    { key: "Shift-Tab", run: movePrevCell },
    { key: "Shift-Tab", run: maybeUnindentList },
    { key: "Shift-Tab", run: indentLess },

    // Enter
    { key: "Enter", run: acceptCompletionWithEnter },
    { key: "Enter", run: openLineInDelimiter },
    { key: "Enter", run: handleAutocorrectEnter },
    { key: "Enter", run: moveNextRow },
    { key: "Enter", run: insertNewlineContinueMarkup },
    { key: "Enter", run: insertNewlineAndIndent },
    { key: "Mod-Enter", run: insertBlankLine },
    { key: "Shift-Enter", run: movePrevRow },
    { key: "Shift-Enter", run: insertNewlineAndIndent },

    // Backspace
    { key: "Backspace", run: selectFootnoteBeforeDelete },
    { key: "Backspace", run: handleBackspace },
    { key: "Backspace", run: deleteMarkupBackward },
    { key: "Backspace", run: deleteInsertedDelimiter },
    { key: "Backspace", run: deleteBracketPair },
    { key: "Backspace", run: deleteCharBackward },
    { key: "Shift-Backspace", run: deleteCharBackward },
    { key: "Mod-Backspace", mac: "Alt-Backspace", run: deleteGroupBackward },
    { mac: "Mod-Backspace", run: deleteLineBoundaryBackward },

    // Delete
    { key: "Delete", run: deleteCharForward },
    { key: "Mod-Delete", mac: "Alt-Delete", run: deleteGroupForward },
    { mac: "Mod-Delete", run: deleteLineBoundaryForward },

    // Escape
    { key: "Escape", run: closeCompletion },
    { key: "Escape", run: clearSnippet },
    { key: "Escape", run: closeSearchPanel, scope: "editor search-panel" },
    { key: "Escape", run: simplifySelection },
    // CodeMirror gives the first Tab after an Escape that nothing handled to the
    // next control of the window. In a table Tab moves between the cells.
    { key: "Escape", run: (view) => isInTable(view.state) },

    // Arrow Up
    { key: "ArrowUp", run: moveInCompletions(false) },
    { key: "ArrowUp", run: caretToRowAbove },
    { key: "ArrowUp", run: caretToLineAbove },
    { key: "ArrowUp", run: cursorLineUp, preventDefault: true },
    bind("table-swap-prev-row"),
    { key: "Alt-ArrowUp", run: customMoveLineUp },
    { key: "Alt-ArrowUp", run: moveLineUp },
    bind("table-add-row-before"),
    { key: "Alt-Shift-ArrowUp", run: copyLineUp },
    { key: "Shift-ArrowUp", run: selectToLineAbove },
    { key: "Shift-ArrowUp", run: selectLineUp, preventDefault: true },
    // Mac-only
    { mac: "Cmd-ArrowUp", run: jumping(cursorDocStart) },
    { mac: "Cmd-Shift-ArrowUp", run: selectDocStart },
    { mac: "Ctrl-ArrowUp", run: cursorPageUp },
    { mac: "Ctrl-Shift-ArrowUp", run: selectPageUp },

    // Arrow Right
    { key: "ArrowRight", run: cursorCharRight, preventDefault: true },
    bind("table-swap-next-col"),
    // Per-pane session-history Forward takes the Alt-Arrow (Ctrl-Arrow on
    // macOS) default, so cursorSyntaxRight moves down to Mod-Alt-Arrow. The
    // command returns false in views without editor metadata (window/leaf
    // IDs), so non-main editors fall through to the next binding.
    bind("nav-history-forward", { preventDefault: true }),
    // A caret on no link leaves the key to the next binding.
    bind("nav-follow-link"),
    // Without an offer to rename a label the key goes to the next binding.
    bind("md-rename-label-everywhere"),
    bind("nav-next-problem", { scope: "editor problems-panel" }),
    bind("nav-previous-problem", { scope: "editor problems-panel" }),
    { key: "Mod-Alt-ArrowRight", run: cursorSyntaxRight },
    bind("table-add-col-after"),
    { key: "Alt-Shift-ArrowRight", mac: "Ctrl-Shift-ArrowRight", run: selectSyntaxRight },
    { key: "Shift-ArrowRight", run: selectCharRight, preventDefault: true },
    { key: "Mod-ArrowRight", mac: "Alt-ArrowRight", run: cursorGroupRight, preventDefault: true },
    {
      key: "Mod-Shift-ArrowRight",
      mac: "Alt-Shift-ArrowRight",
      run: selectGroupRight,
      preventDefault: true,
    },
    // Mac-only
    { mac: "Cmd-ArrowRight", run: cursorLineBoundaryRight, preventDefault: true },
    { mac: "Cmd-Shift-ArrowRight", run: selectLineBoundaryRight, preventDefault: true },

    // Arrow Down
    { key: "ArrowDown", run: moveInCompletions(true) },
    { key: "ArrowDown", run: caretToRowBelow },
    { key: "ArrowDown", run: caretToLineBelow },
    { key: "ArrowDown", run: cursorLineDown, preventDefault: true },
    bind("table-swap-next-row"),
    { key: "Alt-ArrowDown", run: customMoveLineDown },
    { key: "Alt-ArrowDown", run: moveLineDown },
    { key: "Shift-ArrowDown", run: selectToLineBelow },
    { key: "Shift-ArrowDown", run: selectLineDown, preventDefault: true },
    bind("table-add-row-after"),
    { key: "Alt-Shift-ArrowDown", run: copyLineDown },
    // Mac-only
    { mac: "Cmd-ArrowDown", run: jumping(cursorDocEnd) },
    { mac: "Cmd-Shift-ArrowDown", run: selectDocEnd },
    { mac: "Ctrl-ArrowDown", run: cursorPageDown },
    { mac: "Ctrl-Shift-ArrowDown", run: selectPageDown },

    // Arrow Left
    { key: "ArrowLeft", run: cursorCharLeft, preventDefault: true },
    bind("table-swap-prev-col"),
    // See the Forward binding above: cursorSyntaxLeft moves to Mod-Alt-Arrow.
    bind("nav-history-back", { preventDefault: true }),
    { key: "Mod-Alt-ArrowLeft", run: cursorSyntaxLeft },
    { key: "Shift-ArrowLeft", run: selectCharLeft, preventDefault: true },
    bind("table-add-col-before"),
    { key: "Alt-Shift-ArrowLeft", mac: "Ctrl-Shift-ArrowLeft", run: selectSyntaxLeft },
    { key: "Mod-ArrowLeft", mac: "Alt-ArrowLeft", run: cursorGroupLeft, preventDefault: true },
    {
      key: "Mod-Shift-ArrowLeft",
      mac: "Alt-Shift-ArrowLeft",
      run: selectGroupLeft,
      preventDefault: true,
    },
    // Mac-only
    { mac: "Cmd-ArrowLeft", run: cursorLineBoundaryLeft, preventDefault: true },
    { mac: "Cmd-Shift-ArrowLeft", run: selectLineBoundaryLeft, preventDefault: true },

    // Home
    { key: "Home", run: cursorLineBoundaryBackward, preventDefault: true },
    { key: "Mod-Home", run: jumping(cursorDocStart) },
    { key: "Shift-Home", run: selectLineBoundaryBackward, preventDefault: true },
    { key: "Mod-Shift-Home", run: selectDocStart },

    // End
    { key: "End", run: cursorLineBoundaryForward, preventDefault: true },
    { key: "Mod-End", run: jumping(cursorDocEnd) },
    { key: "Shift-End", run: selectLineBoundaryForward, preventDefault: true },
    { key: "Mod-Shift-End", run: selectDocEnd },

    // Page down
    { key: "PageDown", run: moveInCompletions(true, "page") },
    { key: "PageDown", run: cursorPageDown },
    { key: "Shift-PageDown", run: selectPageDown },

    // Page up
    { key: "PageUp", run: moveInCompletions(false, "page") },
    { key: "PageUp", run: cursorPageUp },
    { key: "Shift-PageUp", run: selectPageUp },

    // Some keybindings that should work even in case of conflicts
    { key: "Space", run: expandQuickTexOnSpace },
    { key: "Space", run: handleAutocorrectSpace },
    bind("edit-paste-as-plain"),
    bind("edit-copy-as-html"),
    { key: '"', run: handleQuote('"') },
    { key: "'", run: handleQuote("'") },

    { key: "Mod-a", run: selectAll },

    // Transformations keymap
    bind("tr-zap-gremlins"),
    bind("tr-strip-duplicate-spaces"),
    bind("tr-italics-to-quotes"),
    bind("tr-quotes-to-italics"),
    bind("tr-remove-line-breaks"),
    bind("tr-straighten-quotes"),
    bind("tr-quotes-to-magic"),
    bind("tr-ensure-double-quotes"),
    bind("tr-double-quotes-to-single"),
    bind("tr-single-quotes-to-double"),
    bind("tr-emdash-add-spaces"),
    bind("tr-emdash-remove-spaces"),
    bind("tr-sentence-case"),
    bind("tr-title-case"),

    bind("autocomplete-invoke"),
    bind("autocomplete-accept"),

    bind("md-bold"),
    bind("md-italic"),
    bind("md-task-list"),
    bind("md-insert-link"),
    bind("md-highlight"),
    bind("md-insert-image"),
    bind("md-comment"),
    bind("md-insert-footnote"),
    // Format the whole document with flowmark (issue #26). Dispatches a pure
    // effect; the renderer runs the actual IPC format (electron stays out of
    // the editor core so browser test bundles resolve).
    bind("md-format-document"),

    // historyKeymap, but with our own keyboard shortcuts
    { key: "Mod-z", run: undo, preventDefault: true },
    { key: "Mod-Shift-z", run: redo, preventDefault: true },
    bind("selection-undo", { preventDefault: true }),
    bind("selection-redo", { preventDefault: true }),

    // searchKeymap
    bind("search-find", { scope: "editor search-panel" }),
    bind("search-replace", { scope: "editor search-panel" }),
    bind("search-find-next", { scope: "editor search-panel", preventDefault: true }),
    bind("search-find-previous", { scope: "editor search-panel", preventDefault: true }),
    bind("search-select-matches"),
    bind("search-go-to-line"),
    bind("search-select-next", { preventDefault: true }),

    // foldKeymap
    bind("folding-fold-at-cursor"),
    bind("folding-unfold-at-cursor"),
    bind("folding-fold-all"),
    bind("folding-unfold-all"),

    bind("selection-line"),
    bind("selection-parent-syntax", { preventDefault: true }),

    { key: "Mod-[", run: indentLess },
    { key: "Mod-]", run: indentMore },
    bind("selection-indent"),

    { key: "Shift-Mod-k", run: deleteLine },

    { key: "Shift-Mod-\\", run: jumping(cursorMatchingBracket) },

    bind("edit-toggle-comment"),
    bind("edit-toggle-block-comment"),

    bind("misc-toggle-tab-focus"),

    // Modified emacs style keymap as taken from CodeMirror
    { mac: "Ctrl-b", run: cursorCharLeft, shift: selectCharLeft, preventDefault: true },
    { mac: "Ctrl-f", run: cursorCharRight, shift: selectCharRight },

    { mac: "Ctrl-p", run: caretToRowAbove },
    { mac: "Ctrl-n", run: caretToRowBelow },
    { mac: "Ctrl-p", run: caretToLineAbove, shift: selectToLineAbove },
    { mac: "Ctrl-n", run: caretToLineBelow, shift: selectToLineBelow },
    { mac: "Ctrl-p", run: cursorLineUp, shift: selectLineUp },
    { mac: "Ctrl-n", run: cursorLineDown, shift: selectLineDown },

    { mac: "Ctrl-a", run: cursorLineStart, shift: selectLineStart },
    { mac: "Ctrl-e", run: cursorLineEnd, shift: selectLineEnd },

    { mac: "Ctrl-d", run: deleteCharForward },
    { mac: "Ctrl-h", run: deleteCharBackward },
    { mac: "Ctrl-k", run: deleteToLineEnd },
    { mac: "Ctrl-Alt-h", run: deleteGroupBackward },

    { mac: "Ctrl-o", run: splitLine },
    { mac: "Ctrl-t", run: transposeChars },

    { mac: "Ctrl-v", run: cursorPageDown },

    // Table Editor Keys. These need to be the last, since they override some
    // commands and need to only run if nothing equivalently mapped can be run
    // within the corresponding cells.
    bind("table-align-col-left", { preventDefault: true }),
    bind("table-align-col-center", { preventDefault: true }),
    bind("table-align-col-right", { preventDefault: true }),
    bind("table-align"),
  ];
}
