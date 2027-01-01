/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CollaborationApplicationService
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one owner of a document's collaboration transactions:
 *                  its review and its annotations together. Every mutation —
 *                  from the HTTP API, from renderer IPC, from the editor's
 *                  own authority updates — runs here, under one per-document
 *                  lock, in one order: read, prepare, PERSIST, commit,
 *                  emit, broadcast.
 *
 *                  The persist step is what the rest of the ordering exists
 *                  for. A sidecar write that fails leaves the committed
 *                  review, the committed annotations, the document buffer,
 *                  the event bus and every pane exactly as they were, and
 *                  the caller is told PERSISTENCE_FAILED. An acknowledged
 *                  mutation is therefore a mutation already on disk — the
 *                  property that makes a crash between two operations
 *                  recoverable, and invariant I2 in one sentence.
 *
 *                  ONE sidecar carries both halves, so ONE write commits
 *                  both. That is why a proposal and the annotations it
 *                  addresses cannot land apart (a linked submission is one
 *                  write), and why a review mutation cannot drop a
 *                  document's annotations (the write names both halves and
 *                  neither has a default). The two halves keep separate
 *                  generations: a proposal does not invalidate a decision
 *                  the owner formed by reading the annotations panel, and an
 *                  annotation reply does not invalidate an adjudication.
 *
 *                  A document with neither half has a sidecar while its text
 *                  is unsaved. That is its backup: a process that ends
 *                  without a save or a discard leaves it, and the next load
 *                  gives the text back (see `applyWorkingTextEditLocked`).
 *
 *                  Nothing here decides anything. What a mutation MEANS is
 *                  review-transitions.ts and annotation-transitions.ts,
 *                  which are pure; what it is allowed to do to a document is
 *                  the authority interface below, which DocumentManager
 *                  implements. This module only orders those two against a
 *                  lock and a filesystem.
 *
 * END HEADER
 */

import { type ChangeSet, Text } from "@codemirror/state";
import { recordUndoStep } from "@common/util/undo-steps";
import type {
  AgentErrorCode,
  AgentEvent,
  AgentEventType,
  SubmitProposalResponse,
} from "@dts/common/agent-api";
import type { SerializedUpdate, SharedStep } from "@dts/common/documents";
import type { ActiveReviewState } from "@dts/common/review-domain";
import type {
  AnnotationActor,
  AnnotationMessage,
  AnnotationSet,
  TextAnnotation,
} from "@dzack/pandoc-editor/types/annotation-domain";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { Mutex } from "async-mutex";
import { randomUUID } from "crypto";
import { AnnotationDomainValidationError } from "./annotation-domain-validation";
import {
  type AnnotationMutationPlan,
  type AnnotationTransitionError,
  emptyAnnotationSet,
  prepareAnnotationBulkResolution,
  prepareAnnotationCreation,
  prepareAnnotationDeletion,
  prepareAnnotationMappingThroughOwnerEdit,
  prepareAnnotationMessage,
  prepareAnnotationOrphaning,
  prepareAnnotationProposalLinkage,
  prepareAnnotationReattachment,
  prepareAnnotationReopen,
  prepareAnnotationResolution,
  prepareAnnotationResolvedCleanup,
  settleProposalActions,
} from "./annotation-transitions";
import type { CollaborationSidecarData } from "./collaboration-sidecar-schema";
import {
  type CollaborationInventory,
  CollaborationStore,
  holdsRecords,
  holdsUnsavedText,
} from "./collaboration-store";
import {
  collaborationSidecar,
  normalizeText,
  proposalRequestFingerprint,
  type ReviewBearingSidecar,
  ReviewDiffStore,
  type ReviewDiffStore as ReviewDiffStoreType,
  type ReviewStatus,
  reviewFromSidecar,
} from "./review-diff-store";
import {
  type AcceptAllChunksResponse,
  type AddReviewCommentResponse,
  type AgentEventDraft,
  type ChunkCommentResponse,
  type ChunkDecision,
  type ChunkDecisionResponse,
  type ClaimInput,
  type ClearReviewResponse,
  type DiscardReviewResponse,
  freezeReview,
  INVALIDATED_REVIEW_MESSAGE,
  isTransitionError,
  type ProposalNotFound,
  type ProposalRefusal,
  prepareAcceptAll,
  prepareChunkComment,
  prepareChunkDecision,
  prepareClear,
  prepareProposalSubmission,
  prepareReapply,
  prepareRetraction,
  prepareReviewComment,
  RETURNED_REVIEW_COMMENT,
  type ReapplyReviewResponse,
  type RetractProposalResponse,
  type ReviewMutationPlan,
  reviewAfterOwnerEdit,
} from "./review-transitions";
import {
  type StepRecord,
  type StepState,
  stateAfterOwnerEdit,
  stateAfterStep,
} from "./shared-step-state";

// ============================================================================
// The authority seam
// ============================================================================

/**
 * A document mutation computed but not yet applied. Everything a synchronous,
 * non-throwing commit needs is in here: serialization (which can throw on a
 * change shape it does not recognize) happens while preparing, so the commit
 * that follows a successful sidecar write cannot fail halfway and consume a
 * version number with no update for peers to pull.
 *
 * `change` is undefined when the candidate text already equals the live text,
 * as for a comment. A step of the undo history always has a change, which is
 * empty for a step that moves no bytes, such as Accept.
 */
export interface PreparedDocumentMutation {
  documentId: string;
  documentPath: string;
  change:
    | {
        changes: ChangeSet;
        update: SerializedUpdate;
        nextText: Text;
        nextVersion: number;
      }
    | undefined;
}

/** What this service is allowed to ask of the document authority. */
export interface CollaborationDocumentAuthority {
  resolveDocumentPath: (documentId: string) => string | undefined;

  isDocumentOpen: (documentPath: string) => boolean;

  acquireDocument: (documentId: string) => Promise<{
    documentId: string;
    documentPath: string;
    wasAlreadyLoaded: boolean;
  }>;

  readWorkingText: (documentId: string) => string | undefined;
  /** The same text as the document holds it. */
  workingDocumentText: (documentId: string) => Text | undefined;
  /** The version of the text of an open document in the update protocol of the editor. */
  readDocumentVersion: (documentId: string) => number | undefined;
  readDiskText: (documentPath: string) => Promise<string>;

  /**
   * The hash of the bytes the document was last saved from. A first proposal
   * fences against this rather than the live buffer: the user's own unsaved
   * edits are what the baseline hash binds, and only a write by somebody else
   * must refuse the submission.
   */
  readSavedDiskSha256: (documentId: string) => string | undefined;

  /**
   * Whether the document is open with a text that is not the one of its last
   * load or save. The answer costs the size of the edits since then, not the
   * size of the text.
   */
  hasTextOfAuthor: (documentId: string) => boolean;

  /** With `step`, the replacement is that step of the undo history of each editor. */
  prepareWorkingTextReplacement: (
    documentId: string,
    nextText: string,
    step?: SharedStep,
  ) => PreparedDocumentMutation;

  commitWorkingTextReplacement: (prepared: PreparedDocumentMutation) => void;

  /** Resolves true when the document left the loaded set. */
  releaseTemporaryDocument: (documentId: string) => Promise<boolean>;

  /**
   * The last step of every mutation: tell the panes what the document's
   * collaboration state now is. Called after the commit, never before, so a
   * pane cannot redraw from state that is not yet on disk.
   */
  broadcastCollaborationState: (documentId: string) => void;
  broadcastReviewCleared: (documentId: string, reviewId: string) => void;
}

/** A committed submission, with the discriminant every route reads. */
export type SubmittedProposal = SubmitProposalResponse & { ok: true };

/**
 * The refusal shape every route already speaks. A precondition refusal adds
 * what the caller needs to re-read from: the revision and generation the
 * review is ACTUALLY at, so a stale client can resynchronize in one round
 * trip instead of polling.
 */
export type ReviewFailure = {
  ok: false;
  code: AgentErrorCode;
  message: string;
  actual?: { sha256: string };
  reviewGeneration?: number;
};

/**
 * What the caller believed when it formed the decision. Both fields are
 * required on every mutation: a decision that cannot say which text and which
 * generation it was made against cannot be checked, and an unchecked decision
 * is the tweak-before-accept race.
 *
 * An agent names the text by its hash. A window names it by the version of
 * the document that its editor shows; for a closed document, whose text no
 * edit changes, it has no version to name and sends null.
 *
 * A review comment moves no document text, so its precondition carries the
 * generation alone.
 */
export type ReviewMutationPrecondition = { expectedReviewGeneration: number } & (
  | { expectedWorkingSha256: string }
  | { expectedDocumentVersion: number | null }
);

interface CollaborationApplicationDependencies {
  authority: CollaborationDocumentAuthority;
  /** The collaboration database (collaboration-store.ts). */
  databaseFile: string;
  /** Where earlier versions kept a JSON file for each document. */
  legacySidecarDirectory: string;
  emit: (event: AgentEventType, payload: AgentEventPayload) => void;
  warn: (message: string) => void;
  /** The unsaved text of a document could not be backed up: `cause` says why. */
  backupFailed: (documentPath: string, cause: string) => void;
}

export type ReviewStoreView = Pick<
  ReviewDiffStoreType,
  | "getReview"
  | "findReviewByReviewId"
  | "listReviews"
  | "getStatus"
  | "getOutstandingChunks"
  | "getReviewDiff"
>;

export interface AttachedReviewQuery {
  attached: true;
  documentId: string;
  documentPath: string;
  review: ActiveReviewState;
  status: ReviewStatus;
  workingText: string;
}

export interface DetachedReviewQuery {
  attached: false;
  sidecar: ReviewBearingSidecar;
}

export type ReviewQuery = AttachedReviewQuery | DetachedReviewQuery;

/** Read-only review queries exposed to transport adapters. */
export interface ReviewQueryPort {
  getStatus: (documentId: string) => ReviewStatus | undefined;
  getReview: (documentId: string) => ActiveReviewState | undefined;
  getReviewDiff: (documentId: string) => string | undefined;
  getOutstandingChunks: (
    documentId: string,
  ) => ReturnType<ReviewDiffStoreType["getOutstandingChunks"]>;
  findDocumentIdByReviewId: (reviewId: string) => string | undefined;
  findReviewQuery: (reviewId: string) => Promise<ReviewQuery | undefined>;
  listReviewQueries: () => Promise<ReviewQuery[]>;
  readSidecar: (documentPath: string) => Promise<CollaborationSidecarData | undefined>;
}

export interface ReviewSavePreparation {
  documentId: string;
  documentPath: string;
  /** Absent when the document carries annotations and no review. */
  reviewId: string | undefined;
  workingText: string;
  survivesSave: boolean;
}

/** A recovery action on a review, named by its document and generation. */
export interface ReviewRecoveryInput {
  documentId: string;
  documentPath: string;
  reviewId: string;
  expectedReviewGeneration: number;
}

/** A review found for a recovery action, with the text around it. */
type RecoverableReview =
  | { attached: true; review: ActiveReviewState; diskText: string; workingText: string }
  | {
      attached: false;
      review: ActiveReviewState;
      diskText: string;
      sidecar: CollaborationSidecarData;
    };

/**
 * What a document got back when it opened. `workingText` is the text of the
 * buffer when it is not the text of the file: text that the author typed, or
 * accepted from a review, and did not save. `keptOverDisk` is true when
 * another program changed the file after that text was stored: the buffer
 * keeps the text, and the author decides between the two.
 */
export interface ReattachedCollaboration {
  review: ActiveReviewState | undefined;
  annotations: AnnotationSet;
  workingText: string | undefined;
  keptOverDisk: boolean;
}

export type AgentEventPayload = Partial<Omit<AgentEvent, "event" | "timestamp">> & {
  generation?: number;
};

/** The context a mutation is prepared against, read under the lock. */
interface MutationContext {
  documentId: string;
  documentPath: string;
  review: ActiveReviewState;
  workingText: string;
}

/**
 * The committed annotation state of one document, plus the two facts a
 * sidecar write needs that the annotations themselves do not carry.
 *
 * The path is remembered rather than resolved, because detaching a document
 * has to write its annotations through AFTER the authority has stopped
 * answering for it. The fence is remembered because a document may carry
 * annotations with no review at all, and drift is then measured against
 * nothing else.
 */
interface AnnotationDocumentState {
  documentPath: string;
  diskFenceSha256: string;
  annotations: AnnotationSet;
}

/** The refusal an annotation mutation answers with when it never ran. */
export type AnnotationFailure = { ok: false; code: AgentErrorCode; message: string };

/** Plans one annotation mutation against the text and annotations it reads. */
type AnnotationMutationPrepare<Response> = (context: {
  documentPath: string;
  workingText: string;
  annotations: AnnotationSet;
}) => AnnotationMutationPlan<Response> | AnnotationFailure;

/** Every refusal of a decision on a frozen review names its recovery. */

function persistenceFailure(action: string, error: unknown): ReviewFailure {
  if (error instanceof AnnotationDomainValidationError) {
    return {
      ok: false,
      code: "INVALID_PARAMS",
      message: error.message,
    };
  }
  return {
    ok: false,
    code: "PERSISTENCE_FAILED",
    message:
      `Couldn't save the review state, so ${action} was not applied: ` +
      (error instanceof Error ? error.message : String(error)),
  };
}

/** The number of suggestions of a review that wait for a decision. */
function proposedCount(review: ActiveReviewState | undefined): number {
  return review?.suggestions.filter(({ state }) => state === "proposed").length ?? 0;
}

