/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReviewDiffStore
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Committed review state, and the read projections over it.
 *                  One active review per document, keyed by documentId (not
 *                  path).
 *
 *                  Suggestions are the stored review entities. Their stable
 *                  identities, anchors, and restorations drive every read.
 *
 *                  The store decides nothing. Transitions live in
 *                  review-transitions.ts and are pure; the caller commits a
 *                  plan by calling replaceReview or removeReview. That split
 *                  is what lets a refused mutation leave no residue: no
 *                  state was touched to begin with, so there is nothing to
 *                  unwind, and no ordering of cleanup to get right.
 *
 * END HEADER
 */

import { Text } from "@codemirror/state";
import { annotationLinesById } from "@common/util/annotation-place";
import type { OutstandingChunk, ProposalPacket, ReviewState } from "@dts/common/agent-api";
import type { DocumentCollaborationSession } from "@dts/common/document-collaboration";
import type {
  ActiveReviewState,
  ChunkComment,
  ReviewPacket,
  ReviewSuggestion,
} from "@dts/common/review-domain";
import type { AnnotationSet, TextAnnotation } from "@dzack/pandoc-editor/types/annotation-domain";
import type { ReviewDiffSession } from "@dzack/pandoc-editor/types/review-diff";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { createPatch } from "diff";
import { assertValidAnnotationSet } from "./annotation-domain-validation";
import { settleProposalActions } from "./annotation-transitions";
import type {
  CollaborationSidecarData,
  PersistedReviewState,
} from "./collaboration-sidecar-schema";

/** A sidecar known, at the type level, to carry an open review. */
export type ReviewBearingSidecar = CollaborationSidecarData & { review: PersistedReviewState };

// ============================================================================
// Persisted shape
// ============================================================================

/** What a status read reports about one review. */
export interface ReviewStatus {
  reviewId: string;
  state: ReviewState;
  generation: number;
  unresolvedChunks: number;
  packetCount: number;
}

// ============================================================================
// Shared primitives
// ============================================================================

export function normalizeText(content: string): string {
  return content
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\n\r|\n|\r/g)
    .join("\n");
}

/**
 * The identity of a proposal request: what makes a replayed clientRequestId
 * the SAME request rather than a conflicting reuse of the id. Serialization
 * is a fixed literal field order — including inside each claim, because the
 * claim objects arrive from JSON and their key order is the client's, not
 * ours. Nothing here needs a general canonical-JSON framework.
 */
export function proposalRequestFingerprint(request: {
  documentId: string;
  baselineSha256: string;
  expectedReviewGeneration: number;
  claims: ReadonlyArray<{
    description: string;
    patch: string;
    addressesAnnotationIds?: readonly string[];
  }>;
}): string {
  return sha256Text(
    JSON.stringify({
      documentId: request.documentId,
      baselineSha256: request.baselineSha256,
      expectedReviewGeneration: request.expectedReviewGeneration,
      // Which annotations a claim answers is part of what the request says,
      // so two requests that link differently are different requests. The
      // key is omitted when nothing is addressed, because a claim that
      // addresses nothing and one that addresses an empty list are the same
      // claim and must hash alike.
      claims: request.claims.map((claim) => ({
        description: claim.description,
        patch: claim.patch,
        ...((claim.addressesAnnotationIds ?? []).length === 0
          ? {}
          : { addressesAnnotationIds: [...claim.addressesAnnotationIds!] }),
      })),
    }),
  );
}

/**
 * A stored packet as the API publishes it: the ledger entry alone. The
 * attribution spans are internal, and the patch format is a constant of the
 * contract rather than a per-packet fact.
 */
export function toWirePacket(packet: ReviewPacket): ProposalPacket {
  return {
    packetId: packet.packetId,
    reviewId: packet.reviewId,
    clientRequestId: packet.clientRequestId,
    description: packet.description,
    appliedAt: packet.appliedAt,
    patchFormat: "unified-diff",
    patch: packet.patch,
    applicationGeneration: packet.applicationGeneration,
  };
}

/**
 * The one review-state rule, shared by the live store and the sidecar-backed
 * listing so an attached and a detached review with the same facts can never
 * classify differently.
 */
export function classifyReviewState(invalidated: boolean, unresolvedChunks: number): ReviewState {
  if (invalidated) {
    return "invalidated";
  }
  return unresolvedChunks === 0 ? "resolved-awaiting-save" : "active";
}

