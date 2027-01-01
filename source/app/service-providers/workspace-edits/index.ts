/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceEditProvider class
 * CVM-Role:        Service Provider
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Applies each edit of several documents that an action of
 *                  the author causes (the rename of a reference label or a
 *                  tag, the link update after a move, Replace All, Fix All)
 *                  to the open documents and the closed files. Each is one
 *                  step of the undo history of each open document that it
 *                  names, and an undo of the step takes it back in all of
 *                  them. It also finishes an edit that a stop of the
 *                  application interrupted. The commands make the edits;
 *                  nothing else applies one.
 *
 * END HEADER
 */

import type { ChangeSet } from "@codemirror/state";
import { trans } from "@common/i18n-main";
import isErrnoException from "@common/util/is-errno-exception";
import { boundedChangesBetween } from "@common/util/text-changes";
import { recordUndoStep } from "@common/util/undo-steps";
import type { SaveFileResult, SharedStep, UnsavedDocument } from "@dts/common/documents";
import type {
  SavedWorkspaceEdit,
  WorkspaceEditConflict,
  WorkspaceEditOutcome,
  WorkspaceEditPlan,
  WorkspaceEditStepOutcome,
} from "@dts/common/workspace-edit";
import { hashDocumentSource } from "@dzack/pandoc-editor/references/source-hash";
import type { WorkspaceTextEdit } from "@dzack/pandoc-editor/references/types";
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
  saveUpdatedBuffers,
  type WorkspaceEditAuthority,
} from "./workspace-edit-transaction";

/** A document of a workspace edit, and whether its text has the edit at present. */
interface StepDocument extends EditedDocument {
  applied: boolean;
}

/** What one step changes, for the texts that the documents had when it was planned. */
interface PlannedStep {
  edits: WorkspaceTextEdit[];
  expectedSourceHashes: Record<string, string>;
  changed: StepDocument[];
  kept: string[];
}

/**
 * The document authority: the text of the open documents, the edits of a
 * transaction to them, their save, and the stored working texts that the
 * recovery of the journal restores.
 */
export type WorkspaceEditDocuments = WorkspaceEditAuthority &
  JournalRecoveryAuthority & { saveFile: (filePath: string) => Promise<SaveFileResult> };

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

export default class WorkspaceEditProvider extends ProviderContract {
  /** The documents of each edit that an undo can still reach, by the id of its step. */
  private readonly _edits = new Map<string, StepDocument[]>();
  /**
   * The last transaction: each one starts from the texts that the one before
   * it left, and the journal holds one at a time.
   */
  private _last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly _logger: LogProvider,
    private readonly _service: Pick<WorkspaceServiceProvider, "invoke">,
    private readonly _authority: WorkspaceEditDocuments,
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
        `[Workspace Edit Provider] Restored ${restored.length} document(s) from an interrupted workspace edit`,
        restored,
      );
    }
  }

  /** Has the workspace index read the files again: the next plan is made from its texts. */
  private async indexWrittenFiles(filePaths: string[]): Promise<void> {
    await this._service.invoke("workspace-index", {
      command: "files-changed",
      payload: filePaths,
    });
  }

  private async inTurn<T>(run: () => Promise<T>): Promise<T> {
    const outcome = this._last.then(run);
    this._last = outcome.catch(() => undefined);
    return await outcome;
  }

  /**
   * Applies an edit that the author saw to every open document and closed
   * file that it names, and leaves the open documents unsaved.
   *
   * The journaled workspace-edit transaction owns the whole sequence: it
   * compares each document named in `expectedSourceHashes` with its present
   * text before it changes anything (open buffers through the document
   * authority, closed files read from disk), refuses the whole edit on a
   * mismatch, and rolls every buffer and file back if a later step fails. The
   * edit is one step of the undo history of each open document that it names;
   * this method records its documents, so that an undo of the step takes the
   * edit back in all of them.
   */
  public async apply(plan: WorkspaceEditPlan): Promise<WorkspaceEditOutcome> {
    return await this.inTurn(async () => await this._apply(plan));
  }

  private async _apply(plan: WorkspaceEditPlan): Promise<WorkspaceEditOutcome> {
    const id = randomUUID();
    const result = await runWorkspaceEditTransaction(this._authority, this._journalDirectory, {
      edits: plan.edits,
      expectedSourceHashes: plan.expectedSourceHashes,
      step: { id, change: "apply", kind: "workspace-edit" },
    });
    if (result.status === "conflict") {
      return result;
    }
    recordUndoStep(
      this._edits,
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
   * Applies an edit, and then saves each open document that it changed, as
   * the Replace All of VS Code does. A refused save leaves the edit in its
   * buffer and is in `unsaved`.
   */
  public async applyAndSave(
    plan: WorkspaceEditPlan,
  ): Promise<SavedWorkspaceEdit | WorkspaceEditConflict> {
    const outcome = await this.apply(plan);
    if (outcome.status === "conflict") {
      return outcome;
    }
    const { id, openBuffersUpdated, closedFilesWritten } = outcome;
    return {
      status: "applied",
      id,
      documentsChanged: [...openBuffersUpdated, ...closedFilesWritten],
      unsaved: await saveUpdatedBuffers(
        async (documentPath) => await this._authority.saveFile(documentPath),
        openBuffersUpdated,
      ),
    };
  }

  /**
   * Takes an edit back in each document that has it, or makes it again in
   * each that does not.
   *
   * As in VS Code, one undo is for every file of the edit, and a file whose
   * text changed since stays as it is and is named. An open document keeps
   * what its author wrote since: the step changes only the places that still
   * hold the text of the edit.
   *
   * @param   {SharedStep}  step        The edit, and "undo" or "redo"
   * @param   {string}      editorPath  The document whose editor did its own part
   *                                    of the step already, from its history
   *
   * @return  {Promise<WorkspaceEditStepOutcome>}  The other documents
   */
  public async step(step: SharedStep, editorPath?: string): Promise<WorkspaceEditStepOutcome> {
    return await this.inTurn(async () => await this._step(step, editorPath));
  }

  private async _step(
    step: SharedStep,
    editorPath: string | undefined,
  ): Promise<WorkspaceEditStepOutcome> {
    const documents = this._edits.get(step.id);
    if (documents === undefined) {
      throw new Error(trans("The edit is no longer available. No file changed."));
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
      // A document of the edit can have no change: that of a label without a reference.
      return {
        changed: [...new Set(plan.edits.map((edit) => edit.documentPath))],
        kept: plan.kept,
      };
    }
  }

  /**
   * Takes an edit back that was saved in its documents, and saves them again.
   * A document that the step left as it is stays unsaved if it was.
   */
  public async undoAndSave(
    id: string,
  ): Promise<WorkspaceEditStepOutcome & { unsaved: UnsavedDocument[] }> {
    const outcome = await this.step({ id, change: "undo", kind: "workspace-edit" });
    const unsaved = await saveUpdatedBuffers(
      async (documentPath) => await this._authority.saveFile(documentPath),
      outcome.changed.filter(
        (documentPath) => this._authority.readBufferContent(documentPath) !== undefined,
      ),
    );
    return { ...outcome, unsaved };
  }

  /** The edits that give the documents the edit or take it from them, for their present texts. */
  private async _planStep(documents: StepDocument[], applied: boolean): Promise<PlannedStep> {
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
    this._logger.verbose("Workspace edit provider shutting down ...");
  }
}
