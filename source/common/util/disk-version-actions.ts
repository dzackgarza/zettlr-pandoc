/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The actions on a document whose file has another text
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A document whose file changed on disk keeps its editor
 *                  text until the author decides. Each message about that
 *                  state, the bar over the document and the comparison of
 *                  the two texts offer the same actions, which are those of
 *                  VS Code: compare, overwrite, and take the disk version.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { windowEdits } from "@common/modules/markdown-editor/plugins/remote-doc";
import { showSaveRefusal } from "@common/util/save-refusal-action";
import showToast, { type ToastAction } from "@common/util/show-toast";
import type { SaveFileResult } from "@dts/common/documents";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { useWindowStateStore } from "source/pinia/window-state-store";

function showFailure(message: string, filePath: string, err: unknown): void {
  const cause = err instanceof Error ? err.message : String(err);
  showToast(trans(message, pathBasename(filePath), cause), "error", 12000);
}

/**
 * The action that replaces the editor text of the document at `filePath`
 * with the text of its file. A failure is shown with its cause.
 */
export function loadFromDiskAction(filePath: string): ToastAction {
  return {
    label: trans("Load from disk"),
    onAction: () => {
      window.ipc
        .invoke("documents-provider", {
          command: "load-from-disk",
          payload: { path: filePath, edits: windowEdits(filePath) },
        })
        .catch((err: unknown) => {
          showFailure("Could not load %s from disk: %s", filePath, err);
        });
    },
  };
}

/** The action that writes the editor text over the text that the file has. */
export function overwriteOnDiskAction(filePath: string): ToastAction {
  return {
    label: trans("Overwrite"),
    onAction: () => {
      window.ipc
        .invoke("documents-provider", {
          command: "overwrite-disk-version",
          payload: { path: filePath, edits: windowEdits(filePath) },
        })
        .then((result: SaveFileResult) => {
          if (!result.ok) {
            showSaveRefusal(filePath, result.refusal.message, result.refusal);
          }
        })
        .catch((err: unknown) => {
          showFailure("Could not save %s: %s", filePath, err);
        });
    },
  };
}

/** The action that shows what differs between the file and the editor text. */
export function compareWithDiskAction(filePath: string): ToastAction {
  return {
    label: trans("Compare"),
    onAction: () => {
      window.ipc
        .invoke("documents-provider", {
          command: "compare-with-disk",
          payload: { path: filePath, edits: windowEdits(filePath) },
        })
        .then((texts: { disk: string; editor: string }) => {
          useWindowStateStore().diskComparison = { filePath, ...texts };
        })
        .catch((err: unknown) => {
          showFailure("Could not compare %s with its file: %s", filePath, err);
        });
    },
  };
}

/**
 * The action that gives the file of the document at `filePath` the encoding
 * UTF-8, with the editor text in it.
 */
export function saveAsUtf8Action(filePath: string): ToastAction {
  return {
    label: trans("Save as UTF-8"),
    onAction: () => {
      window.ipc
        .invoke("documents-provider", {
          command: "save-as-utf-8",
          payload: { path: filePath, edits: windowEdits(filePath) },
        })
        .then((result: SaveFileResult) => {
          if (!result.ok) {
            showSaveRefusal(filePath, result.refusal.message, result.refusal);
          }
        })
        .catch((err: unknown) => {
          showFailure("Could not save %s: %s", filePath, err);
        });
    },
  };
}