/**
 * The composite unresolved patch of a review, from the reference text to the
 * working text. The one
 * owner of that computation, so the live store and a detached review read
 * from its sidecar cannot answer different diffs for the same two texts.
 */
export function reviewReferenceText(
  suggestions: readonly ReviewSuggestion[],
  workingText: string,
): string {
  const operations = suggestions
    .filter((suggestion) => suggestion.state === "proposed")
    .flatMap((suggestion) => [
      ...suggestion.anchors.map((span) => ({ from: span.from, to: span.to, insert: "" })),
      ...suggestion.restorations.map((restoration) => ({
        from: restoration.at,
        to: restoration.at,
        insert: restoration.text,
      })),
    ])
    .sort((left, right) => right.from - left.from || right.to - left.to);
  let referenceText = workingText;
  for (const operation of operations) {
    referenceText =
      referenceText.slice(0, operation.from) + operation.insert + referenceText.slice(operation.to);
  }
  return referenceText;
}

export function reviewPatch(suggestions: readonly ReviewSuggestion[], workingText: string): string {
  return createPatch(
    "document",
    reviewReferenceText(suggestions, workingText),
    workingText,
    "",
    "",
    { context: 3 },
  );
}

/**
 * Suggestion entities dressed for the agent API, with disjoint working spans,
 * their source packet, and the reviewer's note. Shared by the live
 * store and the sidecar path below. Attached and detached reviews therefore
 * project the same suggestion entities.
 */
function dressSuggestions(
  suggestions: readonly ReviewSuggestion[],
  workingText: string,
  packets: readonly ReviewPacket[],
  chunkComments: readonly ChunkComment[],
): OutstandingChunk[] {
  return suggestions
    .filter((suggestion) => suggestion.state === "proposed")
    .map((suggestion) => {
      const packet = packets.find((candidate) => candidate.packetId === suggestion.packetId);
      const proposedText = suggestion.anchors
        .map((span) => workingText.slice(span.from, span.to))
        .join("");
      const workingSpans = suggestion.anchors.map((span) => ({ ...span }));
      const note = chunkComments.find((candidate) => candidate.chunkId === suggestion.suggestionId);
      return {
        chunkId: suggestion.suggestionId,
        referenceText: suggestion.removedText,
        workingText: proposedText,
        workingSpans,
        packetIds: [suggestion.packetId],
        descriptions: packet === undefined ? [] : [packet.description],
        ...(note === undefined ? {} : { comment: note.comment }),
        patch: createPatch("document", suggestion.removedText, proposedText, "", "", {
          context: 0,
        }),
      };
    });
}

/**
 * The outstanding chunks of a detached review, computed from its sidecar.
 * The sidecar stores the working text and suggestion entities. No live
 * document or reconstruction is needed to answer.
 */
export function sidecarOutstandingChunks(sidecar: ReviewBearingSidecar): OutstandingChunk[] {
  return dressSuggestions(
    sidecar.review.suggestions,
    suggestionText(sidecar.review, sidecar.workingText),
    sidecar.review.packets,
    sidecar.review.chunkComments,
  );
}

// ============================================================================
// Sidecar (de)serialization
// ============================================================================

/**
 * Serialize a review for its sidecar: everything reviewFromSidecar needs to
 * rebuild identical state, and nothing derived from it. The working text and
 * the disk fence are not here, because they belong to the document rather
 * than to the review nested inside its sidecar.
 */
function persistedReview(review: ActiveReviewState): PersistedReviewState {
  return {
    reviewId: review.reviewId,
    generation: review.generation,
    ...frozenState(review),
    packets: review.packets.map((packet) => ({ ...packet })),
    suggestions: review.suggestions.map((suggestion) => ({
      ...suggestion,
      anchors: suggestion.anchors.map((span) => ({ ...span })),
      restorations: suggestion.restorations.map((restoration) => ({ ...restoration })),
    })),
    submissions: review.submissions.map((submission) => ({
      ...submission,
      packetIds: [...submission.packetIds],
    })),
    chunkComments: review.chunkComments.map((note) => ({ ...note })),
    comments: review.comments.map((comment) => ({ ...comment })),
  };
}

/**
 * One document's whole persisted collaboration state. Both halves are named
 * arguments with no defaults, so a caller that has just changed a review
 * cannot write a sidecar that silently forgets the document's annotations —
 * the omission does not compile.
 *
 * The disk fence is the caller's to decide and is required, because a
 * document may carry annotations with no review at all: drift has to stay
 * detectable for a sidecar that has no review to read a fence off.
 *
 * Each proposal action of the annotations gets the outcome that `review`
 * decided, and an action of `endedReview`, the review that this write ends,
 * gets its final outcome (`settleProposalActions`). The end of a review is
 * required too: a write that drops a review and forgets its decisions does
 * not compile.
 */
