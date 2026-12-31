/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        openDocumentTexts
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The texts of the open documents, for a request to the
 *                  workspace service, which reads each other document from
 *                  its file.
 *
 * END HEADER
 */

import type DocumentManager from "@providers/documents";

/** The text of each open Markdown document, by path. */
export function openDocumentTexts(
  documents: Pick<DocumentManager, "loadedDocuments" | "readMarkdownBufferContent">,
): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const { filePath } of documents.loadedDocuments) {
    const text = documents.readMarkdownBufferContent(filePath);
    if (text !== undefined) {
      texts[filePath] = text;
    }
  }
  return texts;
}
