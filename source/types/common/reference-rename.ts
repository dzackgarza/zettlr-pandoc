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