export function collaborationSidecar(input: {
  documentPath: string;
  workingText: string;
  diskFenceSha256: string;
  review: ActiveReviewState | undefined;
  endedReview: ActiveReviewState | undefined;
  annotations: AnnotationSet;
  pendingSave?: CollaborationSidecarData["pendingSave"];
}): CollaborationSidecarData {
  assertValidAnnotationSet(input.annotations, `Collaboration state for ${input.documentPath}`);
  const ended =
    input.endedReview === undefined
      ? input.annotations
      : settleProposalActions(input.annotations, input.endedReview, true);
  const annotations =
    input.review === undefined ? ended : settleProposalActions(ended, input.review, false);
  return {
    version: 5,
    documentPath: input.documentPath,
    workingText: input.workingText,
    diskFenceSha256: input.diskFenceSha256,
    review: input.review === undefined ? null : persistedReview(input.review),
    annotations: {
      generation: annotations.generation,
      items: annotations.items.map((annotation) => ({
        ...annotation,
        anchor: { ...annotation.anchor },
        messages: [...annotation.messages] as TextAnnotation["messages"],
        proposalActions: annotation.proposalActions.map((action) => ({ ...action })),
      })),
    },
    ...(input.pendingSave === undefined ? {} : { pendingSave: input.pendingSave }),
  };
}

/**
 * The review half of a DocumentCollaborationSession: proposed suggestion
 * entities and their source descriptions, over the text of the document.
 * `text` is a parameter rather than read off the review because the review
 * does not carry the live buffer: only the authority does.
 */
function reviewSessionFor(
  filePath: string,
  documentVersion: number | null,
  text: Text,
  review: ActiveReviewState,
): ReviewDiffSession {
  const proposed = review.suggestions.filter((suggestion) => suggestion.state === "proposed");
  const indexed = review.invalidated ? Text.of(review.frozenText.split("\n")) : text;
  return {
    id: review.reviewId,
    reviewGeneration: review.generation,
    documentPath: filePath,
    documentVersion,
    frozen: review.invalidated,
    contextLines: Object.fromEntries(
      proposed.map((suggestion) => {
        // A pure insertion anchors no existing text; it lands at its seam.
        const start = suggestion.anchors.at(0)?.from ?? suggestion.seam;
        return [suggestion.suggestionId, indexed.lineAt(Math.min(start, indexed.length)).text];
      }),
    ),
    suggestions: proposed.map((suggestion) => {
      const packet = review.packets.find((candidate) => candidate.packetId === suggestion.packetId);
      if (packet === undefined) {
        throw new Error(`Suggestion ${suggestion.suggestionId} has no packet`);
      }
      return {
        suggestionId: suggestion.suggestionId,
        removedText: suggestion.removedText,
        anchors: suggestion.anchors.map((span) => ({ ...span })),
        seam: suggestion.seam,
        description: packet.description,
        packetId: packet.packetId,
      };
    }),
    chunkComments: review.chunkComments.map((note) => ({ ...note })),
  };
}

/**
 * The one constructor of the DocumentCollaborationSession every renderer
 * pane and the annotations panel read: annotations always, the review
 * projection only when a review is active. Pure over its arguments, so the
 * same function proves the merge in a spec and produces the broadcast in
 * production — there is no second, drifted assembly of this shape.
 */
export function collaborationSessionFor(input: {
  documentId: string;
  documentPath: string;
  /** The version of the open document, null for a closed one. */
  documentVersion: number | null;
  /** The text that the anchors are in. The session does not carry it. */
  text: Text;
  review: ActiveReviewState | undefined;
  annotations: AnnotationSet;
}): DocumentCollaborationSession {
  const { documentVersion, text } = input;
  return {
    documentId: input.documentId,
    documentPath: input.documentPath,
    documentVersion,
    annotations: {
      ...input.annotations,
      documentVersion,
      lines: annotationLinesById(text, input.annotations.items),
    },
    review:
      input.review === undefined
        ? undefined
        : reviewSessionFor(input.documentPath, documentVersion, text, input.review),
  };
}

/**
 * The unresolved suggestion count of a detached review.
 */
