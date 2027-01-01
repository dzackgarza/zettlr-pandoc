/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        unsavedDocumentTexts
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The texts that only the document authority has, for a
 *                  request to the workspace service, which reads each other
 *                  document from its file.
 *
 * END HEADER
 */

import type { UnsavedTexts } from "@dts/common/documents";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import type DocumentManager from "@providers/documents";

/** The documents that are open, and their text if their file does not have it. */
export interface OpenDocumentTexts extends Pick<DocumentManager, "unsavedText"> {
  readonly loadedDocuments: ReadonlyArray<{ filePath: string }>;
}

/** The text of each open Markdown document that its file does not have. */
export function unsavedDocumentTexts(documents: OpenDocumentTexts): UnsavedTexts {
  const texts: UnsavedTexts = {};
  for (const { filePath } of documents.loadedDocuments) {
    const text = documents.unsavedText(filePath);
    if (text !== undefined && hasMarkdownExt(filePath)) {
      texts[filePath] = text;
    }
  }
  return texts;
}
