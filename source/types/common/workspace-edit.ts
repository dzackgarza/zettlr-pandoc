/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace edit proposal
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An edit of several documents that the author sees before
 *                  a file changes: the edits, the hash of each document
 *                  they were made on, and each changed line before and
 *                  after. The main process sends a proposal to the window
 *                  that started the action; the window applies or
 *                  discards it.
 *
 * END HEADER
 */

import type { UnsavedDocument } from "@dts/common/documents";
import type { WorkspaceTextEdit } from "@dzack/pandoc-editor/references/types";
import type { WorkspaceEditDocumentPreview } from "@dzack/pandoc-editor/references/workspace-edit-preview";

/** The channel on which the main process sends a proposal to a window. */
export const WORKSPACE_EDIT_PROPOSAL_CHANNEL = "workspace-edit-proposal";

/** An edit of the workspace that waits for the author. */
export interface WorkspaceEditProposal {
  id: string;
  /** What the edit does, in a few words. */
  title: string;
  /** Why the edit is offered: the action of the author that caused it. */
  description: string;
  edits: WorkspaceTextEdit[];
  /** The hash of the text of each document that the edits were made on. */
  expectedSourceHashes: Record<string, string>;
  /** The documents in the order of the preview. */
  documents: WorkspaceEditDocumentPreview[];
}

/** The edits, and the hash of the text of each document that they were made on. */
export type WorkspaceEditPlan = Pick<WorkspaceEditProposal, "edits" | "expectedSourceHashes">;

/** A document changed after the edit was made: no document changed. */
export interface WorkspaceEditConflict {
  status: "conflict";
  documentPath: string;
  expectedSourceHash: string;
  actualSourceHash: string;
}

/** What an apply did. A failed write rejects; no document changed then. */
export type WorkspaceEditOutcome =
  | {
      status: "applied";
      /** The step that the edit is in the undo histories of its documents. */
      id: string;
      /** The files without an editor, which the transaction wrote. */
      closedFilesWritten: string[];
      /** The open documents whose authority acknowledged their part. */
      openBuffersUpdated: string[];
    }
  | WorkspaceEditConflict;

/** An applied edit whose open documents were saved. */
export interface SavedWorkspaceEdit {
  status: "applied";
  /** The step that the edit is in the undo histories of its documents. */
  id: string;
  documentsChanged: string[];
  /** The open documents that hold the edit but whose save was refused. */
  unsaved: UnsavedDocument[];
}

/**
 * What the undo or the redo of an edit did in the documents that it changed.
 * Like the undo of VS Code over several files, it leaves a document whose
 * text is not that of the edit any more, and names it. The document whose
 * editor did its own part is in neither list.
 */
export interface WorkspaceEditStepOutcome {
  changed: string[];
  kept: string[];
}
