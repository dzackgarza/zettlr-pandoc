/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The handler of each registered editor command
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One table from the id of an editor command
 *                  (`common/commands/command-registry.ts`) to the function
 *                  that runs it. The keys, the menus and the launcher take
 *                  the function from here, so a command that has a key runs
 *                  from each of them, and the type refuses a command without
 *                  a function. The registry itself holds none, because the
 *                  main process reads it too.
 *
 * END HEADER
 */

import { acceptCompletion } from "@codemirror/autocomplete";
import {
  indentSelection,
  redoSelection,
  selectLine,
  selectParentSyntax,
  toggleBlockComment,
  toggleComment,
  toggleTabFocusMode,
  undoSelection,
} from "@codemirror/commands";
import {
  findNext,
  findPrevious,
  openSearchPanel,
  selectNextOccurrence,
  selectSelectionMatches,
} from "@codemirror/search";
import { type Command, type EditorView } from "@codemirror/view";
import { type EditorCommandId } from "@common/commands/command-registry";
import { foldAll, foldCode, unfoldAll, unfoldCode } from "@dzack/pandoc-editor/language";
import { askForCompletions } from "../autocomplete/completion-focus";
import { nextProblem, previousProblem } from "../diagnostics/problems-panel";
import { annotateSelection } from "../plugins/annotate-selection";
import { followLinkAtCursor } from "../plugins/click-listeners";
import { requestFormatDocument } from "../plugins/format-document-effect";
import { goToLine } from "../plugins/jump";
import { takeRenameOffer } from "../plugins/reference-rename-offer";
import { openReplacePanel } from "../search-panel";
import {
  addColAfter,
  addColBefore,
  swapNextCol,
  swapPrevCol,
} from "../table-editor/commands/columns";
import { addRowAfter, addRowBefore, swapNextRow, swapPrevRow } from "../table-editor/commands/rows";
import { alignTables, setAlignment } from "../table-editor/commands/tables";
import { configField } from "../util/configuration";
import { pasteAsPlain } from "../util/paste-as-plain";
import { navigateHistoryBack, navigateHistoryForward } from "../util/reference-navigation";
import { copyAsHTML } from "./copy-as-html";
import { addNewFootnote } from "./footnotes";
import {
  applyBold,
  applyComment,
  applyHighlight,
  applyItalic,
  applyTaskList,
  insertImage,
  insertLink,
} from "./markdown";
import { addSpacesAroundEmdashes } from "./transforms/add-spaces-around-emdashes";
import { curlQuotes } from "./transforms/curl-quotes";
import { doubleQuotesToSingle } from "./transforms/double-quotes-to-single-quotes";
import { italicsToQuotes } from "./transforms/italics-to-quotes";
import { quotesToItalics } from "./transforms/quotes-to-italics";
import { removeLineBreaks } from "./transforms/remove-line-breaks";
import { removeSpacesAroundEmdashes } from "./transforms/remove-spaces-around-emdashes";
import { singleQuotesToDouble } from "./transforms/single-quotes-to-double-quotes";
import { straightenQuotes } from "./transforms/straighten-quotes";
import { stripDuplicateSpaces } from "./transforms/strip-duplicate-spaces";
import { toDoubleQuotes } from "./transforms/to-double-quotes";
import { toSentenceCase } from "./transforms/to-sentence-case";
import { toTitleCase } from "./transforms/to-title-case";
import { zapGremlins } from "./transforms/zap-gremlins";

export const pasteAsPlainText: Command = (view) => {
  pasteAsPlain(view);
  return true;
};

const makeTable = (): Record<EditorCommandId, Command> => ({
  "table-swap-prev-row": swapPrevRow,
  "table-add-row-before": addRowBefore,
  "table-swap-next-col": swapNextCol,
  "nav-history-forward": navigateHistoryForward,
  "nav-follow-link": followLinkAtCursor,
  "nav-next-problem": nextProblem,
  "nav-previous-problem": previousProblem,
  "table-add-col-after": addColAfter,
  "table-swap-next-row": swapNextRow,
  "table-add-row-after": addRowAfter,
  "table-swap-prev-col": swapPrevCol,
  "nav-history-back": navigateHistoryBack,
  "table-add-col-before": addColBefore,
  "edit-paste-as-plain": pasteAsPlainText,
  "tr-zap-gremlins": zapGremlins,
  "tr-strip-duplicate-spaces": stripDuplicateSpaces,
  "tr-italics-to-quotes": italicsToQuotes,
  "tr-remove-line-breaks": removeLineBreaks,
  "tr-straighten-quotes": straightenQuotes,
  "tr-quotes-to-magic": curlQuotes,
  "tr-ensure-double-quotes": toDoubleQuotes,
  "tr-double-quotes-to-single": doubleQuotesToSingle,
  "tr-single-quotes-to-double": singleQuotesToDouble,
  "tr-emdash-add-spaces": addSpacesAroundEmdashes,
  "tr-emdash-remove-spaces": removeSpacesAroundEmdashes,
  "autocomplete-invoke": askForCompletions,
  "autocomplete-accept": acceptCompletion,
  "md-bold": applyBold,
  "md-italic": applyItalic,
  "md-task-list": applyTaskList,
  "md-insert-link": insertLink,
  "md-highlight": applyHighlight,
  "md-insert-image": insertImage,
  "md-comment": applyComment,
  "md-insert-footnote": addNewFootnote,
  "md-format-document": requestFormatDocument,
  "md-rename-label-everywhere": takeRenameOffer,
  "selection-undo": undoSelection,
  "selection-redo": redoSelection,
  "search-find": openSearchPanel,
  "search-replace": openReplacePanel,
  "search-select-matches": selectSelectionMatches,
  "search-go-to-line": goToLine,
  "search-select-next": selectNextOccurrence,
  "folding-fold-at-cursor": foldCode,
  "folding-unfold-at-cursor": unfoldCode,
  "folding-fold-all": foldAll,
  "folding-unfold-all": unfoldAll,
  "selection-line": selectLine,
  "selection-parent-syntax": selectParentSyntax,
  "selection-indent": indentSelection,
  "edit-toggle-comment": toggleComment,
  "edit-toggle-block-comment": toggleBlockComment,
  "misc-toggle-tab-focus": toggleTabFocusMode,
  "table-align-col-left": setAlignment("left"),
  "table-align-col-center": setAlignment("center"),
  "table-align-col-right": setAlignment("right"),
  "search-find-next": findNext,
  "search-find-previous": findPrevious,
  "annotate-selection": annotateSelection,
  "edit-copy-as-html": (view) => {
    copyAsHTML(view);
    return true;
  },
  "tr-quotes-to-italics": (view) =>
    quotesToItalics(view.state.field(configField).italicFormatting)(view),
  // The locale is read when the command runs: the table is also made where
  // window.config does not exist.
  "tr-sentence-case": (view) => toSentenceCase(String(window.config.get("appLang")))(view),
  "tr-title-case": (view) => toTitleCase(String(window.config.get("appLang")))(view),
  "table-align": (view) => alignTables(view, view.state.selection.main.head),
});

let table: Record<EditorCommandId, Command> | undefined;

/**
 * The function that runs an editor command. The table is made at the first
 * question: the modules of the commands and of the tables import each other.
 */
export function editorCommand(id: EditorCommandId): Command {
  table ??= makeTable();
  return table[id];
}

/** Runs an editor command on `view`; false when it has nothing to do there. */
export function runRegisteredEditorCommand(id: EditorCommandId, view: EditorView): boolean {
  return editorCommand(id)(view);
}
