/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Copy as HTML
 * CVM-Role:        Command
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The selection as HTML, for a program that takes formatted
 *                  text. It is the part of the HTML export of the document
 *                  that the selection covers (`../util/copied-html.ts`).
 *
 * END HEADER
 */

import { ensureSyntaxTree } from "@codemirror/language";
import { type EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import { remoteErrorMessage } from "@common/util/ipc-rejection";
import showToast from "@common/util/show-toast";
import { documentOf } from "../plugins/editor-document";
import { configField } from "../util/configuration";
import { markedHtml, markParts } from "../util/copied-html";

/**
 * Copies the selection as HTML, as the HTML export of the document has it, and
 * as its source for an application that takes plain text. The clipboard takes
 * the HTML when Pandoc has written it.
 *
 * @param   {EditorView}  view  The view
 */
export function copyAsHTML(view: EditorView): void {
  const { path: filePath } = view.state.field(configField).metadata;
  const parts = view.state.selection.ranges.filter(({ empty }) => !empty);
  if (parts.length === 0) {
    return;
  }
  const source = parts.map(({ from, to }) => view.state.sliceDoc(from, to)).join("\n");

  // The editor of a table cell holds the whole document, in which the document
  // has the syntax tree.
  const { state } = documentOf(view);
  const text = state.doc.toString();
  const tree = ensureSyntaxTree(state, text.length, Number.POSITIVE_INFINITY)!;
  const marked = markParts(text, tree, parts);

  window.ipc
    .invoke("application", {
      command: "get-document-html",
      payload: { filePath, text: marked.text },
    })
    .then(async ({ html, base }) => {
      const copied = markedHtml(html, base, marked.parts);
      if (copied === undefined) {
        throw new Error(trans("The HTML export shows nothing for the selection."));
      }
      await window.ipc.invoke("application", {
        command: "copy-html",
        payload: { html: copied, text: source },
      });
    })
    .catch((failure: Error) => {
      // The author pressed the key and the clipboard holds nothing new: say why.
      reportError("Copy as HTML failed", failure);
      showToast(trans("Copy as HTML failed: %s", remoteErrorMessage(failure)), "error", 12000);
    });
}
