/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReferenceProvider class
 * CVM-Role:        Service Provider
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Applies the rename of a reference label and its undo to
 *                  the open documents and the closed files, and finishes a
 *                  workspace edit that a stop of the application interrupted.
 *                  The labels of the workspace and the preview of a rename
 *                  belong to the workspace service.
 *
 * END HEADER
 */

import type { CommitRenameOutcome, UndoRenameOutcome } from "@dts/common/reference-rename";
import type {
  WorkspaceReferenceEdit,
  WorkspaceTextEdit,
} from "@dzack/pandoc-editor/references/types";
import type LogProvider from "@providers/log";
import ProviderContract from "../provider-contract";
import type WorkspaceServiceProvider from "../workspace-service";
import {
  type JournalRecoveryAuthority,
  recoverWorkspaceEditJournal,
  runWorkspaceEditTransaction,
  type WorkspaceEditAuthority,
} from "./workspace-edit-transaction";

/**
 * The one-shot pending workspace undo recorded by an applied commitRename().
 */
interface PendingUndo {
  /** The inverse edits, expressed in post-commit coordinates */
  edits: WorkspaceTextEdit[];
  /** Every fenced documentPath, in the committed edit's fence order */
  documentPaths: string[];
  /**
   * Expected post-commit sourceHash per documentPath. Closed files fence on
   * the just-written disk content; open buffers fence on the post-commit
   * content acknowledged by the authority after it applies the committed
   * edits (issue #53), so a user edit between commit and undo changes the
   * hash and surfaces as a conflict.
   */
  expectedSourceHashes: Record<string, string>;
}

/**
 * The document authority: the text of the open documents, the edits of a
 * transaction to them, and the stored working texts that the recovery of the
 * journal restores.
 */
export type ReferenceDocumentAuthority = WorkspaceEditAuthority & JournalRecoveryAuthority;

export default class ReferenceProvider extends ProviderContract {
  /** The undo of the last rename that was committed, until it is applied. */
  private _pendingUndo: PendingUndo | undefined;

  constructor(
    private readonly _logger: LogProvider,
    private readonly _service: Pick<WorkspaceServiceProvider, "invoke">,
    private readonly _authority: ReferenceDocumentAuthority,
    /** Application data directory holding the workspace-edit journal */
    private readonly _journalDirectory: string,
  ) {
    super();
  }

  /**
   * Finishes a workspace edit that a crash interrupted, before the app reads
   * a workspace that is half written.
   */
  public async boot(): Promise<void> {
    const restored = await recoverWorkspaceEditJournal(this._journalDirectory, this._authority);
    if (restored.length > 0) {
      this._logger.warning(
        `[Reference Provider] Restored ${restored.length} document(s) from an interrupted workspace edit`,
        restored,
      );
    }
  }

  /** Has the workspace index read the files again, so that the next rename finds the new labels. */
  private async indexWrittenFiles(filePaths: string[]): Promise<void> {
    await this._service.invoke("workspace-index", {
      command: "files-changed",
      payload: filePaths,
    });
  }

  /**
   * Applies a previewed rename to every open document and closed file that it
   * names.
   *
   * The journaled workspace-edit transaction owns the whole sequence: it
   * re-verifies EVERY document named in edit.expectedSourceHashes against
   * current reality before touching anything (open buffers through the
   * document authority, closed files re-read from disk), aborts the ENTIRE
   * operation on any mismatch, and rolls every buffer and file back if a
   * later step fails. This method only records the one-shot inverse as the
   * pending workspace undo, fenced on the transaction's resulting hashes.
   *
   * @param   {WorkspaceReferenceEdit}        edit  The previewed edit to apply
   *
   * @return  {Promise<CommitRenameOutcome>}        The typed commit outcome
   */
  public async commitRename(edit: WorkspaceReferenceEdit): Promise<CommitRenameOutcome> {
    const result = await runWorkspaceEditTransaction(this._authority, this._journalDirectory, {
      edits: edit.edits,
      expectedSourceHashes: edit.expectedSourceHashes,
    });

    if (result.status === "conflict") {
      return {
        status: "conflict",
        conflict: {
          status: "conflict",
          documentPath: result.documentPath,
          expectedSourceHash: result.expectedSourceHash,
          actualSourceHash: result.actualSourceHash,
        },
      };
    }

    this._pendingUndo = {
      edits: edit.undo,
      documentPaths: Object.keys(edit.expectedSourceHashes),
      expectedSourceHashes: result.resultingHashes,
    };

    await this.indexWrittenFiles(result.closedFilesWritten);

    return {
      status: "applied",
      closedFilesWritten: result.closedFilesWritten,
      openBuffersUpdated: result.openBuffersUpdated,
    };
  }

  /**
   * Applies the pending one-shot workspace undo recorded by the last applied
   * commitRename(), through the same journaled transaction the commit used.
   *
   * The undo is hash-fenced exactly like the commit — against the post-commit
   * content of every touched document — and ANY mismatch aborts the whole
   * undo with a structured conflict, leaving the pending undo record intact
   * for a retry. An applied undo CONSUMES the record: a subsequent
   * undoRename() reports 'no-pending-undo'.
   *
   * @return  {Promise<UndoRenameOutcome>}  The typed undo outcome
   */
  public async undoRename(): Promise<UndoRenameOutcome> {
    const pending = this._pendingUndo;
    if (pending === undefined) {
      return { status: "no-pending-undo" };
    }

    const result = await runWorkspaceEditTransaction(this._authority, this._journalDirectory, {
      edits: pending.edits,
      expectedSourceHashes: pending.expectedSourceHashes,
    });

    if (result.status === "conflict") {
      return {
        status: "conflict",
        conflict: {
          status: "conflict",
          documentPath: result.documentPath,
          expectedSourceHash: result.expectedSourceHash,
          actualSourceHash: result.actualSourceHash,
        },
      };
    }

    // One-shot: the applied undo consumes the record.
    this._pendingUndo = undefined;

    await this.indexWrittenFiles(result.closedFilesWritten);

    return {
      status: "applied",
      closedFilesWritten: result.closedFilesWritten,
      openBuffersUpdated: result.openBuffersUpdated,
    };
  }

  public async shutdown(): Promise<void> {
    this._logger.verbose("Reference provider shutting down ...");
  }
}
