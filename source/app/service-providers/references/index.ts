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

import type { ChangeSet } from "@codemirror/state";
import { trans } from "@common/i18n-main";
import isErrnoException from "@common/util/is-errno-exception";
import { boundedChangesBetween } from "@common/util/text-changes";
import type { WorkspaceEditStep } from "@dts/common/documents";
import type { CommitRenameOutcome, RenameStepOutcome } from "@dts/common/reference-rename";
import { hashDocumentSource } from "@dzack/pandoc-editor/references/source-hash";
import type {
  WorkspaceReferenceEdit,
  WorkspaceTextEdit,
} from "@dzack/pandoc-editor/references/types";
import type LogProvider from "@providers/log";
import { randomUUID } from "crypto";
import { readFile } from "fs/promises";
import { decodeFile } from "../fsal/util/file-format";
import ProviderContract from "../provider-contract";
import type WorkspaceServiceProvider from "../workspace-service";
import {
  changeSetOf,
  type EditedDocument,
  inverseChanges,
  type JournalRecoveryAuthority,
  recoverWorkspaceEditJournal,
  runWorkspaceEditTransaction,
  type WorkspaceEditAuthority,
} from "./workspace-edit-transaction";

/** A document of a rename, and whether its text has the rename at present. */
interface RenamedDocument extends EditedDocument {
  applied: boolean;
}

/** What one step changes, for the texts that the documents had when it was planned. */
interface PlannedStep {
  edits: WorkspaceTextEdit[];
  expectedSourceHashes: Record<string, string>;
  changed: RenamedDocument[];
  kept: string[];
}

/**
 * The document authority: the text of the open documents, the edits of a
 * transaction to them, and the stored working texts that the recovery of the
 * journal restores.
 */
export type ReferenceDocumentAuthority = WorkspaceEditAuthority & JournalRecoveryAuthority;