export function sidecarUnresolvedChunks(sidecar: ReviewBearingSidecar): number {
  return sidecar.review.suggestions.filter((suggestion) => suggestion.state === "proposed").length;
}

/**
 * Rebuild a review from its sidecar under a (possibly new) documentId. The
 * inverse of reviewSidecar: same reviewId, generation, packets, suggestions,
 * submission ledger, chunk comments, and review comments.
 */
export function reviewFromSidecar(
  documentId: string,
  sidecar: CollaborationSidecarData,
): ActiveReviewState {
  if (sidecar.review === null) {
    throw new Error(`Collaboration sidecar for ${sidecar.documentPath} has no review to restore`);
  }
  const review = sidecar.review;
  return {
    reviewId: review.reviewId,
    documentId,
    documentPath: sidecar.documentPath,
    suggestions: review.suggestions.map((suggestion) => ({
      ...suggestion,
      anchors: suggestion.anchors.map((span) => ({ ...span })),
      restorations: suggestion.restorations.map((restoration) => ({ ...restoration })),
    })),
    generation: review.generation,
    packets: review.packets.map((packet) => ({ ...packet })),
    submissions: review.submissions.map((submission) => ({
      ...submission,
      packetIds: [...submission.packetIds],
    })),
    chunkComments: review.chunkComments.map((note) => ({ ...note })),
    comments: review.comments.map((comment) => ({ ...comment })),
    diskFenceSha256: sidecar.diskFenceSha256,
    ...frozenState(review),
  };
}

/** The invalidation half of a review, carried between memory and sidecar. */
function frozenState(
  review: ActiveReviewState | PersistedReviewState,
): { invalidated: false } | { invalidated: true; frozenText: string } {
  return review.invalidated
    ? { invalidated: true, frozenText: review.frozenText }
    : { invalidated: false };
}

/** The status of a review in memory or in the sidecar of a closed document. */
export function reviewStatus(review: ActiveReviewState | PersistedReviewState): ReviewStatus {
  const unresolvedChunks = review.suggestions.filter(
    (suggestion) => suggestion.state === "proposed",
  ).length;
  return {
    reviewId: review.reviewId,
    state: classifyReviewState(review.invalidated, unresolvedChunks),
    generation: review.generation,
    unresolvedChunks,
    packetCount: review.packets.length,
  };
}

/** The text a review's suggestion anchors index. */
export function suggestionText(
  review: ActiveReviewState | PersistedReviewState,
  workingText: string,
): string {
  return review.invalidated ? review.frozenText : workingText;
}

// ============================================================================
// ReviewDiffStore
// ============================================================================

/**
 * Committed review state and the read projections over it. No I/O, no
 * events, no idempotency, no text resolver: every projection is a function
 * of a stored review and the working text its caller supplies.
 */
export class ReviewDiffStore {
  private readonly reviews: Map<string, ActiveReviewState> = new Map();

  getReview(documentId: string): ActiveReviewState | undefined {
    return this.reviews.get(documentId);
  }

  findReviewByReviewId(reviewId: string): ActiveReviewState | undefined {
    for (const review of this.reviews.values()) {
      if (review.reviewId === reviewId) {
        return review;
      }
    }
    return undefined;
  }

  /** Commit a candidate review as the state of record for its document. */
  replaceReview(documentId: string, review: ActiveReviewState): void {
    this.reviews.set(documentId, review);
  }

  removeReview(documentId: string): void {
    this.reviews.delete(documentId);
  }

  listReviews(): ActiveReviewState[] {
    return [...this.reviews.values()];
  }

  getStatus(documentId: string): ReviewStatus | undefined {
    const review = this.reviews.get(documentId);
    return review === undefined ? undefined : reviewStatus(review);
  }

  /**
   * The current proposed suggestions dressed for the agent API.
   */
  getOutstandingChunks(documentId: string, workingText: string): OutstandingChunk[] | undefined {
    const review = this.reviews.get(documentId);
    if (review === undefined) {
      return undefined;
    }
    return dressSuggestions(
      review.suggestions,
      suggestionText(review, normalizeText(workingText)),
      review.packets,
      review.chunkComments,
    );
  }

  /** The composite unresolved patch from referenceText to the working text. */
  getReviewDiff(documentId: string, workingText: string): string | undefined {
    const review = this.reviews.get(documentId);
    if (review === undefined) {
      return undefined;
    }
    return reviewPatch(review.suggestions, suggestionText(review, normalizeText(workingText)));
  }
}