/** Whether each annotation is anchored in the same way (range, point, orphan) in both sets. */
function sameAnchorStates(a: AnnotationSet | undefined, b: AnnotationSet | undefined): boolean {
  return (
    a === b ||
    (a?.items.length === b?.items.length &&
      a!.items.every((item, index) => item.anchor.state === b!.items[index].anchor.state))
  );
}

/** A sidecar whose document has a review, open or frozen. */
function holdsReview(sidecar: CollaborationSidecarData): sidecar is ReviewBearingSidecar {
  return sidecar.review !== null;
}

/**
 * How long after an edit of the author the backup runs: the delay with which
 * Visual Studio Code backs up unsaved text
 * (src/vs/workbench/services/workingCopy/common/workingCopyBackupTracker.ts).
 */
const BACKUP_DELAY_MS = 1000;

export class CollaborationApplicationService {
  /**
   * One lock per document, shared by every writer: the agent's mutations, the
   * owner's annotations, the editor's authority updates, save, detach,
   * reattach, and drift invalidation. Separate locks per transport is what
   * let two of them interleave a read against another's half-applied commit.
   */
  private readonly locks = new Map<string, Mutex>();
  private readonly reviews = new ReviewDiffStore();
  /**
   * Committed annotations per open document. The review's twin: a candidate
   * set replaces the entry here only after the sidecar holding it is on disk.
   */
  private readonly annotationStates = new Map<string, AnnotationDocumentState>();
  private readonly store: CollaborationStore;
  /**
   * What each load of the file and each decision on a proposed change did to
   * an open document, by the id of its step in the undo history of the
   * editors. An editor that undoes or redoes the step sends that id.
   */
  private readonly steps = new Map<string, Map<string, StepRecord>>();
  /**
   * The reviews that a save or a load ended while the document is open. An
   * undo of a decision opens its review again (`stateAfterStep`).
   */
  private readonly endedReviews = new Map<string, Map<string, ActiveReviewState>>();
  /**
   * The scheduled backup of each document with edits that are not stored, or
   * are stored behind its working text: see `applyWorkingTextEditLocked`.
   */
  private readonly backups = new Map<string, ReturnType<typeof setTimeout>>();
  /**
   * The loaded documents whose rows, with the edits behind them, are their
   * state in memory: the next edit appends to them. The next backup of any
   * other document stores its state whole.
   */
  private readonly stored = new Set<string>();
  /**
   * The documents whose last backup failed. The author is told of the first
   * failure only. Rows of an earlier backup can be left.
   */
  private readonly failedBackups = new Set<string>();
  /**
   * The documents that closed after a discard whose write failed: the rows
   * have the discarded text, and their next load drops it.
   */
  private readonly discardedTexts = new Set<string>();

  constructor(private readonly deps: CollaborationApplicationDependencies) {
    this.store = new CollaborationStore(deps.databaseFile, deps.legacySidecarDirectory);
  }

  /**
   * Store the state of a document whole. The rows of its later edits are
   * covered by it, so a scheduled backup has nothing left to do.
   */
  private writeState(documentId: string, record: CollaborationSidecarData, unsaved = false): void {
    if (this.store.write(record, unsaved)) {
      this.stored.add(documentId);
    } else {
      this.stored.delete(documentId);
    }
    this.cancelBackup(documentId);
    this.failedBackups.delete(documentId);
  }

  private cancelBackup(documentId: string): void {
    clearTimeout(this.backups.get(documentId));
    this.backups.delete(documentId);
  }

  /** Whether the document has a review or an annotation in memory. */
  private hasRecords(documentId: string): boolean {
    return (
      this.reviews.getReview(documentId) !== undefined ||
      (this.annotationStates.get(documentId)?.annotations.items.length ?? 0) > 0
    );
  }

  /**
   * End the backup of a document with no records, because its text is saved,
   * discarded or given up.
   */
  private removeBackup(documentId: string, documentPath: string): void {
    this.cancelBackup(documentId);
    if (this.stored.has(documentId) || this.failedBackups.has(documentId)) {
      this.store.removeBackup(documentPath);
      this.stored.delete(documentId);
      this.failedBackups.delete(documentId);
    }
  }

  /** The text stays in memory, and the next edit schedules the backup again. */
  private reportFailedBackup(documentId: string, documentPath: string, error: unknown): void {
    const cause = error instanceof Error ? error.message : String(error);
    this.deps.warn(`[Collaboration] The backup of ${documentPath} failed: ${cause}`);
    if (!this.failedBackups.has(documentId)) {
      this.failedBackups.add(documentId);
      this.deps.backupFailed(documentPath, cause);
    }
  }

  /** Read projections and persistence are owned by this service. */
  public get reviewStore(): ReviewStoreView {
    return this.reviews;
  }

  // ==========================================================================
  // The annotation half of a document's collaboration state
  // ==========================================================================

  /**
   * The committed annotations of a document, each proposal action with the
   * outcome that the review of the document decided. Empty is a real answer.
   */
  public getAnnotations(documentId: string): AnnotationSet {
    const annotations = this.annotationStates.get(documentId)?.annotations ?? emptyAnnotationSet();
    const review = this.reviews.getReview(documentId);
    return review === undefined ? annotations : settleProposalActions(annotations, review, false);
  }

  /**
   * End the review of a document whose sidecar no longer holds it. The
   * annotations in memory take the final outcomes of its proposal actions,
   * which the write that ended the review put on disk
   * (`collaborationSidecar`).
   */
  private endReview(documentId: string, review: ActiveReviewState): void {
    const state = this.annotationStates.get(documentId);
    if (state !== undefined) {
      this.annotationStates.set(documentId, {
        ...state,
        annotations: settleProposalActions(state.annotations, review, true),
      });
    }
    this.reviews.removeReview(documentId);
  }

  /** The state of an open document that a step of its undo history can change. */
  private stepState(documentId: string): StepState {
    const text = this.deps.authority.workingDocumentText(documentId);
    if (text === undefined) {
      throw new Error(`Document ${documentId} is not open`);
    }
    const review = this.reviews.getReview(documentId);
    const annotationState = this.annotationStates.get(documentId);
    return {
      text,
      review,
      annotations: annotationState?.annotations ?? emptyAnnotationSet(),
      diskFenceSha256: review?.diskFenceSha256 ?? annotationState?.diskFenceSha256,
    };
  }

  private recordStep(documentId: string, id: string, before: StepState): void {
    const records = this.steps.get(documentId) ?? new Map<string, StepRecord>();
    recordUndoStep(records, id, { before, after: this.stepState(documentId) });
    this.steps.set(documentId, records);
  }

  /** A review that the author did not discard ended, so an undo can open it again. */
  private endDecidedReview(documentId: string, review: ActiveReviewState): void {
    this.endReview(documentId, review);
    const ended = this.endedReviews.get(documentId) ?? new Map<string, ActiveReviewState>();
    this.endedReviews.set(documentId, ended.set(review.reviewId, review));
  }

  /** The document leaves the editors, and their undo histories go. */
  private forgetSteps(documentId: string): void {
    this.steps.delete(documentId);
    this.endedReviews.delete(documentId);
  }

  /**
   * The whole sidecar for a document, both halves named. Every write in this
   * module goes through here, which is what makes it impossible for a review
   * mutation to persist a sidecar that has forgotten the document's
   * annotations: there is no annotation default to fall through to.
   */
  private sidecarFor(
    documentId: string,
    next: {
      documentPath: string;
      workingText: string;
      review: ActiveReviewState | undefined;
      annotations?: AnnotationSet;
      diskFenceSha256?: string;
      pendingSave?: CollaborationSidecarData["pendingSave"];
    },
  ): CollaborationSidecarData {
    const committed = this.annotationStates.get(documentId);
    const current = this.reviews.getReview(documentId);
    return collaborationSidecar({
      documentPath: next.documentPath,
      workingText: next.workingText,
      // One place decides the fence: the caller's, else the open review's,
      // else the annotations', else the text that the document was last
      // loaded from or saved to. The last branch is a document that is not
      // open and has neither half: its text is the text of its file.
      diskFenceSha256:
        next.diskFenceSha256 ??
        next.review?.diskFenceSha256 ??
        committed?.diskFenceSha256 ??
        this.deps.authority.readSavedDiskSha256(documentId) ??
        sha256Text(next.workingText),
      review: next.review,
      endedReview:
        current !== undefined && current.reviewId !== next.review?.reviewId ? current : undefined,
      annotations: next.annotations ?? committed?.annotations ?? emptyAnnotationSet(),
      pendingSave: next.pendingSave,
    });
  }

  /**
   * Install a candidate annotation set as the state of record. Called only
   * after the sidecar carrying it returned from the filesystem, so the map
   * never holds a set that is not already on disk (I2).
   */
  private commitAnnotations(
    documentId: string,
    committed: { documentPath: string; diskFenceSha256: string; annotations: AnnotationSet },
  ): void {
    this.annotationStates.set(documentId, { ...committed });
  }

  public getStatus(documentId: string): ReviewStatus | undefined {
    const isOpen = this.deps.authority.readDocumentVersion(documentId) !== undefined;
    return isOpen ? this.reviews.getStatus(documentId) : undefined;
  }

  public getReview(documentId: string): ActiveReviewState | undefined {
    return this.reviews.getReview(documentId);
  }

  public getReviewDiff(documentId: string): string | undefined {
    const workingText = this.deps.authority.readWorkingText(documentId);
    return workingText === undefined
      ? undefined
      : this.reviews.getReviewDiff(documentId, workingText);
  }

  public getOutstandingChunks(
    documentId: string,
  ): ReturnType<ReviewDiffStoreType["getOutstandingChunks"]> {
    const workingText = this.deps.authority.readWorkingText(documentId);
    return workingText === undefined
      ? undefined
      : this.reviews.getOutstandingChunks(documentId, workingText);
  }

  public findDocumentIdByReviewId(reviewId: string): string | undefined {
    return this.reviews.findReviewByReviewId(reviewId)?.documentId;
  }

  private attachedReviewQuery(review: ActiveReviewState): AttachedReviewQuery | undefined {
    const documentPath = this.deps.authority.resolveDocumentPath(review.documentId);
    const workingText = this.deps.authority.readWorkingText(review.documentId);
    if (documentPath === undefined || workingText === undefined) {
      return undefined;
    }
    const status = this.reviews.getStatus(review.documentId);
    if (status === undefined) {
      throw new Error(`Review ${review.reviewId} has no status for ${review.documentId}`);
    }
    return {
      attached: true,
      documentId: review.documentId,
      documentPath,
      review,
      status,
      workingText,
    };
  }

  private async detachedReviewQueries(): Promise<DetachedReviewQuery[]> {
    const sidecars = this.store.list();
    return sidecars
      .filter(holdsReview)
      .filter((sidecar) => !this.deps.authority.isDocumentOpen(sidecar.documentPath))
      .map((sidecar) => ({ attached: false as const, sidecar }));
  }

  public async findReviewQuery(reviewId: string): Promise<ReviewQuery | undefined> {
    const active = this.reviews.findReviewByReviewId(reviewId);
    if (active !== undefined) {
      const attached = this.attachedReviewQuery(active);
      if (attached === undefined) {
        throw new Error(`Review ${reviewId} is attached to a document that is not open`);
      }
      return attached;
    }
    // The review of an open document is active, so a sidecar of an open
    // document holds no review that a caller can ask for.
    const sidecar = this.store.findReview(reviewId);
    if (
      sidecar === undefined ||
      !holdsReview(sidecar) ||
      this.deps.authority.isDocumentOpen(sidecar.documentPath)
    ) {
      return undefined;
    }
    return { attached: false, sidecar };
  }

  public async listReviewQueries(): Promise<ReviewQuery[]> {
    const queries: ReviewQuery[] = [];
    for (const review of this.reviews.listReviews()) {
      const attached = this.attachedReviewQuery(review);
      if (attached === undefined) {
        throw new Error(`Review ${review.reviewId} is attached to a document that is not open`);
      }
      queries.push(attached);
    }
    queries.push(...(await this.detachedReviewQueries()));
    return queries;
  }

  /**
   * Commit edits of the author's text and the mapping of the suggestions and
   * the annotations through them as one transaction. The callback updates
   * the document authority only after the edits are stored.
   */
  public async applyWorkingTextEdit(
    documentId: string,
    edits: readonly ChangeSet[],
    commitDocument: () => void,
  ): Promise<void> {
    await this.withDocumentLock(documentId, async () => {
      this.applyWorkingTextEditLocked(documentId, edits, commitDocument);
    });
  }