/** The text of a file that no editor holds; undefined when the file is gone. */
async function closedText(filePath: string): Promise<string | undefined> {
  try {
    return decodeFile(await readFile(filePath)).text;
  } catch (error) {
    if (isErrnoException(error) && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

/**
 * The edits of `changes`, which are for the text `before`, in the text that
 * the document has now. Undefined when one of their places does not hold its
 * text any more: a document takes the whole step or none of it.
 */
function editsThatFit(
  documentPath: string,
  before: string,
  changes: ChangeSet,
  current: string,
): WorkspaceTextEdit[] | undefined {
  const since = boundedChangesBetween(before, current);
  const edits: WorkspaceTextEdit[] = [];
  let fits = true;
  changes.iterChanges((from, to, _fromNew, _toNew, inserted) => {
    const range = { from: since.mapPos(from, 1), to: since.mapPos(to, -1) };
    fits &&= current.slice(range.from, range.to) === before.slice(from, to);
    edits.push({ documentPath, range, insert: inserted.toString() });
  });
  return fits ? edits : undefined;
}

export default class ReferenceProvider extends ProviderContract {
  /** The documents of each rename of this session, by the id of its step. */
  private readonly _renames = new Map<string, RenamedDocument[]>();
  /** The last undo or redo: each one starts from the texts that the one before it left. */
  private _lastStep: Promise<unknown> = Promise.resolve();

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
   * later step fails. The rename is one step of the undo history of each open
   * document that the edit names; this method records its documents, so that
   * an undo of the step takes the rename back in all of them.
   *
   * @param   {WorkspaceReferenceEdit}        edit  The previewed edit to apply
   *
   * @return  {Promise<CommitRenameOutcome>}        The typed commit outcome
   */
  public async commitRename(edit: WorkspaceReferenceEdit): Promise<CommitRenameOutcome> {
    const id = randomUUID();
    const result = await runWorkspaceEditTransaction(this._authority, this._journalDirectory, {
      edits: edit.edits,
      expectedSourceHashes: edit.expectedSourceHashes,
      step: { id, change: "apply" },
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

    this._renames.set(
      id,
      result.documents.map((document) => ({ ...document, applied: true })),
    );

    await this.indexWrittenFiles(result.closedFilesWritten);

    return {
      status: "applied",
      id,
      closedFilesWritten: result.closedFilesWritten,
      openBuffersUpdated: result.openBuffersUpdated,
    };
  }

  /**
   * Takes a rename back in each document that has it, or makes it again in
   * each that does not.
   *
   * As in VS Code, one undo is for every file of the edit, and a file whose
   * text changed since stays as it is and is named. An open document keeps
   * what its author wrote since: the step changes only the places that still
   * hold the text of the rename.
   *
   * @param   {WorkspaceEditStep}  step        The rename, and "undo" or "redo"
   * @param   {string}             editorPath  The document whose editor did its own part
   *                                           of the step already, from its history
   *
   * @return  {Promise<RenameStepOutcome>}     The other documents
   */
  public async stepRename(
    step: WorkspaceEditStep,
    editorPath?: string,
  ): Promise<RenameStepOutcome> {
    const outcome = this._lastStep.then(async () => await this._stepRename(step, editorPath));
    this._lastStep = outcome.catch(() => undefined);
    return await outcome;
  }

  private async _stepRename(
    step: WorkspaceEditStep,
    editorPath: string | undefined,
  ): Promise<RenameStepOutcome> {
    const documents = this._renames.get(step.id);
    if (documents === undefined) {
      throw new Error(trans("The rename is no longer available. No file changed."));
    }
    const applied = step.change !== "undo";
    for (const document of documents) {
      if (document.documentPath === editorPath) {
        document.applied = applied;
      }
    }

    // A document that changes between the plan and the transaction refuses
    // the whole of it, and the next plan starts from its new text.
    for (;;) {
      const plan = await this._planStep(documents, applied);
      if (plan.changed.length === 0) {
        return { changed: [], kept: plan.kept };
      }
      const result = await runWorkspaceEditTransaction(this._authority, this._journalDirectory, {
        edits: plan.edits,
        expectedSourceHashes: plan.expectedSourceHashes,
        step,
      });
      if (result.status === "conflict") {
        continue;
      }
      for (const document of plan.changed) {
        document.applied = applied;
      }
      await this.indexWrittenFiles(result.closedFilesWritten);
      // The document of the label can have no reference to it.
      return {
        changed: [...new Set(plan.edits.map((edit) => edit.documentPath))],
        kept: plan.kept,
      };
    }
  }

  /** The edits that give the documents the rename or take it from them, for their present texts. */
  private async _planStep(documents: RenamedDocument[], applied: boolean): Promise<PlannedStep> {
    const plan: PlannedStep = { edits: [], expectedSourceHashes: {}, changed: [], kept: [] };
    for (const document of documents) {
      if (document.applied === applied) {
        continue;
      }
      const { documentPath, original, target } = document;
      const before = applied ? original : target;
      const open = this._authority.readBufferContent(documentPath);
      const current = open ?? (await closedText(documentPath));
      if (current === (applied ? target : original)) {
        // It was closed without a save, was changed by hand, or holds no
        // reference. In the history of an open document the step is still there.
        if (open === undefined) {
          document.applied = applied;
        } else {
          plan.expectedSourceHashes[documentPath] = hashDocumentSource(open);
          plan.changed.push(document);
        }
        continue;
      }
      const changes = applied ? changeSetOf(original, document.edits) : inverseChanges(document);
      const edits =
        current === undefined || (open === undefined && current !== before)
          ? undefined
          : editsThatFit(documentPath, before, changes, current);
      if (current === undefined || edits === undefined) {
        plan.kept.push(documentPath);
        continue;
      }
      plan.edits.push(...edits);
      plan.expectedSourceHashes[documentPath] = hashDocumentSource(current);
      plan.changed.push(document);
    }
    return plan;
  }

  public async shutdown(): Promise<void> {
    this._logger.verbose("Reference provider shutting down ...");
  }
}
