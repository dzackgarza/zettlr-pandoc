/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Save of an open document from an end-to-end test
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A save request holds the edits of the editor that the
 *                  document authority has not confirmed. A test that puts its
 *                  document on disk (before a quit, before a read of the
 *                  file) has waited for the text already, so it saves as an
 *                  editor without such edits: at the version of the document.
 *                  The save of the author, with text just typed, goes through
 *                  File > Save (save-after-typing.spec.ts).
 *
 * END HEADER
 */

import type { Page } from "playwright";
import type { SaveFileResult } from "../../source/types/common/documents";

/** Saves the open document at `filePath` with the text that main holds. */
export async function saveDocument(page: Page, filePath: string): Promise<SaveFileResult> {
  return await page.evaluate(async (pathInPage) => {
    const { startVersion } = await window.ipc.invoke("documents-authority", {
      command: "get-document",
      payload: { filePath: pathInPage },
    });
    return await window.ipc.invoke("documents:save-file", {
      filePath: pathInPage,
      version: startVersion,
      updates: [],
    });
  }, filePath);
}