  /**
   * The same operation for a caller that already holds this document lock.
   *
   * The owner's typing is the one mutation that reaches both halves at once,
   * and it reaches them through the SAME change sets, in memory and in the
   * store. The store takes the change sets alone, so the cost follows the
   * size of the edit. The working text and the anchors are stored whole
   * later: by a backup that is scheduled after the edit and replaced by the
   * next one, and by each save, close and decision on the review.
   *
   * A document with neither a review nor an annotation has nothing to map.
   * Its edit is committed first and is never refused, and its text is backed
   * up as Visual Studio Code and Vim back up a modified buffer: whole within
   * BACKUP_DELAY_MS of its first unsaved edit, and from then on each edit is
   * stored behind that text. A save and a discard remove the backup.
   *
   * `steps` names, for each edit, the shared step of the undo history that it
   * is. An undo or a redo of a step that this service made gives the review
   * and the annotations the state that the step took from them or gave them.
   */
  public applyWorkingTextEditLocked(
    documentId: string,
    edits: readonly ChangeSet[],
    commitDocument: () => void,
    steps: ReadonlyArray<SharedStep | undefined> = [],
  ): void {
    const review = this.reviews.getReview(documentId);
    const annotationState = this.annotationStates.get(documentId);
    const records = steps.map((step) =>
      step === undefined ? undefined : this.steps.get(documentId)?.get(step.id),
    );
    const isStep = records.some((record) => record !== undefined);
    if (!this.hasRecords(documentId) && !(isStep && this.endedReviews.has(documentId))) {
      commitDocument();
      this.backUpEdits(documentId, edits);
      return;
    }

    // A review without its document is not a state to map anchors in.
    const documentPath = this.deps.authority.resolveDocumentPath(documentId);
    if (documentPath === undefined || !this.deps.authority.isDocumentOpen(documentPath)) {
      throw new Error(`Document ${documentId} has collaboration state but is not open`);
    }

    const before = this.stepState(documentId);
    let next = before;
    const events: AgentEventDraft[] = [];
    edits.forEach((changes, index) => {
      const nextText = changes.apply(next.text);
      const record = records[index];
      const stepped =
        record === undefined
          ? stateAfterOwnerEdit(next, changes, nextText)
          : steps[index]!.change === "undo"
            ? this.stateAfterStep(documentId, next, changes, nextText, record.after, record.before)
            : this.stateAfterStep(documentId, next, changes, nextText, record.before, record.after);
      events.push(...stepped.events);
      next = stepped;
    });
    const nextReview = next.review;
    const nextAnnotations = next.annotations;

    if (isStep) {
      this.writeState(
        documentId,
        this.sidecarFor(documentId, {
          documentPath,
          workingText: next.text.toString(),
          review: nextReview,
          annotations: nextAnnotations,
          diskFenceSha256: next.diskFenceSha256,
        }),
      );
    } else {
      if (!this.stored.has(documentId)) {
        this.writeState(documentId, this.currentRecord(documentId));
      }
      this.store.appendEdits(documentPath, edits);
    }

    commitDocument();
    if (nextReview !== undefined && nextReview !== review) {
      this.reviews.replaceReview(documentId, nextReview);
      this.endedReviews.get(documentId)?.delete(nextReview.reviewId);
    }
    if (
      nextAnnotations !== before.annotations ||
      (annotationState !== undefined && next.diskFenceSha256 !== before.diskFenceSha256)
    ) {
      this.commitAnnotations(documentId, {
        documentPath,
        diskFenceSha256: next.diskFenceSha256!,
        annotations: nextAnnotations,
      });
    }
    for (const draft of events) {
      this.deps.emit(draft.event, draft.payload);
    }
    this.scheduleBackup(documentId);
    // Each window has the edit through the update protocol of the editor and
    // moves its records through it. It is told of the records only when the
    // edit ended one.
    if (
      isStep ||
      proposedCount(nextReview) !== proposedCount(review) ||
      !sameAnchorStates(before.annotations, nextAnnotations)
    ) {
      this.deps.authority.broadcastCollaborationState(documentId);
    }
  }

  private stateAfterStep(
    documentId: string,
    now: StepState,
    changes: ChangeSet,
    nextText: Text,
    from: StepState,
    to: StepState,
  ): ReturnType<typeof stateAfterStep> {
    const documentPath = this.deps.authority.resolveDocumentPath(documentId)!;
    const ended = this.endedReviews.get(documentId)?.get(to.review?.reviewId ?? "");
    return stateAfterStep(
      // The file of a document without records is the one that it was last
      // loaded from or saved to.
      {
        ...now,
        diskFenceSha256: now.diskFenceSha256 ?? this.deps.authority.readSavedDiskSha256(documentId),
      },
      changes,
      nextText,
      from,
      to,
      ended === undefined ? undefined : { ...ended, documentPath },
    );
  }

  /**
   * Give an open document the text of its file, as the step `id` of the undo
   * history. The caller holds the lock of the document, and has decided that
   * the text of the document goes; an undo brings it back.
   *
   * What another program wrote is no edit that the records follow. A review
   * with a proposal is frozen against the text that goes, until it is
   * reapplied or discarded; any other review ends. The annotations are
   * orphaned (I6). The state is stored before the document changes, so a
   * failed write rejects and changes nothing.
   *
   * Answers whether the text of the document changed.
   */
  public async loadFileTextLocked(
    documentId: string,
    fileText: string,
    id: string,
  ): Promise<boolean> {
    const before = this.stepState(documentId);
    const { review } = before;
    const annotationState = this.annotationStates.get(documentId);
    const documentPath = this.deps.authority.resolveDocumentPath(documentId)!;
    const changes = before.text.toString() !== fileText;
    const prepared = this.deps.authority.prepareWorkingTextReplacement(
      documentId,
      fileText,
      changes ? { id, change: "apply", kind: "file" } : undefined,
    );
    const diskFenceSha256 = sha256Text(fileText);
    const nextReview =
      review === undefined || proposedCount(review) === 0
        ? undefined
        : {
            ...(changes ? freezeReview(review, before.text.toString()) : review),
            diskFenceSha256,
          };
    const orphaning = changes
      ? prepareAnnotationOrphaning(before.annotations, "external-drift")
      : undefined;
    const annotations = orphaning?.nextAnnotations ?? before.annotations;

    if (review === undefined && annotationState === undefined) {
      this.removeBackup(documentId, documentPath);
    } else {
      this.writeState(
        documentId,
        this.sidecarFor(documentId, {
          documentPath,
          workingText: fileText,
          review: nextReview,
          annotations,
          diskFenceSha256,
        }),
      );
    }

    this.deps.authority.commitWorkingTextReplacement(prepared);
    if (annotationState !== undefined) {
      this.commitAnnotations(documentId, { documentPath, diskFenceSha256, annotations });
    }
    if (nextReview !== undefined) {
      this.reviews.replaceReview(documentId, nextReview);
    } else if (review !== undefined) {
      this.endDecidedReview(documentId, review);
    }
    if (changes) {
      this.recordStep(documentId, id, before);
    }

    for (const draft of orphaning?.events ?? []) {
      this.deps.emit(draft.event, draft.payload);
    }
    if (review !== undefined && nextReview === undefined) {
      this.deps.emit("review.discarded", { reviewId: review.reviewId, documentId });
      this.deps.authority.broadcastReviewCleared(documentId, review.reviewId);
    } else {
      if (review?.invalidated === false && nextReview?.invalidated === true) {
        this.deps.emit("review.invalidated", { reviewId: review.reviewId, documentId });
      }
      this.deps.authority.broadcastCollaborationState(documentId);
    }
    return changes;
  }

  /** Store committed edits of a document that has no records. */
  private backUpEdits(documentId: string, edits: readonly ChangeSet[]): void {
    const documentPath = this.deps.authority.resolveDocumentPath(documentId);
    if (documentPath === undefined) {
      throw new Error(`Document ${documentId} has no path`);
    }
    if (this.stored.has(documentId)) {
      try {
        this.store.appendEdits(documentPath, edits);
      } catch (error) {
        this.stored.delete(documentId);
        this.reportFailedBackup(documentId, documentPath, error);
      }
    }
    this.scheduleBackup(documentId);
  }

  /** The state in memory of an open document, as `writeState` takes it. */
  private currentRecord(documentId: string): CollaborationSidecarData {
    const review = this.reviews.getReview(documentId);
    const annotationState = this.annotationStates.get(documentId);
    const workingText = this.deps.authority.readWorkingText(documentId);
    const documentPath =
      review?.documentPath ??
      annotationState?.documentPath ??
      this.deps.authority.resolveDocumentPath(documentId);
    if (workingText === undefined || documentPath === undefined) {
      throw new Error(`Document ${documentId} has collaboration state but is not open`);
    }
    return this.sidecarFor(documentId, {
      documentPath,
      workingText,
      review,
    });
  }

  /**
   * The backup of text that no row has yet runs after the first edit, also
   * while the author goes on to type. Each other backup waits for a pause.
   */
  private scheduleBackup(documentId: string): void {
    if (!this.stored.has(documentId) && this.backups.has(documentId)) {
      return;
    }
    this.cancelBackup(documentId);
    this.backups.set(
      documentId,
      setTimeout(() => {
        void this.withDocumentLock(documentId, async () => {
          this.backUp(documentId);
        });
      }, BACKUP_DELAY_MS),
    );
  }

  /**
   * Run the scheduled backup of a document. The state is stored whole. The
   * text of a document with no records that has a row is not written again:
   * its edits are behind it, and they are flushed to the disk.
   *
   * A failure loses nothing that is stored, and the next edit schedules the
   * backup again.
   */
  private backUp(documentId: string): void {
    if (!this.backups.has(documentId)) {
      return;
    }
    this.cancelBackup(documentId);
    if (this.deps.authority.readDocumentVersion(documentId) === undefined) {
      return;
    }
    try {
      if (!this.hasRecords(documentId) && this.stored.has(documentId)) {
        this.store.flush();
        return;
      }
      const record = this.currentRecord(documentId);
      if (!this.hasRecords(documentId)) {
        // A document that opened without its stored review or annotations
        // leaves them for its next load. The read throws for state that this
        // version cannot read.
        const left = this.store.read(record.documentPath);
        if (left !== undefined && holdsRecords(left)) {
          throw new Error("The stored review or annotations of the document were not attached.");
        }
      }
      this.writeState(documentId, record, this.deps.authority.hasTextOfAuthor(documentId));
    } catch (error) {
      this.reportFailedBackup(
        documentId,
        this.deps.authority.resolveDocumentPath(documentId) ?? documentId,
        error,
      );
    }
  }

  /** Runs each scheduled backup now and closes the database. For the end of the application. */
  public close(): void {
    for (const documentId of [...this.backups.keys()]) {
      this.backUp(documentId);
    }
    this.store.close();
  }

  /**
   * Change the working text in the sidecar of a document that is not loaded
   * by the changes that `restore` gives for that text, and map the anchors
   * of its review and its annotations through the same changes, as an edit
   * of a loaded document maps them. The fence and a pending save stay: the
   * file did not change. Answers whether the sidecar changed.
   */
  public async restoreStoredWorkingText(
    documentId: string,
    documentPath: string,
    restore: (workingText: string) => ChangeSet,
  ): Promise<boolean> {
    return await this.withDocumentLock(documentId, async () => {
      if (this.deps.authority.readWorkingText(documentId) !== undefined) {
        throw new Error(`Document ${documentPath} is loaded: its sidecar is not the stored state`);
      }
      const sidecar = this.store.read(documentPath);
      if (sidecar === undefined) {
        return false;
      }
      const changes = restore(sidecar.workingText);
      if (changes.empty) {
        return false;
      }
      const workingText = changes.apply(Text.of(sidecar.workingText.split("\n"))).toString();
      const review = sidecar.review === null ? undefined : reviewFromSidecar(documentId, sidecar);
      const annotationPlan = prepareAnnotationMappingThroughOwnerEdit(sidecar.annotations, changes);
      this.writeState(
        documentId,
        collaborationSidecar({
          documentPath,
          workingText,
          diskFenceSha256: sidecar.diskFenceSha256,
          review: review === undefined ? undefined : reviewAfterOwnerEdit(review, changes),
          endedReview: undefined,
          annotations: annotationPlan?.nextAnnotations ?? sidecar.annotations,
          pendingSave: sidecar.pendingSave,
        }),
      );
      for (const draft of annotationPlan?.events ?? []) {
        this.deps.emit(draft.event, draft.payload);
      }
      return true;
    });
  }

  /**
   * Persist the pending-save fence before the document write begins.
   *
   * A document with annotations and no review prepares too: its fence has to
   * move with the file exactly as a review's does, or the next open reads
   * drift where the owner only pressed save. An open annotation never makes
   * this refuse (I5) — it only decides that the sidecar survives.
   *
   * A document with neither writes nothing here. Its backup goes in
   * `completeSave`; a process that ends between the two leaves a backup
   * whose text is the text of the file, which the next load drops.
   */
  public async prepareSave(
    documentId: string,
    savedSha256: string,
  ): Promise<ReviewSavePreparation | undefined> {
    const review = this.reviews.getReview(documentId);
    const annotationState = this.annotationStates.get(documentId);
    const workingText = this.deps.authority.readWorkingText(documentId);
    if (review === undefined && annotationState === undefined) {
      const documentPath = this.deps.authority.resolveDocumentPath(documentId);
      return documentPath === undefined || workingText === undefined
        ? undefined
        : { documentId, documentPath, reviewId: undefined, workingText, survivesSave: false };
    }
    if (workingText === undefined) {
      throw new Error(`Document ${documentId} has collaboration state but is not open`);
    }
    const documentPath = review?.documentPath ?? annotationState!.documentPath;
    const status = review === undefined ? undefined : this.reviews.getStatus(documentId);
    if (review !== undefined && status === undefined) {
      throw new Error(`Review ${review.reviewId} of document ${documentId} has no status`);
    }
    const unresolvedChunks = status === undefined ? 0 : status.unresolvedChunks;
    const keepsAnnotations = (annotationState?.annotations.items.length ?? 0) > 0;
    const survivesSave = unresolvedChunks > 0 || keepsAnnotations;
    if (survivesSave) {
      this.writeState(
        documentId,
        this.sidecarFor(documentId, {
          documentPath,
          workingText,
          review,
          pendingSave: {
            beforeDiskSha256: review?.diskFenceSha256 ?? annotationState!.diskFenceSha256,
            afterDiskSha256: savedSha256,
          },
        }),
      );
    }
    return {
      documentId,
      documentPath,
      reviewId: review?.reviewId,
      workingText,
      survivesSave,
    };
  }

