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
 *                  that the selection covers. Pandoc reads the blocks of the
 *                  selection with what they take from the rest of the
 *                  document (`document-excerpt.ts` of the workspace service).
 *
 * END HEADER
 */

import { type EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import { remoteErrorMessage } from "@common/util/ipc-rejection";
import showToast from "@common/util/show-toast";
import { documentOf } from "../plugins/editor-document";
import { languageDocument } from "../plugins/language-document";
import { configField } from "../util/configuration";
import { markedHtml } from "../util/copied-html";

/**
 * Copies the source of the selection, and then its HTML, as the HTML export of
 * the document has it, for an application that takes formatted text. The
 * clipboard has the source at once, as after every copy, and the HTML when
 * Pandoc has written it, unless another copy took its place.
 *
 * @param   {EditorView}  view  The view
 */
export function copyAsHTML(view: EditorView): void {
  const parts = view.state.selection.ranges.filter(({ empty }) => !empty);
  if (parts.length === 0) {
    return;
  }
  const source = parts.map(({ from, to }) => view.state.sliceDoc(from, to)).join("\n");
  Promise.all([
    window.ipc.invoke("application", { command: "copy-text", payload: source }),
    selectionHtml(view, parts),
  ])
    .then(async ([, html]) => {
      await window.ipc.invoke("application", {
        command: "add-html-of-copied-text",
        payload: { html, text: source },
      });
    })
    .catch((failure: Error) => {
      // The author pressed the key and the clipboard holds no HTML: say why.
      reportError("Copy as HTML failed", failure);
      showToast(trans("Copy as HTML failed: %s", remoteErrorMessage(failure)), "error", 12000);
    });
}

async function selectionHtml(
  view: EditorView,
  parts: ReadonlyArray<{ from: number; to: number }>,
): Promise<string> {
  const { path: filePath } = view.state.field(configField).metadata;
  // The editor of a table cell holds the whole document, and the places in
  // both are the same.
  const excerpt = await documentOf(view).state.facet(languageDocument)()?.excerpt(parts);
  if (excerpt === undefined) {
    throw new Error(trans("The document changed before it was read."));
  }
  const { text, numbering } = excerpt;
  const { html, base } = await window.ipc.invoke("application", {
    command: "get-document-html",
    payload: { filePath, excerpt: { text, numbering } },
  });
  const copied = markedHtml(html, base, excerpt.parts);
  if (copied === undefined) {
    throw new Error(trans("The HTML export shows nothing for the selection."));
  }
  return copied;
}
