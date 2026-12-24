import type { ReferenceRenamePreview } from "@dzack/pandoc-editor/references/compute-reference-edits";

/**
 * The preview that the command 'preview-reference-rename' gives a window.
 * The main process keeps the edit of an accepted preview under `id`, and
 * 'commit-reference-rename' commits that edit for that `id` only: a window
 * commits the rename that the author saw, never an edit of its own.
 */
export type IssuedReferenceRenamePreview =
  | (Extract<ReferenceRenamePreview, { status: "ok" }> & { id: string })
  | Extract<ReferenceRenamePreview, { status: "rejected" }>;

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
 * The wire outcome of ReferenceProvider's 'undo-rename' command. The undo
 * record is one-shot: a successful undo consumes it ('no-pending-undo'
 * afterwards); a conflicted undo leaves it pending. The same
 * open-buffer/closed-file boundary split as CommitRenameOutcome applies.
 */
export type UndoRenameOutcome =
  | {
      status: "applied";
      closedFilesWritten: string[];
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
    }
  | { status: "no-pending-undo" };