  /**
   * Complete the collaboration half of a successful document save: the fence
   * moves to the bytes now on disk, and the review that no longer has
   * anything unresolved completes.
   *
   * A completed review does NOT delete the sidecar outright. It writes one
   * with no review and the document's annotations, and the store's own
   * survival rule removes the file when that leaves nothing worth keeping.
   *
   * A backup that cannot be removed does not refuse the save of a document
   * with neither half: the text is in the file.
   */
  public async completeSave(
    preparation: ReviewSavePreparation,
    savedSha256: string,
  ): Promise<void> {
    const review = this.reviews.getReview(preparation.documentId);
    if (preparation.reviewId !== undefined && review?.reviewId !== preparation.reviewId) {
      throw new Error(`Review ${preparation.reviewId} changed during save`);
    }
    if (review === undefined && !this.annotationStates.has(preparation.documentId)) {
      try {
        this.removeBackup(preparation.documentId, preparation.documentPath);
      } catch (error) {
        this.stored.delete(preparation.documentId);
        this.reportFailedBackup(preparation.documentId, preparation.documentPath, error);
      }
      return;
    }
    const annotations = this.getAnnotations(preparation.documentId);
    const reviewSurvives =
      preparation.survivesSave &&
      review !== undefined &&
      this.reviews.getStatus(preparation.documentId)!.unresolvedChunks > 0;
    const fenced =
      review === undefined || !reviewSurvives
        ? undefined
        : { ...review, diskFenceSha256: savedSha256 };

    this.writeState(
      preparation.documentId,
      this.sidecarFor(preparation.documentId, {
        documentPath: preparation.documentPath,
        workingText: preparation.workingText,
        review: fenced,
        annotations,
        diskFenceSha256: savedSha256,
      }),
    );
    this.commitAnnotations(preparation.documentId, {
      documentPath: preparation.documentPath,
      diskFenceSha256: savedSha256,
      annotations,
    });
    if (fenced !== undefined) {
      this.reviews.replaceReview(preparation.documentId, fenced);
      return;
    }
    if (review === undefined) {
      return;
    }

    this.endDecidedReview(preparation.documentId, review);
    this.deps.authority.broadcastReviewCleared(preparation.documentId, review.reviewId);
    this.deps.emit("review.completed", {
      reviewId: review.reviewId,
      documentId: preparation.documentId,
    });
  }

  /**
   * Persist and drop a document's collaboration state when it detaches. An
   * invalidated review is written back frozen, like any other: only the
   * owner's explicit Discard removes it.
   *
   * A document with no review closes after its text was saved, discarded or
   * given up for the file, so nothing of it is unsaved text any more: its
   * backup goes, and the fence of its annotations is of the text that they
   * are anchored in.
   */
  public async detachCollaboration(documentId: string): Promise<void> {
    const review = this.reviews.getReview(documentId);
    const annotationState = this.annotationStates.get(documentId);
    if (review === undefined && annotationState === undefined) {
      const openPath = this.deps.authority.resolveDocumentPath(documentId);
      if (openPath !== undefined) {
        this.removeBackup(documentId, openPath);
      }
      this.forgetSteps(documentId);
      return;
    }
    const documentPath = review?.documentPath ?? annotationState!.documentPath;
    const workingText = this.deps.authority.readWorkingText(documentId);
    if (workingText === undefined) {
      throw new Error(`Document ${documentId} has collaboration state but is not open`);
    }
    this.writeState(
      documentId,
      this.sidecarFor(documentId, {
        documentPath,
        workingText,
        review,
        diskFenceSha256: review === undefined ? sha256Text(workingText) : undefined,
      }),
    );
    this.reviews.removeReview(documentId);
    this.annotationStates.delete(documentId);
    this.stored.delete(documentId);
    this.forgetSteps(documentId);
  }

  /**
   * Carry a document's collaboration state to its new path when the file is
   * renamed or moved. documentId is stable across a rename (DocumentManager
   * keeps the same Document object, only its filePath changes), so the two
   * in-memory halves need their own documentPath field moved as well as the
   * sidecar file on disk — otherwise the NEXT mutation would relocate the
   * file out from under a read that still asks for the old path, and a
   * restart before that next mutation would find nothing at the new path.
   *
   * The caller holds the document lock, as for detachCollaboration. The
   * state in memory moves first: when the sidecar cannot be written, the
   * error goes to the caller and the next write of the state lands at the
   * new path.
   */
  public async renameCollaboration(
    documentId: string,
    oldPath: string,
    newPath: string,
  ): Promise<void> {
    const annotationState = this.annotationStates.get(documentId);
    if (annotationState !== undefined) {
      this.annotationStates.set(documentId, { ...annotationState, documentPath: newPath });
    }
    const review = this.reviews.getReview(documentId);
    if (review !== undefined) {
      this.reviews.replaceReview(documentId, { ...review, documentPath: newPath });
    }
    // A move that cannot carry the rows leaves the document without rows at
    // its path, and its next edit stores its state whole.
    const wasStored = this.stored.delete(documentId);
    this.store.rename(oldPath, newPath);
    if (wasStored) {
      this.stored.add(documentId);
    }
  }

  /**
   * Drop the state that this service holds in memory for a document, with
   * no write. The sidecar stays as it was last written, so the next load of
   * the document attaches that state. The caller holds the document lock.
   *
   * Two callers: a document whose file another file replaced, and the
   * author's decision to close a document whose state could not be written.
   * `textDiscarded` is true when the author discarded the unsaved text of
   * that document: the next load attaches the state without that text.
   */
  public dropCollaboration(documentId: string, textDiscarded: boolean): void {
    if (textDiscarded) {
      this.discardedTexts.add(documentId);
    }
    this.reviews.removeReview(documentId);
    this.annotationStates.delete(documentId);
    this.cancelBackup(documentId);
    this.stored.delete(documentId);
    this.failedBackups.delete(documentId);
    this.forgetSteps(documentId);
  }

  /**
   * Discard dirty editor bytes without fabricating a review projection.
   *
   * The bytes the annotations were measured against are exactly the bytes
   * being thrown away, so their anchors describe nothing that will be on
   * screen a moment from now. I6 says the honest answer to that is
   * `orphaned` and the owner's Reattach — never a search for text that looks
   * like what the comment was about. The threads themselves survive.
   *
   * A document with neither half in memory has the backup of the discarded
   * bytes, which goes. A stored review or annotation of such a document is
   * of another time: the author closed the document without it
   * (dropCollaboration), or this version cannot read it. The discard leaves
   * that state as it is.
   */
  public async discardCollaboration(
    documentId: string,
    documentPath: string,
    diskText: string,
  ): Promise<void> {
    const review = this.reviews.getReview(documentId);
    if (review === undefined && !this.annotationStates.has(documentId)) {
      this.removeBackup(documentId, documentPath);
      return;
    }
    const persisted = review === undefined ? undefined : this.store.read(documentPath);
    const normalizedDisk = normalizeText(diskText);
    const preserveSavedReview =
      review !== undefined &&
      persisted !== undefined &&
      persisted.review !== null &&
      persisted.review.reviewId === review.reviewId &&
      !persisted.review.invalidated &&
      persisted.diskFenceSha256 === sha256Text(normalizedDisk) &&
      persisted.review.suggestions.some((suggestion) => suggestion.state === "proposed");

    if (preserveSavedReview) {
      // The review stays, and the buffer goes back to the file. Each edit
      // after the save mapped the review through itself, so the review
      // follows the change back to the file as it follows an edit: its
      // anchors then index the text that the buffer is about to hold. The
      // annotations are orphaned, as for each discard.
      const revert = this.deps.authority.prepareWorkingTextReplacement(documentId, normalizedDisk);
      const nextReview =
        revert.change === undefined ? review : reviewAfterOwnerEdit(review, revert.change.changes);
      const annotationPlan = prepareAnnotationOrphaning(
        this.getAnnotations(documentId),
        "unmapped-document-change",
      );
      if (revert.change === undefined && annotationPlan === undefined) {
        return;
      }
      this.writeState(
        documentId,
        this.sidecarFor(documentId, {
          documentPath,
          workingText: normalizedDisk,
          review: nextReview,
          annotations: annotationPlan?.nextAnnotations,
          diskFenceSha256: persisted.diskFenceSha256,
          pendingSave: persisted.pendingSave,
        }),
      );
      this.reviews.replaceReview(documentId, nextReview);
      if (annotationPlan !== undefined) {
        this.commitAnnotations(documentId, {
          ...this.annotationStates.get(documentId)!,
          annotations: annotationPlan.nextAnnotations,
        });
      }
      for (const draft of annotationPlan?.events ?? []) {
        this.deps.emit(draft.event, draft.payload);
      }
      return;
    }
    // A frozen review's anchors index its frozen text, so the buffer
    // reverting underneath it changes nothing it points at.
    const frozen = review?.invalidated === true ? review : undefined;
    await this.orphanAnnotationsThroughDiscard(
      documentId,
      documentPath,
      normalizedDisk,
      frozen,
      frozen === undefined ? review : undefined,
    );
    if (review === undefined || frozen !== undefined) {
      return;
    }
    this.reviews.removeReview(documentId);
    this.deps.emit("review.discarded", { reviewId: review.reviewId, documentId });
    this.deps.authority.broadcastReviewCleared(documentId, review.reviewId);
  }

  /**
   * Write the document's annotations back with every anchor orphaned, and
   * the frozen review if the document has one, then commit that. The store
   * deletes the file when a document has neither, so a document with no
   * annotations still ends up with its sidecar gone — which is what this
   * path used to do unconditionally, and why annotations used to disappear
   * with it.
   */
  private async orphanAnnotationsThroughDiscard(
    documentId: string,
    documentPath: string,
    diskText: string,
    frozenReview: ActiveReviewState | undefined,
    endedReview: ActiveReviewState | undefined,
  ): Promise<void> {
    const annotations = this.getAnnotations(documentId);
    const plan = prepareAnnotationOrphaning(annotations, "unmapped-document-change");
    const orphaned = plan?.nextAnnotations ?? annotations;
    const next =
      endedReview === undefined ? orphaned : settleProposalActions(orphaned, endedReview, true);
    const diskFenceSha256 = sha256Text(diskText);
    this.writeState(
      documentId,
      collaborationSidecar({
        documentPath,
        workingText: diskText,
        diskFenceSha256,
        review: frozenReview,
        endedReview,
        annotations: next,
      }),
    );
    if (next.items.length === 0) {
      this.annotationStates.delete(documentId);
      return;
    }
    this.commitAnnotations(documentId, { documentPath, diskFenceSha256, annotations: next });
    for (const draft of plan?.events ?? []) {
      this.deps.emit(draft.event, draft.payload);
    }
  }

  /**
   * Read, verify, and attach a detached document's collaboration state.
   *
   * Neither half is lost to a fence mismatch. A review that cannot be fenced
   * is frozen until it is reapplied or discarded; annotations that cannot be
   * fenced are still the owner's comments and become `orphaned` (I6).
   *
   * Text that the author did not save is the text of the buffer again, with
   * or without a review or annotations.
   *
   * This broadcasts nothing. A session has the text of the buffer, and the
   * buffer gets the restored working text from the caller: the caller
   * broadcasts the state after that.
   */
  public async reattachCollaboration(
    documentId: string,
    documentPath: string,
    diskText: string,
  ): Promise<ReattachedCollaboration | undefined> {
    try {
      return await this.attachStoredState(documentId, documentPath, diskText);
    } catch (error) {
      // Nothing of the rows is in memory.
      this.stored.delete(documentId);
      throw error;
    }
  }

