/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The message about documents that an undo leaves as they are
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An undo or a redo of an edit of several documents changes
 *                  only the documents that still hold the text of the edit,
 *                  as in VS Code. This message names the others.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import showToast from "@common/util/show-toast";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";

/** Names the documents whose text changed after the edit, and which keep it. */
export function showKeptDocuments(documentPaths: string[]): void {
  if (documentPaths.length > 0) {
    showToast(
      trans(
        "These files changed after the edit and keep their text: %s",
        documentPaths.map((file) => pathBasename(file)).join(", "),
      ),
      "error",
    );
  }
}
