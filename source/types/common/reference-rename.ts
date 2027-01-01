import type { ReferenceRenameRejection } from "@dzack/pandoc-editor/references/compute-reference-edits";
import type { WorkspaceEditDocumentPreview } from "@dzack/pandoc-editor/references/workspace-edit-preview";

/**
 * The preview of a rename that the language server gives a window: each
 * changed line of each document before and after. The workspace service keeps
 * the edit under `id`, and 'commit-reference-rename' commits the edit of that
 * `id` only: a window commits the rename that the author saw, never an edit
 * of its own.
 */
export type IssuedReferenceRenamePreview =
  | {
      status: "ok";
      id: string;
      documents: WorkspaceEditDocumentPreview[];
      /** The LaTeX files that name the label and keep it, because their document gives it itself. */
      kept: string[];
    }
  | { status: "rejected"; reason: ReferenceRenameRejection };

/**
 * The wire outcome of ReferenceProvider's 'commit-rename' command.
 *
 * BOUNDARY SPLIT: the provider can only write CLOSED files itself (atomic
 * temp+rename in the file's own directory). Open buffers are applied by the
 * central document authority, which records collab updates for every renderer
 * pane and acknowledges every touched path before success is returned. A
 * conflict outcome means NOTHING was applied anywhere.
 */
export type CommitRenameOutcome =
  | {
      status: "applied";
      /** The step that the rename is in the undo histories of its documents. */
      id: string;
      /** Closed documents atomically rewritten on disk by the provider */
      closedFilesWritten: string[];
      /** Open documents whose authority updates were acknowledged */
      openBuffersUpdated: string[];
    }
  | {
      status: "conflict";
      conflict: {
        status: "conflict";
        documentPath: string;
        expectedSourceHash: string;
        actualSourceHash: string;
      };
    };

/**
 * What the undo or the redo of a rename did in the documents that the rename
 * changed. Like the undo of VS Code over several files, it leaves a document
 * whose text is not that of the rename any more, and names it. The document
 * whose editor did its own part is in neither list.
 */
export interface RenameStepOutcome {
  changed: string[];
  kept: string[];
}