  private async attachStoredState(
    documentId: string,
    documentPath: string,
    diskText: string,
  ): Promise<ReattachedCollaboration | undefined> {
    this.stored.delete(documentId);
    let sidecar = this.store.read(documentPath);
    if (sidecar === undefined) {
      return undefined;
    }
    const normalizedDisk = normalizeText(diskText);
    const diskSha256 = sha256Text(normalizedDisk);
    if (this.discardedTexts.has(documentId)) {
      if (sidecar.review === null && sidecar.workingText !== normalizedDisk) {
        sidecar = {
          ...sidecar,
          workingText: normalizedDisk,
          diskFenceSha256: diskSha256,
          annotations:
            prepareAnnotationOrphaning(sidecar.annotations, "unmapped-document-change")
              ?.nextAnnotations ?? sidecar.annotations,
        };
        delete sidecar.pendingSave;
        this.writeState(documentId, sidecar);
      }
      this.discardedTexts.delete(documentId);
    }
    if (sidecar.pendingSave !== undefined) {
      const pendingSave = sidecar.pendingSave;
      const fence =
        diskSha256 === pendingSave.afterDiskSha256
          ? pendingSave.afterDiskSha256
          : diskSha256 === pendingSave.beforeDiskSha256
            ? pendingSave.beforeDiskSha256
            : undefined;
      if (fence === undefined) {
        return await this.driftedCollaboration(documentId, documentPath, sidecar, normalizedDisk);
      }
      sidecar = { ...sidecar, diskFenceSha256: fence };
      delete sidecar.pendingSave;
      this.writeState(documentId, sidecar);
    } else if (sidecar.review === null && sidecar.workingText === normalizedDisk) {
      // The text was saved, and the process ended before its backup went, or
      // the author undid each unsaved edit.
      if (diskSha256 !== sidecar.diskFenceSha256 || !holdsRecords(sidecar)) {
        sidecar = { ...sidecar, diskFenceSha256: diskSha256 };
        this.writeState(documentId, sidecar);
      }
    } else if (diskSha256 !== sidecar.diskFenceSha256) {
      return await this.driftedCollaboration(documentId, documentPath, sidecar, normalizedDisk);
    }

    // The file is the text that the stored text was made from. Stored text
    // that differs from it is text that the author typed, or accepted from a
    // review, and did not save: the process ended without a save or a
    // discard, the proposals of a closed document were accepted in the
    // Annotations view, or a quit parked a document that no pane shows. The
    // sidecar is then the one place that has that text, and it is the text
    // of the buffer again. The annotations are anchored in it.
    //
    // A review comes back with that text, and while it has a proposal to
    // decide on.
    const workingText = sidecar.workingText;
    const unsaved = workingText !== normalizedDisk;
    const stored = sidecar.review === null ? undefined : reviewFromSidecar(documentId, sidecar);
    const restoresReview =
      unsaved || stored?.suggestions.some((suggestion) => suggestion.state === "proposed") === true;
    const review = restoresReview ? stored : undefined;
    const endedReview = restoresReview ? undefined : stored;
    const annotations =
      endedReview === undefined
        ? sidecar.annotations
        : settleProposalActions(sidecar.annotations, endedReview, true);

    // State that already says exactly this is left alone. A review that
    // ended makes it stale, and the store deletes it when nothing is left.
    if (endedReview !== undefined) {
      this.writeState(
        documentId,
        collaborationSidecar({
          documentPath,
          workingText,
          diskFenceSha256: sidecar.diskFenceSha256,
          review,
          endedReview,
          annotations,
        }),
      );
    } else if (unsaved || review !== undefined || annotations.items.length > 0) {
      this.stored.add(documentId);
    }
    if (review !== undefined) {
      this.reviews.replaceReview(documentId, review);
    }
    if (annotations.items.length > 0) {
      this.commitAnnotations(documentId, {
        documentPath,
        diskFenceSha256: sidecar.diskFenceSha256,
        annotations,
      });
    }
    if (!unsaved && review === undefined && annotations.items.length === 0) {
      return undefined;
    }
    return {
      review,
      annotations,
      workingText: unsaved ? workingText : undefined,
      keptOverDisk: false,
    };
  }

  /**
   * The file moved under a sidecar that was not open to see it. The review
   * is frozen against the working text its anchors index and announced
   * invalidated; it waits for the owner or the agent to reapply or discard
   * it. The sidecar is re-fenced to the bytes that are actually there.
   *
   * A review with a proposal opens on those bytes, and the annotations are
   * orphaned. Text that the author typed or accepted, and did not save, is
   * kept in the buffer, as an open document keeps its text when its file
   * changes (`invalidateOnDiskDrift`): the anchors of the annotations index
   * that text and stay. A frozen review refuses a save over the file until
   * the author loads the file or reapplies or discards the review; without
   * a review, a save writes the text over the file, as for an open document.
   */
  private async driftedCollaboration(
    documentId: string,
    documentPath: string,
    sidecar: CollaborationSidecarData,
    diskText: string,
  ): Promise<ReattachedCollaboration | undefined> {
    const diskSha256 = sha256Text(diskText);
    const proposes =
      sidecar.review?.suggestions.some((suggestion) => suggestion.state === "proposed") === true;
    const keptOverDisk = !proposes && holdsUnsavedText(sidecar);
    const mapped = keptOverDisk
      ? sidecar.annotations
      : (prepareAnnotationOrphaning(sidecar.annotations, "external-drift")?.nextAnnotations ??
        sidecar.annotations);
    // A review with nothing proposed and no accepted text has no text that
    // is in no file, and ends here.
    const review =
      sidecar.review !== null && (proposes || keptOverDisk)
        ? freezeReview(reviewFromSidecar(documentId, sidecar), sidecar.workingText)
        : undefined;
    const endedReview =
      review === undefined && sidecar.review !== null
        ? reviewFromSidecar(documentId, sidecar)
        : undefined;
    const annotations =
      endedReview === undefined ? mapped : settleProposalActions(mapped, endedReview, true);
    const refenced = collaborationSidecar({
      documentPath,
      workingText: keptOverDisk ? sidecar.workingText : diskText,
      diskFenceSha256: diskSha256,
      review,
      endedReview,
      annotations,
    });
    try {
      this.writeState(documentId, refenced);
    } catch (error) {
      if (holdsRecords(refenced)) {
        throw error;
      }
      // The rows still have the text, and the buffer gets it.
      this.reportFailedBackup(documentId, documentPath, error);
    }
    if (review !== undefined) {
      this.reviews.replaceReview(documentId, review);
      if (sidecar.review?.invalidated === false) {
        this.deps.emit("review.invalidated", { reviewId: review.reviewId, documentId });
      }
    }
    if (annotations.items.length > 0) {
      this.commitAnnotations(documentId, {
        documentPath,
        diskFenceSha256: diskSha256,
        annotations,
      });
    }
    if (!keptOverDisk && review === undefined && annotations.items.length === 0) {
      return undefined;
    }
    return {
      review,
      annotations,
      workingText: keptOverDisk ? sidecar.workingText : undefined,
      keptOverDisk,
    };
  }

  public async readSidecar(documentPath: string): Promise<CollaborationSidecarData | undefined> {
    return this.store.read(documentPath);
  }

  /**
   * The persisted collaboration state of every document. Rejects when a file
   * of such state cannot be read.
   */
  public async listCollaborationSidecars(): Promise<CollaborationSidecarData[]> {
    return this.store.list();
  }

  /**
   * The persisted collaboration state that can be read, and each file that
   * cannot. For a caller that shows such a file to the author; a caller that
   * needs the complete set reads listCollaborationSidecars.
   */
  public async collaborationInventory(): Promise<CollaborationInventory> {
    return this.store.inventory();
  }

  /** The path of each document that has a stored backup of unsaved text and no review. */
  public async documentsWithUnsavedText(): Promise<string[]> {
    return this.store.pathsOfUnsavedText();
  }

  /** The path of each document that has persisted collaboration state or a backup. */
  public async documentsWithState(): Promise<string[]> {
    return this.store.documentPaths();
  }

  /**
   * The file in which an earlier version of the application kept the state
   * of a document; it is there only when it could not be imported.
   */
  public legacySidecarFileOf(documentPath: string): string {
    return this.store.legacyFileOf(documentPath);
  }

  /**
   * Move a file of collaboration state that cannot be read out of the way,
   * at the author's request. Answers the new path of the file.
   */
  public async setAsideUnreadableFile(file: string): Promise<string> {
    return this.store.setAsideFile(file);
  }

  /**
   * Take the persisted state away from each of the given documents, which
   * are not open. The state stays in the database.
   */
  public async setAsideDocuments(documentPaths: readonly string[]): Promise<void> {
    this.store.setAsideDocuments(documentPaths);
  }

  private lockFor(documentId: string): Mutex {
    let lock = this.locks.get(documentId);
    if (lock === undefined) {
      lock = new Mutex();
      this.locks.set(documentId, lock);
    }
    return lock;
  }

  /**
   * Run an authority-owned writer under this document's lock. The document
   * authority keeps its own transactions (editor updates, save, detach,
   * reattach) in its own module — it does not keep its own lock.
   */
  public withDocumentLock<T>(documentId: string, run: () => Promise<T>): Promise<T> {
    return this.lockFor(documentId).runExclusive(run);
  }

  // ==========================================================================
  // The transaction sequence
  // ==========================================================================

  /**
   * The one ordering every review mutation obeys. `prepare` is pure: it may
   * refuse, and a refusal reaches the caller having touched nothing.
   *
   * `broadcast` names what the panes are told afterwards. Clearing ends
   * review mode, so it sends the cleared signal instead of a state the
   * widgets would redraw from.
   *
   * A decision of the author on proposed changes is a step of the undo history
   * of each editor, also when it changes no text, as in Writer. An agent that
   * takes its proposal back is another writer, whom the history only follows.
   */
  private async commitReviewMutation<Response>(
    context: MutationContext,
    prepare: () => ReviewMutationPlan<Response> | ReviewFailure,
    {
      broadcast = "state",
      by = "author",
    }: { broadcast?: "state" | "cleared"; by?: "author" | "agent" } = {},
  ): Promise<Response | ReviewFailure> {
    const plan = prepare();
    if ("ok" in plan) {
      return plan;
    }

    const before = this.stepState(context.documentId);
    const step: SharedStep | undefined =
      by === "author" && proposedCount(plan.nextReview) !== proposedCount(context.review)
        ? { id: randomUUID(), change: "apply", kind: "review" }
        : undefined;
    const prepared = this.deps.authority.prepareWorkingTextReplacement(
      context.documentId,
      plan.nextWorkingText,
      step,
    );

    // Every review mutation that moves document bytes moves them under the
    // annotations too, and it is the SAME change set that has to carry them.
    // Applying a proposal, rejecting one, retracting a packet, and clearing
    // a review are all this one case, which is why none of them names
    // annotations anywhere: the anchors follow the text, in this
    // transaction, or the transaction does not happen.
    const annotationState = this.annotationStates.get(context.documentId);
    const annotationPlan =
      prepared.change === undefined || annotationState === undefined
        ? undefined
        : prepareAnnotationMappingThroughOwnerEdit(
            annotationState.annotations,
            prepared.change.changes,
          );

    try {
      this.writeState(
        context.documentId,
        this.sidecarFor(context.documentId, {
          documentPath: context.documentPath,
          workingText: plan.nextWorkingText,
          review: plan.nextReview,
          annotations: annotationPlan?.nextAnnotations,
        }),
      );
    } catch (error) {
      return persistenceFailure("the mutation", error);
    }

    this.reviews.replaceReview(context.documentId, plan.nextReview);
    if (annotationPlan !== undefined) {
      this.commitAnnotations(context.documentId, {
        ...annotationState!,
        annotations: annotationPlan.nextAnnotations,
      });
    }
    this.deps.authority.commitWorkingTextReplacement(prepared);
    if (step !== undefined) {
      this.recordStep(context.documentId, step.id, before);
    }

    for (const draft of [...plan.events, ...(annotationPlan?.events ?? [])]) {
      this.deps.emit(draft.event, draft.payload);
    }
    if (broadcast === "cleared") {
      this.deps.authority.broadcastReviewCleared(context.documentId, context.review.reviewId);
    } else {
      this.deps.authority.broadcastCollaborationState(context.documentId);
    }
    return plan.response;
  }

  /**
   * Everything a mutation keyed by reviewId needs, read inside the lock: the
   * committed review, its path, and the live working text. A review whose
   * document is closed cannot be decided — closing detaches it to a sidecar.
   */
  private contextForReview(reviewId: string): MutationContext | ReviewFailure {
    const review = this.reviews.findReviewByReviewId(reviewId);
    if (review === undefined) {
      return { ok: false, code: "REVIEW_NOT_FOUND", message: "Review not found." };
    }
    const documentPath = this.deps.authority.resolveDocumentPath(review.documentId);
    const workingText = this.deps.authority.readWorkingText(review.documentId);
    if (documentPath === undefined || workingText === undefined) {
      return {
        ok: false,
        code: "DOCUMENT_CLOSED",
        message: "The reviewed document is no longer open.",
      };
    }
    return { documentId: review.documentId, documentPath, review, workingText };
  }

  /**
   * The caller's own fence: the decision is applied only if the review is
   * still at the generation, and the buffer still holds the bytes, that the
   * reviewer was looking at when they decided.
   *
   * Called with the lock held, before any transition is prepared, because
   * that is the only window in which "the current text" means anything. The
   * generation is checked first: it moves on every review mutation, so a
   * mismatch there names a competing decision, while a text mismatch names
   * an edit — and the reviewer needs to be told which.
   *
   * Only a review comment names no text: it adjudicates nothing and moves
   * no text.
   */
  private checkPrecondition(
    context: MutationContext,
    precondition: ReviewMutationPrecondition | { expectedReviewGeneration: number },
  ): ReviewFailure | undefined {
    if (precondition.expectedReviewGeneration !== context.review.generation) {
      return {
        ok: false,
        code: "REVIEW_GENERATION_MISMATCH",
        message: "This review changed while the action was being applied. Try the action again.",
        actual: { sha256: sha256Text(context.workingText) },
        reviewGeneration: context.review.generation,
      };
    }
    const otherText =
      ("expectedWorkingSha256" in precondition &&
        precondition.expectedWorkingSha256 !== sha256Text(context.workingText)) ||
      ("expectedDocumentVersion" in precondition &&
        precondition.expectedDocumentVersion !==
          (this.deps.authority.readDocumentVersion(context.documentId) ?? null));
    if (otherText) {
      return {
        ok: false,
        code: "REVISION_MISMATCH",
        message: "The document changed while the action was being applied. Try the action again.",
        actual: { sha256: sha256Text(context.workingText) },
        reviewGeneration: context.review.generation,
      };
    }
    return undefined;
  }

