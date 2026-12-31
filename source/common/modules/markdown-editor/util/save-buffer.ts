/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        saveBuffer
 * CVM-Role:        Utility Function
 * License:         GNU GPL v3
 *
 * Description:     Writes an editor buffer to disk through the document
 *                  authority. The request holds the edits of the buffer
 *                  that the authority has not confirmed.
 *
 * END HEADER
 */

import { getClientID } from "@codemirror/collab";
import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import { saveRefusalActions } from "@common/util/save-refusal-action";
import showToast from "@common/util/show-toast";
import type { SaveFileResult } from "@dts/common/documents";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { EditorDocument } from "../plugins/editor-document";
import { reloadStateEffect, unconfirmedEdits } from "../plugins/remote-doc";

/**
 * Saves the document at `filePath` and resolves with whether it is now on disk.
 *
 * A save is a push that also asks for the write. The request holds the edits
 * of the editor that the document authority in main has not confirmed; the
 * authority takes them and writes the file in one step. The file therefore
 * has the text that the author sees at the save, and the save waits for
 * nothing first.
 *
 * A refusal from the provider (an unresolved review, an external edit) is
 * shown on the closable toast, not in a main-process modal, which would block
 * the app until dismissed. The toast has the message of the refusal, which
 * names the cause, and the action that resolves the refusal when one exists.
 * A request that fails is shown with its error. When the authority has no
 * history for the edits any more, the editor loads the document again.
 *
 * @param   {EditorDocument}  document  The open document.
 * @param   {string}          filePath  The path of the document to save.
 *
 * @return  {Promise<boolean>}      Whether the save landed.
 */
export async function saveBuffer(document: EditorDocument, filePath: string): Promise<boolean> {
  const session = getClientID(document.state);
  let result: SaveFileResult;
  try {
    result = await window.ipc.invoke(
      "documents:save-file",
      unconfirmedEdits(document.state, filePath),
    );
  } catch (error) {
    reportError(`[saveBuffer] The save request for ${filePath} failed`, error);
    showToast(
      trans(
        'Could not save "%s": %s',
        pathBasename(filePath),
        error instanceof Error ? error.message : String(error),
      ),
      "error",
      12000,
    );
    return false;
  }
  if (result.ok) {
    return true;
  }
  const { refusal } = result;
  reportError(
    `[saveBuffer] Main refused to save ${filePath} (${refusal.reason}): ${refusal.message}`,
  );
  if (refusal.reason === "session-lost" && getClientID(document.state) === session) {
    document.dispatch({ effects: reloadStateEffect.of(true) });
  }
  showToast(refusal.message, "error", 12000, ...saveRefusalActions(filePath, refusal));
  return false;
}
