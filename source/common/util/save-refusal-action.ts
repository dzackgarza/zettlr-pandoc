/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The actions of a refused save
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A refused save leaves text that is not on disk. Each
 *                  message about a refused save offers each step that the
 *                  author can take: compare, overwrite or load the disk
 *                  version when another program changed the file, go to the
 *                  review when that froze one, or write the text to another
 *                  file when the text cannot reach the file of the
 *                  document.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import {
  compareWithDiskAction,
  loadFromDiskAction,
  overwriteOnDiskAction,
} from "@common/util/disk-version-actions";
import showToast, { type ToastAction } from "@common/util/show-toast";
import type { SaveRefusal, UnsavedDocument } from "@dts/common/documents";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { useWindowStateStore } from "source/pinia/window-state-store";

/**
 * The action that writes the text that the application holds of the
 * document at `filePath` to a file that the author chooses. The document
 * stays unsaved. A copy that fails is shown with its cause and with the
 * same action.
 */
export function saveCopyAction(filePath: string): ToastAction {
  const name = pathBasename(filePath);
  return {
    label: trans("Save a copy…"),
    onAction: () => {
      window.ipc
        .invoke("documents-provider", {
          command: "save-copy",
          payload: { path: filePath },
        })
        .then((copy: string | undefined) => {
          if (copy === undefined) {
            return; // The author chose no file.
          }
          showToast(
            trans("The text of %s is in %s. %s itself is not saved.", name, copy, name),
            "info",
            12000,
          );
        })
        .catch((err: unknown) => {
          showToast(
            trans(
              "Could not save a copy of %s: %s",
              name,
              err instanceof Error ? err.message : String(err),
            ),
            "error",
            12000,
            saveCopyAction(filePath),
          );
        });
    },
  };
}

/**
 * The action that opens the Annotations view. The view has the controls of
 * a review that a change of the file froze: reapply it, return it to its
 * agent, or discard it. A shown pane ends distraction-free mode, so the
 * view opens in that mode too.
 */
export function showReviewAction(): ToastAction {
  return {
    label: trans("Show the review"),
    onAction: () => {
      useWindowStateStore().setPaneVisible("window.sidebarVisible", true);
    },
  };
}

/**
 * The actions that a refused save of the document at `filePath` offers.
 * A save is refused as `disk-changed` when another program changed the file:
 * the author compares the two texts and says which one stays, as in VS Code.
 * Under a review (`disk-changed-under-review`) the disk version resolves it,
 * and so does a decision on the review. A copy takes the text out of a document whose file or review
 * cannot be written. The other refusals leave no text that only the
 * application holds.
 */
export function saveRefusalActions(filePath: string, refusal: SaveRefusal): ToastAction[] {
  switch (refusal.reason) {
    case "disk-changed":
      return [
        compareWithDiskAction(filePath),
        overwriteOnDiskAction(filePath),
        loadFromDiskAction(filePath),
      ];
    case "disk-changed-under-review":
      return [loadFromDiskAction(filePath), showReviewAction()];
    case "disk-unreadable":
    case "write-failed":
    case "review-not-persisted":
      return [saveCopyAction(filePath)];
    case "not-loaded":
    case "session-lost":
    case "saved-not-refreshed":
    case "discard-failed":
      return [];
  }
}

/**
 * One message for each open document that a workspace edit (Fix All, a
 * replace) changed and whose save was refused: the document holds the
 * change, and the message offers the actions of its refusal.
 */
export function showUnsavedDocuments(unsaved: UnsavedDocument[]): void {
  for (const { documentPath, refusal } of unsaved) {
    showToast(
      trans(
        "%s has the changes, but is not saved: %s",
        pathBasename(documentPath),
        refusal.message,
      ),
      "error",
      12000,
      ...saveRefusalActions(documentPath, refusal),
    );
  }
}