  /**
   * The disk fence, checked inside the lock like every other precondition.
   * Drift is terminal: the review is invalidated durably before the refusal
   * is returned, so a crash cannot leave a review that answers proposals
   * against a file that moved underneath it.
   */
  private async checkDiskFence(context: MutationContext): Promise<{ ok: true } | ReviewFailure> {
    if (context.review.invalidated) {
      return { ok: false, code: "REVIEW_INVALIDATED", message: INVALIDATED_REVIEW_MESSAGE };
    }
    let diskText: string;
    try {
      diskText = await this.deps.authority.readDiskText(context.documentPath);
    } catch {
      return await this.commitInvalidation(
        context,
        "Couldn't read the reviewed file from disk, so this review is no longer current.",
      );
    }
    if (sha256Text(normalizeText(diskText)) === context.review.diskFenceSha256) {
      return { ok: true };
    }
    return await this.commitInvalidation(context, INVALIDATED_REVIEW_MESSAGE);
  }

  /**
   * Commit the invalidated review through the same persist-then-commit
   * ordering, and report the drift. Called with the lock already held.
   */
  private async commitInvalidation(
    context: MutationContext,
    message: string,
  ): Promise<ReviewFailure> {
    const invalidated = freezeReview(context.review, context.workingText);
    // The annotations are NOT orphaned here. The buffer is untouched and the
    // document stays open, so every anchor still points at the text it
    // always did; what moved is the file the review was fenced against.
    // Orphaning waits for the reload that actually replaces the bytes.
    try {
      this.writeState(
        context.documentId,
        this.sidecarFor(context.documentId, {
          documentPath: context.documentPath,
          workingText: context.workingText,
          review: invalidated,
        }),
      );
    } catch (error) {
      return persistenceFailure("the drift invalidation", error);
    }
    this.reviews.replaceReview(context.documentId, invalidated);
    this.deps.emit("review.invalidated", {
      reviewId: invalidated.reviewId,
      documentId: context.documentId,
    });
    this.deps.authority.broadcastReviewCleared(context.documentId, invalidated.reviewId);
    return { ok: false, code: "REVIEW_INVALIDATED", message };
  }

  // ==========================================================================
  // Operations
  // ==========================================================================

  /**
   * Submit an ordered claim sequence against a baseline content hash: applied
   * sequentially and atomically (all-or-nothing), one packet per claim.
   *
   * A closed workspace file is acquired first and released again when the
   * submission commits nothing, so a refused proposal leaves the editor
   * exactly as it found it.
   */
  public async submitProposal(input: {
    documentId: string;
    baselineSha256: string;
    claims: ClaimInput[];
    clientRequestId: string;
    expectedReviewGeneration: number;
  }): Promise<SubmittedProposal | ProposalRefusal> {
    return this.withDocumentLock(input.documentId, async () => {
      if (this.deps.authority.resolveDocumentPath(input.documentId) === undefined) {
        return { ok: false as const, code: "DOCUMENT_NOT_FOUND", message: "Document not found." };
      }
      const acquired = await this.deps.authority.acquireDocument(input.documentId);
      const result = await this.applyProposal(input, acquired.documentPath);
      if (
        !result.ok &&
        !acquired.wasAlreadyLoaded &&
        (await this.deps.authority.releaseTemporaryDocument(input.documentId))
      ) {
        // The load attached the annotations of the sidecar. They are on
        // disk (I2), and a document that is not loaded has no state here.
        this.annotationStates.delete(input.documentId);
        this.stored.delete(input.documentId);
      }
      return result;
    });
  }

  private async applyProposal(
    input: {
      documentId: string;
      baselineSha256: string;
      claims: ClaimInput[];
      clientRequestId: string;
      expectedReviewGeneration: number;
    },
    documentPath: string,
  ): Promise<SubmittedProposal | ProposalRefusal> {
    const requestFingerprint = proposalRequestFingerprint({
      documentId: input.documentId,
      baselineSha256: input.baselineSha256,
      expectedReviewGeneration: input.expectedReviewGeneration,
      claims: input.claims,
    });

    // The ledger lives in the review, so a replay is only meaningful while
    // the review that recorded it exists. A review that completed or was
    // discarded retired its clientRequestIds with it, and the replay is then
    // an ordinary new request judged on its own preconditions.
    const activeReview = this.reviews.getReview(input.documentId);
    const prior = activeReview?.submissions.find(
      (submission) => submission.clientRequestId === input.clientRequestId,
    );
    if (prior !== undefined) {
      return prior.requestFingerprint === requestFingerprint
        ? { ok: true, ...prior.response }
        : {
            ok: false,
            code: "IDEMPOTENCY_CONFLICT",
            message: "This request ID was already used for a different proposal.",
          };
    }

    const workingText = this.deps.authority.readWorkingText(input.documentId);
    if (workingText === undefined) {
      return { ok: false, code: "DOCUMENT_CLOSED", message: "Document is no longer open." };
    }

    let diskText: string;
    try {
      diskText = await this.deps.authority.readDiskText(documentPath);
    } catch (err) {
      // A review compares each proposal with the file, so a document whose
      // file is gone or refused takes no proposal until a save writes it.
      return {
        ok: false,
        code: "DOCUMENT_UNREADABLE",
        message:
          `A review needs the file of the document, which cannot be read: ` +
          (err instanceof Error ? err.message : String(err)),
      };
    }
    const diskSha256 = sha256Text(normalizeText(diskText));

    // The baseline hash is the whole external concurrency identity: the
    // patches were built against exactly this text or they were not.
    if (sha256Text(workingText) !== input.baselineSha256) {
      return {
        ok: false,
        code: "REVISION_MISMATCH",
        message: "The document changed after this proposal was prepared.",
      };
    }

    // The ingress fence is the document's last saved bytes, not the current
    // live buffer: an ordinary editor may have unsaved changes when the agent
    // submits, and those changes are precisely what the baseline hash binds.
    // Existing reviews instead fence against the bytes present when they
    // opened.
    if (activeReview === undefined) {
      const savedDiskSha256 = this.deps.authority.readSavedDiskSha256(input.documentId);
      if (savedDiskSha256 !== undefined && diskSha256 !== savedDiskSha256) {
        return {
          ok: false,
          code: "REVISION_MISMATCH",
          message: "The file on disk changed since the editor last saved it.",
        };
      }
    } else if (diskSha256 !== activeReview.diskFenceSha256) {
      return await this.commitInvalidation(
        {
          documentId: input.documentId,
          documentPath,
          review: activeReview,
          workingText,
        },
        "The file changed on disk after this review opened, so this review is no longer current.",
      );
    }

    const currentGeneration = activeReview === undefined ? 0 : activeReview.generation;
    if (input.expectedReviewGeneration !== currentGeneration) {
      return {
        ok: false,
        code: "REVIEW_GENERATION_MISMATCH",
        message:
          "This review changed while the proposal was being applied. Read the current review state and try again.",
      };
    }

    // The transition opens the review when none exists, so a sequence that
    // does not apply produces no plan and leaves nothing behind.
    const plan = prepareProposalSubmission({
      review: activeReview,
      documentId: input.documentId,
      documentPath,
      workingText,
      diskSha256,
      claims: input.claims,
      clientRequestId: input.clientRequestId,
      requestFingerprint,
    });
    if (isTransitionError(plan)) {
      return plan;
    }

    const prepared = this.deps.authority.prepareWorkingTextReplacement(
      input.documentId,
      plan.nextWorkingText,
    );

    // The claim sequence and the packet list are index-aligned, so claim k's
    // addressed annotations belong to packet k. Linkage is prepared here,
    // after the review plan, because packet ids do not exist before it; that
    // costs nothing, because both plans are values and the single write
    // below is the only thing that can make either of them true.
    const annotationState = this.annotationStates.get(input.documentId);
    const mapped =
      prepared.change === undefined || annotationState === undefined
        ? undefined
        : prepareAnnotationMappingThroughOwnerEdit(
            annotationState.annotations,
            prepared.change.changes,
          );
    const linkage = prepareAnnotationProposalLinkage({
      annotations: mapped?.nextAnnotations ?? annotationState?.annotations ?? emptyAnnotationSet(),
      reviewId: plan.nextReview.reviewId,
      links: plan.response.packetIds.map((packetId, index) => ({
        packetId,
        annotationIds: input.claims[index]?.addressesAnnotationIds ?? [],
      })),
    });
    if (linkage !== undefined && isTransitionError(linkage)) {
      return { ok: false, code: linkage.code, message: linkage.message };
    }
    const nextAnnotations = linkage?.nextAnnotations ?? mapped?.nextAnnotations;

    try {
      this.writeState(
        input.documentId,
        this.sidecarFor(input.documentId, {
          documentPath,
          workingText: plan.nextWorkingText,
          review: plan.nextReview,
          annotations: nextAnnotations,
        }),
      );
    } catch (error) {
      return persistenceFailure("the proposal", error);
    }
    this.reviews.replaceReview(input.documentId, plan.nextReview);
    if (nextAnnotations !== undefined && annotationState !== undefined) {
      this.commitAnnotations(input.documentId, {
        ...annotationState,
        annotations: nextAnnotations,
      });
    }
    this.deps.authority.commitWorkingTextReplacement(prepared);
    // A document without annotations maps and links nothing, so those steps
    // are absent and contribute no events.
    const events = [...plan.events];
    if (mapped !== undefined) {
      events.push(...mapped.events);
    }
    if (linkage !== undefined) {
      events.push(...linkage.events);
    }
    for (const draft of events) {
      this.deps.emit(draft.event, draft.payload);
    }
    this.deps.authority.broadcastCollaborationState(input.documentId);
    return { ok: true, ...plan.response };
  }

  /**
   * Apply one accept/reject decision to a review chunk. The renderer's
   * buttons and the HTTP API both land here, so no pane ever mutates review
   * state and there is no pane report to reconcile.
   */
  public async decideChunk(
    reviewId: string,
    chunkId: string,
    decision: ChunkDecision,
    precondition: ReviewMutationPrecondition,
  ): Promise<ChunkDecisionResponse | ReviewFailure> {
    return this.runKeyedByReview(reviewId, async (context) => {
      const fence = await this.checkDiskFence(context);
      if (!fence.ok) {
        return fence;
      }
      const stale = this.checkPrecondition(context, precondition);
      if (stale !== undefined) {
        return stale;
      }
      return this.commitReviewMutation(context, () => {
        const plan = prepareChunkDecision({
          review: context.review,
          workingText: context.workingText,
          chunkId,
          decision,
        });
        if (isTransitionError(plan)) {
          if (plan.code === "CHUNK_NOT_FOUND") {
            // The caller used an id that is not outstanding. Re-broadcast so
            // every pane redraws from current state.
            this.deps.warn(`Chunk decision refused for ${context.documentPath}: ${plan.message}`);
            this.deps.authority.broadcastCollaborationState(context.documentId);
          }
          return { ok: false, code: plan.code, message: plan.message };
        }
        return plan;
      });
    });
  }

