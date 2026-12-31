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
  acceptCompletion,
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
  indentSelection,
  insertBlankLine,
  insertNewlineAndIndent,
  moveLineDown,
  moveLineUp,
  redo,
  redoSelection,
  selectAll,
  selectCharLeft,
  selectCharRight,
  selectDocEnd,
  selectDocStart,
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
  simplifySelection,
  splitLine,
  toggleBlockComment,
  toggleComment,
  toggleTabFocusMode,
  transposeChars,
  undo,
  undoSelection,
} from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  gotoLine,
  openSearchPanel,
  selectNextOccurrence,
  selectSelectionMatches,
} from "@codemirror/search";
import { type Command, type KeyBinding } from "@codemirror/view";
import { foldAll, foldCode, unfoldAll, unfoldCode } from "@dzack/pandoc-editor/language";
import {
  acceptFocusedCompletion,
  askForCompletions,
  isInTable,
  moveInCompletions,
} from "../autocomplete/completion-focus";
import {
  handleAutocorrectEnter,
  handleAutocorrectSpace,
  handleBackspace,
  handleQuote,
} from "../commands/autocorrect";
import { addNewFootnote, selectFootnoteBeforeDelete } from "../commands/footnotes";
import { moveToPassedLine } from "../commands/line-moves";
import {
  customMoveLineDown,
  customMoveLineUp,
  maybeIndentList,
  maybeUnindentList,
} from "../commands/lists";
import {
  applyBold,
  applyComment,
  applyHighlight,
  applyItalic,
  applyTaskList,
  insertImage,
  insertLink,
  insertTabOrSpace,
} from "../commands/markdown";
import { cursorPageDown, cursorPageUp, selectPageDown, selectPageUp } from "../commands/page-moves";
import { addSpacesAroundEmdashes } from "../commands/transforms/add-spaces-around-emdashes";
import { curlQuotes } from "../commands/transforms/curl-quotes";
import { doubleQuotesToSingle } from "../commands/transforms/double-quotes-to-single-quotes";
import { italicsToQuotes } from "../commands/transforms/italics-to-quotes";
import { quotesToItalics } from "../commands/transforms/quotes-to-italics";
import { removeLineBreaks } from "../commands/transforms/remove-line-breaks";
import { removeSpacesAroundEmdashes } from "../commands/transforms/remove-spaces-around-emdashes";
import { singleQuotesToDouble } from "../commands/transforms/single-quotes-to-double-quotes";
import { straightenQuotes } from "../commands/transforms/straighten-quotes";
import { stripDuplicateSpaces } from "../commands/transforms/strip-duplicate-spaces";
import { toDoubleQuotes } from "../commands/transforms/to-double-quotes";
import { toSentenceCase } from "../commands/transforms/to-sentence-case";
import { toTitleCase } from "../commands/transforms/to-title-case";
import { zapGremlins } from "../commands/transforms/zap-gremlins";
import { nextProblem, previousProblem } from "../diagnostics/problems-panel";
import { followLinkAtCursor } from "../plugins/click-listeners";
import { requestFormatDocument } from "../plugins/format-document-effect";
import { deleteInsertedDelimiter, openLineInDelimiter } from "../plugins/inserted-brackets";
import { expandQuickTexOnSpace } from "../quicktex";
import { openReplacePanel } from "../search-panel";
import { moveCaretAcrossRows } from "../table-editor/commands/caret";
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
import { alignTables, setAlignment } from "../table-editor/commands/tables";
import { configField, type EditorConfiguration } from "../util/configuration";
import { copyAsHTML, pasteAsPlain } from "../util/copy-paste-cut";
import { navigateHistoryBack, navigateHistoryForward } from "../util/reference-navigation";
import { type CustomEditorShortcut, type EditorShortcutName, getCustomShortcut } from "./shortcuts";

export const caretToRowAbove = moveCaretAcrossRows(false);
export const caretToRowBelow = moveCaretAcrossRows(true);
export const caretToLineAbove = moveToPassedLine(false, false);
export const caretToLineBelow = moveToPassedLine(true, false);
export const selectToLineAbove = moveToPassedLine(false, true);
export const selectToLineBelow = moveToPassedLine(true, true);

export const pasteAsPlainText: Command = (view) => {
  pasteAsPlain(view);
  return true;
};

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
  // Utility function to make retrieval much easier
  const sc = (name: EditorShortcutName) => {
    return getCustomShortcut(name, customShortcutMap);
  };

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

  const alignLeft = setAlignment("left");
  const alignCenter = setAlignment("center");
  const alignRight = setAlignment("right");
  return [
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
    { key: sc("table-swap-prev-row"), run: swapPrevRow },
    { key: "Alt-ArrowUp", run: customMoveLineUp },
    { key: "Alt-ArrowUp", run: moveLineUp },
    { key: sc("table-add-row-before"), run: addRowBefore },
    { key: "Alt-Shift-ArrowUp", run: copyLineUp },
    { key: "Shift-ArrowUp", run: selectToLineAbove },
    { key: "Shift-ArrowUp", run: selectLineUp, preventDefault: true },
    // Mac-only
    { mac: "Cmd-ArrowUp", run: cursorDocStart },
    { mac: "Cmd-Shift-ArrowUp", run: selectDocStart },
    { mac: "Ctrl-ArrowUp", run: cursorPageUp },
    { mac: "Ctrl-Shift-ArrowUp", run: selectPageUp },

    // Arrow Right
    { key: "ArrowRight", run: cursorCharRight, preventDefault: true },
    { key: sc("table-swap-next-col"), run: swapNextCol },
    // Per-pane session-history Forward takes the Alt-Arrow (Ctrl-Arrow on
    // macOS) default, so cursorSyntaxRight moves down to Mod-Alt-Arrow. The
    // command returns false in views without editor metadata (window/leaf
    // IDs), so non-main editors fall through to the next binding.
    { key: sc("nav-history-forward"), run: navigateHistoryForward, preventDefault: true },
    // A caret on no link leaves the key to the next binding.
    { key: sc("nav-follow-link"), run: followLinkAtCursor },
    { key: sc("nav-next-problem"), run: nextProblem, scope: "editor problems-panel" },
    { key: sc("nav-previous-problem"), run: previousProblem, scope: "editor problems-panel" },
    { key: "Mod-Alt-ArrowRight", run: cursorSyntaxRight },
    { key: sc("table-add-col-after"), run: addColAfter },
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
    { key: sc("table-swap-next-row"), run: swapNextRow },
    { key: "Alt-ArrowDown", run: customMoveLineDown },
    { key: "Alt-ArrowDown", run: moveLineDown },
    { key: "Shift-ArrowDown", run: selectToLineBelow },
    { key: "Shift-ArrowDown", run: selectLineDown, preventDefault: true },
    { key: sc("table-add-row-after"), run: addRowAfter },
    { key: "Alt-Shift-ArrowDown", run: copyLineDown },
    // Mac-only
    { mac: "Cmd-ArrowDown", run: cursorDocEnd },
    { mac: "Cmd-Shift-ArrowDown", run: selectDocEnd },
    { mac: "Ctrl-ArrowDown", run: cursorPageDown },
    { mac: "Ctrl-Shift-ArrowDown", run: selectPageDown },

    // Arrow Left
    { key: "ArrowLeft", run: cursorCharLeft, preventDefault: true },
    { key: sc("table-swap-prev-col"), run: swapPrevCol },
    // See the Forward binding above: cursorSyntaxLeft moves to Mod-Alt-Arrow.
    { key: sc("nav-history-back"), run: navigateHistoryBack, preventDefault: true },
    { key: "Mod-Alt-ArrowLeft", run: cursorSyntaxLeft },
    { key: "Shift-ArrowLeft", run: selectCharLeft, preventDefault: true },
    { key: sc("table-add-col-before"), run: addColBefore },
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
    { key: "Mod-Home", run: cursorDocStart },
    { key: "Shift-Home", run: selectLineBoundaryBackward, preventDefault: true },
    { key: "Mod-Shift-Home", run: selectDocStart },

    // End
    { key: "End", run: cursorLineBoundaryForward, preventDefault: true },
    { key: "Mod-End", run: cursorDocEnd },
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
    { key: sc("edit-paste-as-plain"), run: pasteAsPlainText },
    {
      key: sc("edit-copy-as-html"),
      run: (view) => {
        copyAsHTML(view);
        return true;
      },
    },
    { key: '"', run: handleQuote('"') },
    { key: "'", run: handleQuote("'") },

    { key: "Mod-a", run: selectAll },

    // Transformations keymap
    { key: sc("tr-zap-gremlins"), run: zapGremlins },
    { key: sc("tr-strip-duplicate-spaces"), run: stripDuplicateSpaces },
    { key: sc("tr-italics-to-quotes"), run: italicsToQuotes },
    {
      key: sc("tr-quotes-to-italics"),
      run: (view) => quotesToItalics(view.state.field(configField).italicFormatting)(view),
    },
    { key: sc("tr-remove-line-breaks"), run: removeLineBreaks },
    { key: sc("tr-straighten-quotes"), run: straightenQuotes },
    { key: sc("tr-quotes-to-magic"), run: curlQuotes },
    { key: sc("tr-ensure-double-quotes"), run: toDoubleQuotes },
    { key: sc("tr-double-quotes-to-single"), run: doubleQuotesToSingle },
    { key: sc("tr-single-quotes-to-double"), run: singleQuotesToDouble },
    { key: sc("tr-emdash-add-spaces"), run: addSpacesAroundEmdashes },
    { key: sc("tr-emdash-remove-spaces"), run: removeSpacesAroundEmdashes },
    // Resolve the locale when the command runs, not when the keymap is built:
    // subview keymaps are constructed outside the renderer, where window.config
    // does not exist, and Intl.Segmenter rejects the resulting locale.
    {
      key: sc("tr-sentence-case"),
      run: (view) => toSentenceCase(String(window.config.get("appLang")))(view),
    },
    {
      key: sc("tr-title-case"),
      run: (view) => toTitleCase(String(window.config.get("appLang")))(view),
    },

    { key: sc("autocomplete-invoke"), run: askForCompletions },
    { key: sc("autocomplete-accept"), run: acceptCompletion },

    { key: sc("md-bold"), run: applyBold },
    { key: sc("md-italic"), run: applyItalic },
    { key: sc("md-task-list"), run: applyTaskList },
    { key: sc("md-insert-link"), run: insertLink },
    { key: sc("md-highlight"), run: applyHighlight },
    { key: sc("md-insert-image"), run: insertImage },
    { key: sc("md-comment"), run: applyComment },
    { key: sc("md-insert-footnote"), run: addNewFootnote },
    // Format the whole document with flowmark (issue #26). Dispatches a pure
    // effect; the renderer runs the actual IPC format (electron stays out of
    // the editor core so browser test bundles resolve).
    { key: sc("md-format-document"), run: requestFormatDocument },

    // historyKeymap, but with our own keyboard shortcuts
    { key: "Mod-z", run: undo, preventDefault: true },
    { key: "Mod-Shift-z", run: redo, preventDefault: true },
    { key: sc("selection-undo"), run: undoSelection, preventDefault: true },
    { key: sc("selection-redo"), run: redoSelection, preventDefault: true },

    // searchKeymap
    { key: sc("search-find"), run: openSearchPanel, scope: "editor search-panel" },
    { key: sc("search-replace"), run: openReplacePanel, scope: "editor search-panel" },
    {
      key: sc("search-find-next"),
      run: findNext,
      scope: "editor search-panel",
      preventDefault: true,
    },
    {
      key: sc("search-find-previous"),
      run: findPrevious,
      scope: "editor search-panel",
      preventDefault: true,
    },
    { key: sc("search-select-matches"), run: selectSelectionMatches },
    { key: sc("search-go-to-line"), run: gotoLine },
    { key: sc("search-select-next"), run: selectNextOccurrence, preventDefault: true },

    // foldKeymap
    { key: sc("folding-fold-at-cursor"), run: foldCode },
    { key: sc("folding-unfold-at-cursor"), run: unfoldCode },
    { key: sc("folding-fold-all"), run: foldAll },
    { key: sc("folding-unfold-all"), run: unfoldAll },

    { key: sc("selection-line"), run: selectLine },
    { key: sc("selection-parent-syntax"), run: selectParentSyntax, preventDefault: true },

    { key: "Mod-[", run: indentLess },
    { key: "Mod-]", run: indentMore },
    { key: sc("selection-indent"), run: indentSelection },

    { key: "Shift-Mod-k", run: deleteLine },

    { key: "Shift-Mod-\\", run: cursorMatchingBracket },

    { key: sc("edit-toggle-comment"), run: toggleComment },
    { key: sc("edit-toggle-block-comment"), run: toggleBlockComment },

    { key: sc("misc-toggle-tab-focus"), run: toggleTabFocusMode },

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
    { key: sc("table-align-col-left"), run: alignLeft, preventDefault: true },
    { key: sc("table-align-col-center"), run: alignCenter, preventDefault: true },
    { key: sc("table-align-col-right"), run: alignRight, preventDefault: true },
    { key: sc("table-align"), run: (v) => alignTables(v, v.state.selection.main.head) },
  ];
}