  /**
   * Attach a comment to one outstanding chunk without deciding it. Fenced
   * like a decision so a note formed against a stale pane must refuse.
   */
  public async commentChunk(
    reviewId: string,
    chunkId: string,
    text: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<ChunkCommentResponse | ReviewFailure> {
    return this.runKeyedByReview(reviewId, async (context) => {
      const fence = await this.checkDiskFence(context);
      if (!fence.ok) {
        return fence;
      }
      const stale = this.checkPrecondition(context, precondition);
      if (stale !== undefined) {
        return stale;
      }
      return await this.commitReviewMutation(context, () => {
        const plan = prepareChunkComment({
          review: context.review,
          workingText: context.workingText,
          chunkId,
          text,
        });
        return isTransitionError(plan)
          ? { ok: false, code: plan.code, message: plan.message }
          : plan;
      });
    });
  }

  /**
   * Accept every outstanding chunk at once — the mirror of clearReview, which
   * is mass reject. The document text does not change, so nothing is applied.
   */
  public async acceptAllChunks(
    reviewId: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<AcceptAllChunksResponse | ReviewFailure> {
    return this.runKeyedByReview(reviewId, async (context) => {
      const fence = await this.checkDiskFence(context);
      if (!fence.ok) {
        return fence;
      }
      const stale = this.checkPrecondition(context, precondition);
      if (stale !== undefined) {
        return stale;
      }
      return await this.commitReviewMutation(context, () => {
        const plan = prepareAcceptAll({
          review: context.review,
          workingText: context.workingText,
        });
        return isTransitionError(plan)
          ? { ok: false, code: plan.code, message: plan.message }
          : plan;
      });
    });
  }

  /**
   * Accept every outstanding chunk for a workspace document, whether its
   * review is currently attached to an editor buffer or detached in a
   * collaboration sidecar. Detached acceptance never opens a renderer pane
   * and never installs a temporary document in the authority.
   */
  public async acceptAllWorkspaceChunks(input: {
    documentId: string;
    documentPath: string;
    reviewId: string;
    precondition: ReviewMutationPrecondition;
  }): Promise<AcceptAllChunksResponse | ReviewFailure> {
    const active = this.reviews.findReviewByReviewId(input.reviewId);
    if (active !== undefined) {
      if (active.documentId !== input.documentId || active.documentPath !== input.documentPath) {
        return { ok: false, code: "REVIEW_NOT_FOUND", message: "Review not found." };
      }
      return await this.acceptAllChunks(input.reviewId, input.precondition);
    }

    return await this.withDocumentLock(input.documentId, async () => {
      const sidecar = this.store.read(input.documentPath);
      if (
        sidecar?.review === null ||
        sidecar === undefined ||
        sidecar.review.reviewId !== input.reviewId
      ) {
        return { ok: false, code: "REVIEW_NOT_FOUND", message: "Review not found." };
      }

      const review = reviewFromSidecar(input.documentId, sidecar);
      const context: MutationContext = {
        documentId: input.documentId,
        documentPath: input.documentPath,
        review,
        workingText: sidecar.workingText,
      };
      let diskText: string;
      try {
        diskText = await this.deps.authority.readDiskText(input.documentPath);
      } catch {
        return {
          ok: false,
          code: "REVIEW_INVALIDATED",
          message: "The reviewed document could not be read from disk.",
        };
      }
      if (review.invalidated) {
        return { ok: false, code: "REVIEW_INVALIDATED", message: INVALIDATED_REVIEW_MESSAGE };
      }
      if (sha256Text(normalizeText(diskText)) !== review.diskFenceSha256) {
        try {
          this.writeState(
            input.documentId,
            collaborationSidecar({
              documentPath: sidecar.documentPath,
              workingText: sidecar.workingText,
              diskFenceSha256: sidecar.diskFenceSha256,
              review: freezeReview(review, sidecar.workingText),
              endedReview: undefined,
              annotations: sidecar.annotations,
              pendingSave: sidecar.pendingSave,
            }),
          );
        } catch (error) {
          return persistenceFailure("the drift invalidation", error);
        }
        this.deps.emit("review.invalidated", {
          reviewId: review.reviewId,
          documentId: input.documentId,
        });
        return { ok: false, code: "REVIEW_INVALIDATED", message: INVALIDATED_REVIEW_MESSAGE };
      }

      const stale = this.checkPrecondition(context, input.precondition);
      if (stale !== undefined) {
        return stale;
      }
      const plan = prepareAcceptAll({ review, workingText: sidecar.workingText });
      if (isTransitionError(plan)) {
        return { ok: false, code: plan.code, message: plan.message };
      }

      try {
        this.writeState(
          input.documentId,
          collaborationSidecar({
            documentPath: sidecar.documentPath,
            workingText: plan.nextWorkingText,
            diskFenceSha256: sidecar.diskFenceSha256,
            review: plan.nextReview,
            endedReview: undefined,
            annotations: sidecar.annotations,
            pendingSave: sidecar.pendingSave,
          }),
        );
      } catch (error) {
        return persistenceFailure("the workspace review acceptance", error);
      }
      for (const draft of plan.events) {
        this.deps.emit(draft.event, draft.payload);
      }
      return plan.response;
    });
  }

  /**
   * Reapply a frozen review to the current text: the live buffer when the
   * document is open, the file on disk when it is closed. Suggestions whose
   * text survives are live again; the rest are withdrawn (prepareReapply).
   */
  public async reapplyReview(
    input: ReviewRecoveryInput,
  ): Promise<ReapplyReviewResponse | ReviewFailure> {
    return this.withDocumentLock(input.documentId, async () => {
      const located = await this.locateRecoverableReview(input);
      if ("ok" in located) {
        return located;
      }
      const { review, diskText, attached } = located;
      const diskSha256 = sha256Text(diskText);
      const currentText = attached ? located.workingText : diskText;
      const plan = prepareReapply({ review, currentText, diskSha256 });
      if (isTransitionError(plan)) {
        return plan;
      }
      const nextReview = plan.nextReview;

      if (attached) {
        const annotationState = this.annotationStates.get(input.documentId);
        try {
          this.writeState(
            input.documentId,
            this.sidecarFor(input.documentId, {
              documentPath: input.documentPath,
              workingText: currentText,
              review: nextReview,
              diskFenceSha256: diskSha256,
            }),
          );
        } catch (error) {
          return persistenceFailure("the review reapply", error);
        }
        this.reviews.replaceReview(input.documentId, nextReview);
        if (annotationState !== undefined) {
          this.commitAnnotations(input.documentId, {
            ...annotationState,
            diskFenceSha256: diskSha256,
          });
        }
        for (const draft of plan.events) {
          this.deps.emit(draft.event, draft.payload);
        }
        this.deps.authority.broadcastCollaborationState(input.documentId);
        return plan.response;
      }

      // The annotations of a closed file index its stored working text. When
      // the file on disk says something else, no change set carries them
      // across, and they are orphaned exactly as on a drifted reopen.
      const { sidecar } = located;
      const annotationPlan =
        sidecar.workingText === diskText
          ? undefined
          : prepareAnnotationOrphaning(sidecar.annotations, "external-drift");
      try {
        this.writeState(
          input.documentId,
          collaborationSidecar({
            documentPath: input.documentPath,
            workingText: diskText,
            diskFenceSha256: diskSha256,
            review: nextReview,
            endedReview: undefined,
            annotations: annotationPlan?.nextAnnotations ?? sidecar.annotations,
          }),
        );
      } catch (error) {
        return persistenceFailure("the review reapply", error);
      }
      for (const draft of [...plan.events, ...(annotationPlan?.events ?? [])]) {
        this.deps.emit(draft.event, draft.payload);
      }
      return plan.response;
    });
  }

  /**
   * Remove a frozen review and keep the file as it is. The owner's explicit
   * decision; a current review is cleared or decided instead.
   */
  public async discardInvalidatedReview(
    input: ReviewRecoveryInput,
  ): Promise<DiscardReviewResponse | ReviewFailure> {
    return this.withDocumentLock(input.documentId, async () => {
      const located = await this.locateRecoverableReview(input);
      if ("ok" in located) {
        return located;
      }
      const { review } = located;
      if (!review.invalidated) {
        return {
          ok: false,
          code: "REVIEW_NOT_INVALIDATED",
          message: "This review is still current. Clear it to reject its suggestions.",
        };
      }
      // A closed document with an undecided proposal keeps the text of its
      // file. Text that the author accepted and did not save stays stored,
      // as the buffer of an open document keeps it.
      const keepsFileText =
        !located.attached &&
        (located.sidecar.workingText === located.diskText ||
          review.suggestions.some((suggestion) => suggestion.state === "proposed"));
      const orphaned =
        keepsFileText && located.sidecar.workingText !== located.diskText
          ? prepareAnnotationOrphaning(located.sidecar.annotations, "external-drift")
          : undefined;
      try {
        this.writeState(
          input.documentId,
          located.attached
            ? this.sidecarFor(input.documentId, {
                documentPath: input.documentPath,
                workingText: located.workingText,
                review: undefined,
                diskFenceSha256: sha256Text(located.diskText),
              })
            : collaborationSidecar({
                documentPath: input.documentPath,
                workingText: keepsFileText ? located.diskText : located.sidecar.workingText,
                diskFenceSha256: keepsFileText
                  ? sha256Text(located.diskText)
                  : located.sidecar.diskFenceSha256,
                review: undefined,
                endedReview: review,
                annotations: orphaned?.nextAnnotations ?? located.sidecar.annotations,
                pendingSave: keepsFileText ? undefined : located.sidecar.pendingSave,
              }),
        );
      } catch (error) {
        return persistenceFailure("the review discard", error);
      }
      for (const draft of orphaned?.events ?? []) {
        this.deps.emit(draft.event, draft.payload);
      }
      this.deps.emit("review.discarded", {
        reviewId: review.reviewId,
        documentId: input.documentId,
      });
      if (located.attached) {
        this.endReview(input.documentId, review);
        this.deps.authority.broadcastReviewCleared(input.documentId, review.reviewId);
      }
      return { ok: true, reviewId: review.reviewId, documentId: input.documentId };
    });
  }

  /**
   * Hand a frozen review back to its agent: a review comment asking it to
   * reapply or resubmit. The review stays frozen, and the comment reaches the
   * agent's event long-poll as review.commented.
   */
  public async returnInvalidatedReview(
    input: ReviewRecoveryInput,
  ): Promise<AddReviewCommentResponse | ReviewFailure> {
    return this.withDocumentLock(input.documentId, async () => {
      const located = await this.locateRecoverableReview(input);
      if ("ok" in located) {
        return located;
      }
      if (!located.review.invalidated) {
        return {
          ok: false,
          code: "REVIEW_NOT_INVALIDATED",
          message: "This review is still current, so there is nothing to return.",
        };
      }
      const workingText = located.attached ? located.workingText : located.sidecar.workingText;
      const plan = prepareReviewComment({
        review: located.review,
        workingText,
        text: RETURNED_REVIEW_COMMENT,
      });
      const nextReview = plan.nextReview;
      try {
        this.writeState(
          input.documentId,
          located.attached
            ? this.sidecarFor(input.documentId, {
                documentPath: input.documentPath,
                workingText,
                review: nextReview,
                diskFenceSha256: nextReview.diskFenceSha256,
              })
            : collaborationSidecar({
                documentPath: input.documentPath,
                workingText,
                diskFenceSha256: located.sidecar.diskFenceSha256,
                review: nextReview,
                endedReview: undefined,
                annotations: located.sidecar.annotations,
                pendingSave: located.sidecar.pendingSave,
              }),
        );
      } catch (error) {
        return persistenceFailure("the review return", error);
      }
      if (located.attached) {
        this.reviews.replaceReview(input.documentId, nextReview);
        this.deps.authority.broadcastCollaborationState(input.documentId);
      }
      for (const draft of plan.events) {
        this.deps.emit(draft.event, draft.payload);
      }
      return plan.response;
    });
  }

  /**
   * The review a recovery action names, attached to its open document or
   * stored in the closed file's sidecar, with the file as it is on disk and
   * the caller's generation checked. Called with the document lock held.
   */
  private async locateRecoverableReview(
    input: ReviewRecoveryInput,
  ): Promise<RecoverableReview | ReviewFailure> {
    const notFound: ReviewFailure = {
      ok: false,
      code: "REVIEW_NOT_FOUND",
      message: "Review not found.",
    };
    const active = this.reviews.findReviewByReviewId(input.reviewId);
    const sidecar = active === undefined ? this.store.read(input.documentPath) : undefined;
    const review =
      active ??
      (sidecar?.review?.reviewId === input.reviewId
        ? reviewFromSidecar(input.documentId, sidecar)
        : undefined);
    if (
      review === undefined ||
      review.documentId !== input.documentId ||
      review.documentPath !== input.documentPath
    ) {
      return notFound;
    }
    if (review.generation !== input.expectedReviewGeneration) {
      return {
        ok: false,
        code: "REVIEW_GENERATION_MISMATCH",
        message:
          "This review changed while the recovery action was being applied. Read the current review state and try again.",
        reviewGeneration: review.generation,
      };
    }
    let diskText: string;
    try {
      diskText = normalizeText(await this.deps.authority.readDiskText(input.documentPath));
    } catch (error) {
      return {
        ok: false,
        code: "DOCUMENT_NOT_FOUND",
        message: `The reviewed file could not be read from disk: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (active === undefined) {
      return { attached: false, review, diskText, sidecar: sidecar! };
    }
    const workingText = this.deps.authority.readWorkingText(input.documentId);
    if (workingText === undefined) {
      throw new Error(`Review ${input.reviewId} is attached to a document that is not open`);
    }
    return { attached: true, review, diskText, workingText };
  }

  /** Clear every unresolved suggestion: mass reject, ending review mode. */
  public async clearReview(
    reviewId: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<ClearReviewResponse | ReviewFailure> {
    return this.runKeyedByReview(reviewId, async (context) => {
      const fence = await this.checkDiskFence(context);
      if (!fence.ok) {
        return fence;
      }
      const stale = this.checkPrecondition(context, precondition);
      if (stale !== undefined) {
        return stale;
      }
      return await this.commitReviewMutation(
        context,
        () => prepareClear({ review: context.review, workingText: context.workingText }),
        { broadcast: "cleared" },
      );
    });
  }

  /** Add a review-level comment through the provider-owned review state. */
  public async addReviewComment(
    reviewId: string,
    text: string,
    expectedReviewGeneration: number,
  ): Promise<AddReviewCommentResponse | ReviewFailure> {
    return this.runKeyedByReview(reviewId, async (context) => {
      const stale = this.checkPrecondition(context, { expectedReviewGeneration });
      if (stale !== undefined) {
        return stale;
      }
      return await this.commitReviewMutation(context, () =>
        prepareReviewComment({
          review: context.review,
          workingText: context.workingText,
          text,
        }),
      );
    });
  }

  /**
   * Retract a proposal packet. Keyed by packetId, so the owning review is
   * found first and the lock is taken on its document.
   */
  public async retractProposal(
    packetId: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<RetractProposalResponse | (ReviewFailure & { reviewId: string }) | ProposalNotFound> {
    // The reviews of open documents and their packets are few; a scan is
    // cheaper to keep correct than an index every mutation must maintain.
    const owner = this.reviews
      .listReviews()
      .find((candidate) => candidate.packets.some((packet) => packet.packetId === packetId));
    if (owner === undefined) {
      return await this.refuseRetractionWithoutLiveReview(packetId);
    }
    return await this.withDocumentLock(owner.documentId, async () => {
      const context = this.contextForReview(owner.reviewId);
      if ("ok" in context) {
        return { ...context, reviewId: owner.reviewId };
      }
      const fence = await this.checkDiskFence(context);
      if (!fence.ok) {
        return { ...fence, reviewId: owner.reviewId };
      }
      const stale = this.checkPrecondition(context, precondition);
      if (stale !== undefined) {
        return { ...stale, reviewId: owner.reviewId };
      }
      const result = await this.commitReviewMutation(
        context,
        () => {
          const plan = prepareRetraction({
            review: context.review,
            workingText: context.workingText,
            packetId,
          });
          return isTransitionError(plan)
            ? { ok: false, code: plan.code, message: plan.message }
            : plan;
        },
        { by: "agent" },
      );
      if (!("ok" in result) || result.ok) {
        return result;
      }
      // Another call retracted the packet after the lookup above.
      if (result.code === "PROPOSAL_NOT_FOUND") {
        return { ok: false, code: result.code, message: result.message };
      }
      return { ...result, reviewId: context.review.reviewId };
    });
  }

  /**
   * GET /v1/reviews/{id}/packets gives the packet ids of a review of a
   * closed document, so a retraction of such a packet names that review
   * and the closed file. A packet that no review holds is not found.
   */
  private async refuseRetractionWithoutLiveReview(
    packetId: string,
  ): Promise<(ReviewFailure & { reviewId: string }) | ProposalNotFound> {
    const sidecar = this.store.findReviewOfPacket(packetId);
    if (
      sidecar === undefined ||
      !holdsReview(sidecar) ||
      this.deps.authority.isDocumentOpen(sidecar.documentPath)
    ) {
      return { ok: false, code: "PROPOSAL_NOT_FOUND", message: "Proposal not found." };
    }
    return {
      ok: false,
      code: "DOCUMENT_CLOSED",
      message: `The reviewed document ${sidecar.documentPath} is closed. Open it before retracting this proposal.`,
      reviewId: sidecar.review.reviewId,
    };
  }

  // ==========================================================================
  // Annotation operations
  // ==========================================================================

  /**
   * The one ordering every annotation mutation of an open document obeys,
   * and the twin of commitReviewMutation above.
   *
   * `prepare` is pure and may refuse; a refusal reaches the caller having
   * touched nothing, because the only thing that can make a plan true is the
   * write below it. The committed set is replaced only after that write
   * returns, which is invariant I2: no annotation is visible in memory that
   * is not already on disk.
   *
   * The review is read here and written back UNCHANGED, so a document that
   * is under review keeps it across an annotation mutation. That is the
   * other half of one sidecar, one write.
   */
  private async commitAnnotationMutation<Response>(
    documentId: string,
    prepare: AnnotationMutationPrepare<Response>,
  ): Promise<Response | AnnotationFailure> {
    return this.withDocumentLock(documentId, async () => {
      const documentPath = this.deps.authority.resolveDocumentPath(documentId);
      const workingText = this.deps.authority.readWorkingText(documentId);
      if (documentPath === undefined || workingText === undefined) {
        return {
          ok: false as const,
          code: "DOCUMENT_CLOSED" as const,
          message: "The document containing this annotation is no longer open.",
        };
      }
      return await this.commitOpenDocumentAnnotationMutation(
        documentId,
        documentPath,
        workingText,
        prepare,
      );
    });
  }

  /**
   * An annotation mutation that also reaches a closed document. An open
   * document takes the ordering of commitAnnotationMutation; a closed one
   * has no editor state, so its sidecar is both what `prepare` reads and
   * what the mutation writes.
   */
  private async commitAnnotationMutationOnOpenOrClosedDocument<Response>(
    documentId: string,
    prepare: AnnotationMutationPrepare<Response>,
  ): Promise<Response | AnnotationFailure> {
    return this.withDocumentLock(documentId, async () => {
      const documentPath = this.deps.authority.resolveDocumentPath(documentId);
      if (documentPath === undefined) {
        return {
          ok: false as const,
          code: "DOCUMENT_NOT_FOUND" as const,
          message: "The document containing this annotation was not found.",
        };
      }
      const workingText = this.deps.authority.readWorkingText(documentId);
      if (workingText === undefined) {
        return await this.commitClosedDocumentAnnotationMutation(documentId, documentPath, prepare);
      }
      return await this.commitOpenDocumentAnnotationMutation(
        documentId,
        documentPath,
        workingText,
        prepare,
      );
    });
  }

  /** Runs under the document lock of its caller. */
  private async commitOpenDocumentAnnotationMutation<Response>(
    documentId: string,
    documentPath: string,
    workingText: string,
    prepare: AnnotationMutationPrepare<Response>,
  ): Promise<Response | AnnotationFailure> {
    const normalized = normalizeText(workingText);
    const state = this.annotationStates.get(documentId);
    const plan = prepare({
      documentPath,
      workingText: normalized,
      annotations: state?.annotations ?? emptyAnnotationSet(),
    });
    if (isTransitionError(plan)) {
      return { ok: false as const, code: plan.code, message: plan.message };
    }

    const review = this.reviews.getReview(documentId);
    // The working text of an open document comes from the bytes that the
    // editor last loaded or saved, and a save moves the fence. The file
    // itself is not read: it can be gone while the document stays open.
    const diskFenceSha256 =
      state?.diskFenceSha256 ??
      review?.diskFenceSha256 ??
      this.deps.authority.readSavedDiskSha256(documentId);
    if (diskFenceSha256 === undefined) {
      throw new Error(`The open document ${documentPath} has no saved text`);
    }

    try {
      this.writeState(
        documentId,
        this.sidecarFor(documentId, {
          documentPath,
          workingText: normalized,
          review,
          annotations: plan.nextAnnotations,
          diskFenceSha256,
        }),
      );
    } catch (error) {
      return persistenceFailure("the annotation change", error);
    }

    // The entry stays even when the last annotation goes: the generation a
    // client just read has to keep meaning what it meant, and a counter
    // that restarted at zero would answer a stale fence as a fresh one.
    // Closing the document is what retires it.
    this.commitAnnotations(documentId, {
      documentPath,
      diskFenceSha256,
      annotations: plan.nextAnnotations,
    });
    for (const draft of plan.events) {
      this.deps.emit(draft.event, draft.payload);
    }
    this.deps.authority.broadcastCollaborationState(documentId);
    return plan.response;
  }

  /** Runs under the document lock of its caller. */
  private async commitClosedDocumentAnnotationMutation<Response>(
    documentId: string,
    documentPath: string,
    prepare: AnnotationMutationPrepare<Response>,
  ): Promise<Response | AnnotationFailure> {
    const sidecar = this.store.read(documentPath);
    if (sidecar === undefined) {
      return {
        ok: false as const,
        code: "ANNOTATION_NOT_FOUND" as const,
        message: "The annotation is no longer present.",
      };
    }
    const plan = prepare({
      documentPath,
      workingText: sidecar.workingText,
      annotations: sidecar.annotations,
    });
    if (isTransitionError(plan)) {
      return { ok: false as const, code: plan.code, message: plan.message };
    }
    try {
      this.writeState(documentId, { ...sidecar, annotations: plan.nextAnnotations });
    } catch (error) {
      return persistenceFailure("the annotation change", error);
    }
    for (const draft of plan.events) {
      this.deps.emit(draft.event, draft.payload);
    }
    return plan.response;
  }

  /** The refusal of a range that its caller took from another version of the text. */
  private rangeInOtherText(input: {
    documentId: string;
    expectedDocumentVersion?: number;
  }): AnnotationFailure | undefined {
    const { documentId, expectedDocumentVersion } = input;
    return expectedDocumentVersion === undefined ||
      expectedDocumentVersion === this.deps.authority.readDocumentVersion(documentId)
      ? undefined
      : {
          ok: false,
          code: "REVISION_MISMATCH",
          message: "The document changed while the action was being applied. Try the action again.",
        };
  }

  /** The owner comments on a stretch of the document. */
  public async createAnnotation(input: {
    documentId: string;
    actor: AnnotationActor;
    from: number;
    to: number;
    instruction: string;
    expectedAnnotationGeneration: number;
    /** The version of the text that the range is in, from a caller that read the text before. */
    expectedDocumentVersion?: number;
  }): Promise<TextAnnotation | AnnotationFailure> {
    return this.commitAnnotationMutation(
      input.documentId,
      (context) =>
        this.rangeInOtherText(input) ??
        prepareAnnotationCreation({
          annotations: context.annotations,
          actor: input.actor,
          documentId: input.documentId,
          workingText: context.workingText,
          from: input.from,
          to: input.to,
          instruction: input.instruction,
          expectedAnnotationGeneration: input.expectedAnnotationGeneration,
        }),
    );
  }

  /** One more turn of a thread, from either side. */
  public async addAnnotationMessage(input: {
    documentId: string;
    annotationId: string;
    actor: AnnotationActor;
    text: string;
    clientRequestId?: string;
    markActed?: boolean;
    expectedAnnotationGeneration: number;
  }): Promise<AnnotationMessage | AnnotationFailure> {
    return this.commitAnnotationMutationOnOpenOrClosedDocument(input.documentId, (context) =>
      prepareAnnotationMessage({
        annotations: context.annotations,
        actor: input.actor,
        annotationId: input.annotationId,
        text: input.text,
        clientRequestId: input.clientRequestId,
        markActed: input.markActed,
        expectedAnnotationGeneration: input.expectedAnnotationGeneration,
      }),
    );
  }

  public async resolveAnnotation(input: {
    documentId: string;
    annotationId: string;
    actor: AnnotationActor;
    expectedAnnotationGeneration: number;
  }): Promise<TextAnnotation | AnnotationFailure> {
    return this.commitAnnotationMutation(input.documentId, (context) =>
      prepareAnnotationResolution({ ...input, annotations: context.annotations }),
    );
  }

  public async reopenAnnotation(input: {
    documentId: string;
    annotationId: string;
    actor: AnnotationActor;
    expectedAnnotationGeneration: number;
  }): Promise<TextAnnotation | AnnotationFailure> {
    return this.commitAnnotationMutation(input.documentId, (context) =>
      prepareAnnotationReopen({ ...input, annotations: context.annotations }),
    );
  }

  /**
   * Resolve the document's open annotations in one batch: one generation
   * bump, one sidecar write, whatever the document is open or closed (a
   * closed document's threads live only in its sidecar). `scope` picks
   * acted-only remediation results or every open thread.
   */
  public async resolveActedAnnotations(input: {
    documentId: string;
    actor: AnnotationActor;
    expectedAnnotationGeneration: number;
    scope: "acted" | "open";
  }): Promise<TextAnnotation[] | AnnotationFailure> {
    return this.commitAnnotationMutationOnOpenOrClosedDocument(input.documentId, (context) =>
      prepareAnnotationBulkResolution({
        annotations: context.annotations,
        actor: input.actor,
        expectedAnnotationGeneration: input.expectedAnnotationGeneration,
        scope: input.scope,
      }),
    );
  }

  /** Delete every resolved annotation of the document in one batch. */
  public async deleteResolvedAnnotations(input: {
    documentId: string;
    actor: AnnotationActor;
    expectedAnnotationGeneration: number;
  }): Promise<TextAnnotation[] | AnnotationFailure> {
    return this.commitAnnotationMutationOnOpenOrClosedDocument(input.documentId, (context) =>
      prepareAnnotationResolvedCleanup({
        annotations: context.annotations,
        actor: input.actor,
        expectedAnnotationGeneration: input.expectedAnnotationGeneration,
      }),
    );
  }

  public async deleteAnnotation(input: {
    documentId: string;
    annotationId: string;
    actor: AnnotationActor;
    expectedAnnotationGeneration: number;
  }): Promise<TextAnnotation | AnnotationFailure> {
    return this.commitAnnotationMutation(input.documentId, (context) =>
      prepareAnnotationDeletion({ ...input, annotations: context.annotations }),
    );
  }

  /** The owner points an orphaned or collapsed anchor at a new range. */
  public async reattachAnnotation(input: {
    documentId: string;
    annotationId: string;
    actor: AnnotationActor;
    from: number;
    to: number;
    expectedAnnotationGeneration: number;
    /** The version of the text that the range is in, from a caller that read the text before. */
    expectedDocumentVersion?: number;
  }): Promise<TextAnnotation | AnnotationFailure> {
    return this.commitAnnotationMutation(
      input.documentId,
      (context) =>
        this.rangeInOtherText(input) ??
        prepareAnnotationReattachment({
          annotations: context.annotations,
          actor: input.actor,
          annotationId: input.annotationId,
          from: input.from,
          to: input.to,
          workingText: context.workingText,
          expectedAnnotationGeneration: input.expectedAnnotationGeneration,
        }),
    );
  }

  /**
   * External disk drift observed by the watchdog. The review stops accepting
   * proposals; both the live editor content and the external disk content are
   * preserved.
   */
  public async invalidateOnDiskDrift(documentId: string): Promise<void> {
    await this.withDocumentLock(documentId, async () => {
      const review = this.reviews.getReview(documentId);
      const documentPath = this.deps.authority.resolveDocumentPath(documentId);
      const workingText = this.deps.authority.readWorkingText(documentId);
      if (
        review === undefined ||
        review.invalidated ||
        documentPath === undefined ||
        workingText === undefined
      ) {
        return;
      }
      const failure = await this.commitInvalidation(
        { documentId, documentPath, review, workingText },
        "The document changed on disk.",
      );
      if (failure.code === "PERSISTENCE_FAILED") {
        // Nothing was committed, so the review is still live and still
        // answering. The watchdog has no caller to refuse; say so loudly.
        this.deps.warn(failure.message);
      }
    });
  }

  private async runKeyedByReview<T>(
    reviewId: string,
    run: (context: MutationContext) => Promise<T | ReviewFailure>,
  ): Promise<T | ReviewFailure> {
    const located = this.reviews.findReviewByReviewId(reviewId);
    if (located === undefined) {
      return { ok: false, code: "REVIEW_NOT_FOUND", message: "Review not found." };
    }
    return await this.withDocumentLock(located.documentId, async () => {
      const context = this.contextForReview(reviewId);
      if ("ok" in context) {
        return context;
      }
      return await run(context);
    });
  }
}
