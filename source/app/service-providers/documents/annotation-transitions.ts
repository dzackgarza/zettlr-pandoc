/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Pure annotation transitions
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What every annotation mutation MEANS, as a function from
 *                  the committed annotation set to a candidate one.
 *
 *                  Nothing here writes, emits, locks, or reads a clock other
 *                  than to stamp a new record. A transition returns either a
 *                  plan — the next set, the caller's answer, and the events
 *                  a commit would owe — or a refusal that has touched
 *                  nothing. That split is what lets the application service
 *                  persist before it commits: the plan is a value, so a
 *                  refusal arriving after the plan was computed is exactly as
 *                  safe as one arriving before, and a failed write leaves the
 *                  committed set untouched because it was never replaced.
 *
 *                  Operation rules are enforced here rather than at each
 *                  transport. Candidate AnnotationSet values are admitted
 *                  only through annotation-domain-validation.ts, the same
 *                  schema/semantic validator used by persistence. Owner
 *                  lifecycle is owner-only: an agent request may add a
 *                  reply, mark that reply as its acted disposition, and link
 *                  a proposal, but can reach no transition that moves an
 *                  annotation between open and resolved or moves its anchor.
 *                  And `quotedText` is never rewritten,
 *                  not by mapping, not by reattachment — the card must keep
 *                  showing what was commented on however far the document
 *                  has moved since.
 *
 * END HEADER
 */

import type { ChangeDesc } from "@codemirror/state";
import { mapAnnotationThroughChanges } from "@common/util/annotation-anchors";
import type { ActiveReviewState } from "@dts/common/review-domain";
import type {
  AnnotationActor,
  AnnotationMessage,
  AnnotationProposalAction,
  AnnotationSet,
  TextAnnotation,
} from "@dzack/pandoc-editor/types/annotation-domain";
import { randomUUID } from "crypto";
import { annotationSetValidationIssue } from "./annotation-domain-validation";
import type { AgentEventDraft } from "./review-transitions";

/**
 * The complete candidate outcome of one annotation mutation. `nextAnnotations`
 * is the whole set, not a delta: the service persists a set and commits a set,
 * so a plan that described only its own change would leave the difference for
 * the caller to reapply.
 */
export interface AnnotationMutationPlan<Response> {
  nextAnnotations: AnnotationSet;
  response: Response;
  events: AgentEventDraft[];
}

export interface AnnotationTransitionError {
  ok: false;
  code:
    | "ANNOTATION_NOT_FOUND"
    | "ANNOTATION_GENERATION_MISMATCH"
    | "ANNOTATION_RESOLVED"
    | "ANNOTATION_ORPHANED"
    | "ANNOTATION_OWNER_ONLY"
    | "INVALID_PARAMS";
  message: string;
}

/** The empty set a document starts from, and the shape a read defaults to. */
export function emptyAnnotationSet(): AnnotationSet {
  return { generation: 0, items: [] };
}

// ============================================================================
// Cloning and shared checks
// ============================================================================

/**
 * A full copy of the annotation and every container it holds, so a
 * transition can mutate the returned value without the committed set — still
 * reachable from other in-flight reads — ever seeing the change.
 */
function cloneAnnotation(annotation: TextAnnotation): TextAnnotation {
  return structuredClone(annotation);
}

function cloneItems(annotations: AnnotationSet): TextAnnotation[] {
  return structuredClone(annotations.items);
}

/**
 * The annotations' own fence. It moves on every annotation mutation and on no
 * review mutation, so a caller that read the panel and then decided is refused
 * only when another annotation change landed in between — a proposal applied
 * meanwhile does not invalidate the decision.
 */
function checkGeneration(
  annotations: AnnotationSet,
  expected: number,
): AnnotationTransitionError | undefined {
  if (expected === annotations.generation) {
    return undefined;
  }
  return {
    ok: false,
    code: "ANNOTATION_GENERATION_MISMATCH",
    message: "The annotations changed while the action was being applied. Try the action again.",
  };
}

/** Lifecycle is the owner's. This is invariant I3, in one place. */
function checkOwner(actor: AnnotationActor, verb: string): AnnotationTransitionError | undefined {
  return actor === "owner"
    ? undefined
    : {
        ok: false,
        code: "ANNOTATION_OWNER_ONLY",
        message: `Only the document owner can ${verb} an annotation.`,
      };
}

function locate(
  items: readonly TextAnnotation[],
  annotationId: string,
): TextAnnotation | AnnotationTransitionError {
  const found = items.find((candidate) => candidate.annotationId === annotationId);
  if (found === undefined) {
    return {
      ok: false,
      code: "ANNOTATION_NOT_FOUND",
      message: `Annotation ${annotationId} was not found in this document.`,
    };
  }
  return found;
}

function invalid(message: string): AnnotationTransitionError {
  return { ok: false, code: "INVALID_PARAMS", message };
}

function validatedPlan<Response>(
  nextAnnotations: AnnotationSet,
  response: Response,
  events: AgentEventDraft[],
): AnnotationMutationPlan<Response> | AnnotationTransitionError {
  const issue = annotationSetValidationIssue(nextAnnotations);
  return issue === undefined ? { nextAnnotations, response, events } : invalid(issue.message);
}

/** A target the owner can actually have selected. */
function checkTargetRange(
  from: number,
  to: number,
  textLength: number,
): AnnotationTransitionError | undefined {
  if (!Number.isInteger(from) || !Number.isInteger(to)) {
    return invalid("An annotation target needs integer offsets.");
  }
  if (from < 0 || to > textLength) {
    return invalid(
      `An annotation target must lie inside the document (0..${textLength}), not ${from}..${to}.`,
    );
  }
  if (from >= to) {
    return invalid("An annotation target must cover at least one character.");
  }
  return undefined;
}

// ============================================================================
// Transitions
// ============================================================================

/**
 * Create an annotation over a selection. The owner's instruction IS the first
 * message — a card's title is derived from it (I8), so there is no title to
 * take and an empty instruction leaves nothing to derive.
 *
 * The quoted text is cut from the live buffer once, here, and never cut
 * again (I1).
 */
export function prepareAnnotationCreation(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  documentId: string;
  workingText: string;
  from: number;
  to: number;
  instruction: string;
  expectedAnnotationGeneration: number;
}): AnnotationMutationPlan<TextAnnotation> | AnnotationTransitionError {
  const forbidden = checkOwner(input.actor, "create");
  if (forbidden !== undefined) {
    return forbidden;
  }
  const stale = checkGeneration(input.annotations, input.expectedAnnotationGeneration);
  if (stale !== undefined) {
    return stale;
  }
  const badRange = checkTargetRange(input.from, input.to, input.workingText.length);
  if (badRange !== undefined) {
    return badRange;
  }
  const createdAt = new Date().toISOString();
  const annotation: TextAnnotation = {
    annotationId: randomUUID(),
    documentId: input.documentId,
    anchor: {
      state: "range",
      from: input.from,
      to: input.to,
      quotedText: input.workingText.slice(input.from, input.to),
    },
    state: "open",
    agentStatus: { state: "pending" },
    messages: [
      {
        messageId: randomUUID(),
        author: "owner",
        text: input.instruction,
        createdAt,
      },
    ],
    proposalActions: [],
    createdAt,
    updatedAt: createdAt,
  };
  const nextAnnotations: AnnotationSet = {
    generation: input.annotations.generation + 1,
    items: [...cloneItems(input.annotations), annotation],
  };
  return validatedPlan(nextAnnotations, annotation, [
    {
      event: "annotation.created",
      payload: {
        documentId: input.documentId,
        annotationId: annotation.annotationId,
        annotationGeneration: nextAnnotations.generation,
      },
    },
  ]);
}

/**
 * Add one turn to a thread. The author is the actor, so an agent cannot post
 * as the owner, and an agent post carries the request id that wrote it.
 *
 * The replay check runs BEFORE the generation fence, for the same reason the
 * proposal ledger does: the first post already moved the generation, so a
 * retry necessarily arrives stale, and refusing it would turn a lost response
 * into a duplicate message the client can never converge on.
 */
export function prepareAnnotationMessage(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  annotationId: string;
  text: string;
  clientRequestId?: string;
  markActed?: boolean;
  expectedAnnotationGeneration: number;
}): AnnotationMutationPlan<AnnotationMessage> | AnnotationTransitionError {
  const located = locate(input.annotations.items, input.annotationId);
  if ("ok" in located) {
    return located;
  }

  if (input.actor === "agent") {
    if (input.clientRequestId === undefined || input.clientRequestId === "") {
      return invalid("An agent message needs a clientRequestId so a retry can be recognised.");
    }
    const replayed = located.messages.find(
      (message) => message.author === "agent" && message.clientRequestId === input.clientRequestId,
    );
    if (replayed !== undefined) {
      if (
        input.markActed !== true ||
        (located.agentStatus.state === "acted" &&
          located.agentStatus.messageId === replayed.messageId)
      ) {
        return validatedPlan(input.annotations, replayed, []);
      }
      const staleReplay = checkGeneration(input.annotations, input.expectedAnnotationGeneration);
      if (staleReplay !== undefined) {
        return staleReplay;
      }
      if (located.state === "resolved") {
        return {
          ok: false,
          code: "ANNOTATION_RESOLVED",
          message: "This annotation is already resolved.",
        };
      }
      const actedAt = new Date().toISOString();
      const replayItems = cloneItems(input.annotations);
      const replayTarget = replayItems.find(
        (candidate) => candidate.annotationId === input.annotationId,
      )!;
      replayTarget.agentStatus = { state: "acted", messageId: replayed.messageId, actedAt };
      replayTarget.updatedAt = actedAt;
      const replayAnnotations: AnnotationSet = {
        generation: input.annotations.generation + 1,
        items: replayItems,
      };
      return validatedPlan(replayAnnotations, replayed, [
        {
          event: "annotation.acted",
          payload: {
            documentId: replayTarget.documentId,
            annotationId: replayTarget.annotationId,
            annotationGeneration: replayAnnotations.generation,
          },
        },
      ]);
    }
  }

  const stale = checkGeneration(input.annotations, input.expectedAnnotationGeneration);
  if (stale !== undefined) {
    return stale;
  }
  if (input.text.trim() === "") {
    return invalid("A message needs text.");
  }
  if (input.actor === "owner" && input.markActed === true) {
    return invalid("Only an agent message can mark an annotation acted.");
  }
  if (located.state === "resolved") {
    return {
      ok: false,
      code: "ANNOTATION_RESOLVED",
      message: "This annotation is resolved. Reopen it before adding to its thread.",
    };
  }

  const createdAt = new Date().toISOString();
  const message: AnnotationMessage =
    input.actor === "owner"
      ? { messageId: randomUUID(), author: "owner", text: input.text, createdAt }
      : {
          messageId: randomUUID(),
          author: "agent",
          clientRequestId: input.clientRequestId!,
          text: input.text,
          createdAt,
        };

  const items = cloneItems(input.annotations);
  const target = items.find((candidate) => candidate.annotationId === input.annotationId)!;
  target.messages = [...target.messages, message] as TextAnnotation["messages"];
  if (input.actor === "owner") {
    target.agentStatus = { state: "pending" };
  } else if (input.markActed === true) {
    target.agentStatus = { state: "acted", messageId: message.messageId, actedAt: createdAt };
  }
  target.updatedAt = createdAt;

  const nextAnnotations: AnnotationSet = {
    generation: input.annotations.generation + 1,
    items,
  };
  const events: AgentEventDraft[] = [
    {
      event: "annotation.message-added",
      payload: {
        documentId: target.documentId,
        annotationId: target.annotationId,
        annotationGeneration: nextAnnotations.generation,
      },
    },
  ];
  if (input.actor === "agent" && input.markActed === true) {
    events.push({
      event: "annotation.acted",
      payload: {
        documentId: target.documentId,
        annotationId: target.annotationId,
        annotationGeneration: nextAnnotations.generation,
      },
    });
  }
  return validatedPlan(nextAnnotations, message, events);
}

/** The one shape the four owner-only lifecycle moves share. */
function prepareLifecycleMove(
  input: {
    annotations: AnnotationSet;
    actor: AnnotationActor;
    annotationId: string;
    expectedAnnotationGeneration: number;
  },
  verb: string,
  event: AgentEventDraft["event"],
  apply: (
    annotation: TextAnnotation,
    items: TextAnnotation[],
    now: string,
  ) => AnnotationTransitionError | TextAnnotation[],
): AnnotationMutationPlan<TextAnnotation> | AnnotationTransitionError {
  const forbidden = checkOwner(input.actor, verb);
  if (forbidden !== undefined) {
    return forbidden;
  }
  const stale = checkGeneration(input.annotations, input.expectedAnnotationGeneration);
  if (stale !== undefined) {
    return stale;
  }
  const located = locate(input.annotations.items, input.annotationId);
  if ("ok" in located) {
    return located;
  }
  const items = cloneItems(input.annotations);
  const target = items.find((candidate) => candidate.annotationId === input.annotationId)!;
  const applied = apply(target, items, new Date().toISOString());
  if ("ok" in applied) {
    return applied;
  }
  const nextAnnotations: AnnotationSet = {
    generation: input.annotations.generation + 1,
    items: applied,
  };
  return validatedPlan(nextAnnotations, target, [
    {
      event,
      payload: {
        documentId: located.documentId,
        annotationId: input.annotationId,
        annotationGeneration: nextAnnotations.generation,
      },
    },
  ]);
}

/** Resolve: the annotation leaves the primary list and keeps its thread. */
export function prepareAnnotationResolution(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  annotationId: string;
  expectedAnnotationGeneration: number;
}): AnnotationMutationPlan<TextAnnotation> | AnnotationTransitionError {
  return prepareLifecycleMove(input, "resolve", "annotation.resolved", (target, items, now) => {
    if (target.state === "resolved") {
      return {
        ok: false,
        code: "ANNOTATION_RESOLVED",
        message: "This annotation is already resolved.",
      };
    }
    target.state = "resolved";
    target.resolvedAt = now;
    target.updatedAt = now;
    return items;
  });
}

/** Reopen: back into the primary list, with the resolution stamp removed. */
export function prepareAnnotationReopen(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  annotationId: string;
  expectedAnnotationGeneration: number;
}): AnnotationMutationPlan<TextAnnotation> | AnnotationTransitionError {
  return prepareLifecycleMove(input, "reopen", "annotation.reopened", (target, items, now) => {
    if (target.state === "open") {
      return invalid("This annotation is already open.");
    }
    target.state = "open";
    target.agentStatus = { state: "pending" };
    delete target.resolvedAt;
    target.updatedAt = now;
    return items;
  });
}

/** Delete: the one move that ends an annotation. */
export function prepareAnnotationDeletion(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  annotationId: string;
  expectedAnnotationGeneration: number;
}): AnnotationMutationPlan<TextAnnotation> | AnnotationTransitionError {
  return prepareLifecycleMove(input, "delete", "annotation.deleted", (target, items) =>
    items.filter((candidate) => candidate.annotationId !== target.annotationId),
  );
}

/**
 * Resolve a document's open annotations in one move: either only the ones an
 * agent marked acted (scope "acted"), or every open thread (scope "open").
 * The same per-annotation semantics as prepareAnnotationResolution (state,
 * resolvedAt, agentStatus kept), one generation bump and one sidecar write
 * for the whole batch instead of one per thread, and one generation bump —
 * one sidecar write.
 *
 * Both scopes are owner moves the panel names explicitly; anything already
 * resolved is skipped. With nothing of the wanted kind the move refuses
 * rather than spending a generation on an empty batch.
 */
export function prepareAnnotationBulkResolution(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  expectedAnnotationGeneration: number;
  /** Which open annotations the batch takes. */
  scope: "acted" | "open";
}): AnnotationMutationPlan<TextAnnotation[]> | AnnotationTransitionError {
  const { scope } = input;
  const forbidden = checkOwner(input.actor, "resolve");
  if (forbidden !== undefined) {
    return forbidden;
  }
  const stale = checkGeneration(input.annotations, input.expectedAnnotationGeneration);
  if (stale !== undefined) {
    return stale;
  }
  const now = new Date().toISOString();
  const items = cloneItems(input.annotations);
  const targets = items.filter(
    (candidate) =>
      candidate.state === "open" && (scope === "open" || candidate.agentStatus.state === "acted"),
  );
  if (targets.length === 0) {
    return invalid(`No ${scope === "acted" ? "acted " : ""}annotation to resolve.`);
  }
  for (const target of targets) {
    target.state = "resolved";
    target.resolvedAt = now;
    target.updatedAt = now;
  }
  const nextAnnotations: AnnotationSet = {
    generation: input.annotations.generation + 1,
    items,
  };
  return validatedPlan(
    nextAnnotations,
    targets,
    targets.map((target) => ({
      event: "annotation.resolved" as const,
      payload: {
        documentId: target.documentId,
        annotationId: target.annotationId,
        annotationGeneration: nextAnnotations.generation,
      },
    })),
  );
}

/**
 * Delete in one move every resolved annotation of a document. The cleanup
 * behind a Resolve: a resolved thread leaves the primary list but stays in
 * its sidecar, and this is the bulk counterpart of prepareAnnotationDeletion
 * that actually ends them. It touches only resolved annotations — an open
 * thread survives it however stale it looks. With nothing resolved the move
 * refuses rather than spending a generation on an empty batch.
 */
export function prepareAnnotationResolvedCleanup(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  expectedAnnotationGeneration: number;
}): AnnotationMutationPlan<TextAnnotation[]> | AnnotationTransitionError {
  const forbidden = checkOwner(input.actor, "delete");
  if (forbidden !== undefined) {
    return forbidden;
  }
  const stale = checkGeneration(input.annotations, input.expectedAnnotationGeneration);
  if (stale !== undefined) {
    return stale;
  }
  const targets = input.annotations.items.filter((candidate) => candidate.state === "resolved");
  if (targets.length === 0) {
    return invalid("No resolved annotation to delete.");
  }
  const deletedIds = new Set(targets.map((target) => target.annotationId));
  const items = cloneItems(input.annotations).filter(
    (candidate) => !deletedIds.has(candidate.annotationId),
  );
  const nextAnnotations: AnnotationSet = {
    generation: input.annotations.generation + 1,
    items,
  };
  return validatedPlan(
    nextAnnotations,
    targets,
    targets.map((target) => ({
      event: "annotation.deleted" as const,
      payload: {
        documentId: target.documentId,
        annotationId: target.annotationId,
        annotationGeneration: nextAnnotations.generation,
      },
    })),
  );
}

/**
 * Reattach an orphaned or point anchor to a range the owner picked. This is
 * the ONLY way an anchor recovers a range it lost (I6): no similarity search,
 * no re-scan of the document, no guess. `quotedText` survives the move
 * unchanged (I1), so the card still shows the original target next to the new
 * one.
 */
export function prepareAnnotationReattachment(input: {
  annotations: AnnotationSet;
  actor: AnnotationActor;
  annotationId: string;
  from: number;
  to: number;
  workingText: string;
  expectedAnnotationGeneration: number;
}): AnnotationMutationPlan<TextAnnotation> | AnnotationTransitionError {
  const badRange = checkTargetRange(input.from, input.to, input.workingText.length);
  if (badRange !== undefined) {
    return badRange;
  }
  return prepareLifecycleMove(
    input,
    "reattach",
    "annotation.target-changed",
    (target, items, now) => {
      if (target.state === "resolved") {
        return {
          ok: false,
          code: "ANNOTATION_RESOLVED",
          message: "This annotation is resolved. Reopen it before reattaching it.",
        };
      }
      target.anchor = {
        state: "range",
        from: input.from,
        to: input.to,
        quotedText: target.anchor.quotedText,
      };
      target.updatedAt = now;
      return items;
    },
  );
}

// ============================================================================
// Document-driven transitions
// ============================================================================

/**
 * Carry every anchor across one edit to the document. Returns undefined when
 * no anchor moved, so ordinary typing outside every target does not spend a
 * generation and does not tell every reader to re-read.
 *
 * This is the one place an owner's edit reaches an annotation, and it runs in
 * the same transaction as the edit: the persisted anchors and the persisted
 * working text are always the same moment of the document.
 */
export function prepareAnnotationMappingThroughOwnerEdit(
  annotations: AnnotationSet,
  changes: ChangeDesc,
): AnnotationMutationPlan<void> | undefined {
  const events: AgentEventDraft[] = [];
  const items = annotations.items.map((annotation) => {
    const mapped = mapAnnotationThroughChanges(annotation.anchor, changes);
    if (!mapped.changed) {
      return annotation;
    }
    events.push({
      event: "annotation.target-changed",
      payload: {
        documentId: annotation.documentId,
        annotationId: annotation.annotationId,
        annotationGeneration: annotations.generation + 1,
      },
    });
    return { ...cloneAnnotation(annotation), anchor: mapped.anchor };
  });
  if (events.length === 0) {
    return undefined;
  }
  return {
    nextAnnotations: { generation: annotations.generation + 1, items },
    response: undefined,
    events,
  };
}

/**
 * Give up on every anchor at once. The document under them moved in a way no
 * change set describes — an external write, or a discard of the bytes the
 * anchors were measured against — and I6 says the honest answer is `orphaned`
 * plus the owner's Reattach, never a search for text that looks similar.
 *
 * Returns undefined when there is nothing left to orphan.
 */
export function prepareAnnotationOrphaning(
  annotations: AnnotationSet,
  reason: "external-drift" | "unmapped-document-change",
): AnnotationMutationPlan<void> | undefined {
  const events: AgentEventDraft[] = [];
  const items = annotations.items.map((annotation) => {
    if (annotation.anchor.state === "orphaned") {
      return annotation;
    }
    events.push({
      event: "annotation.orphaned",
      payload: {
        documentId: annotation.documentId,
        annotationId: annotation.annotationId,
        annotationGeneration: annotations.generation + 1,
      },
    });
    return {
      ...cloneAnnotation(annotation),
      anchor: {
        state: "orphaned" as const,
        quotedText: annotation.anchor.quotedText,
        reason,
      },
    };
  });
  if (events.length === 0) {
    return undefined;
  }
  return {
    nextAnnotations: { generation: annotations.generation + 1, items },
    response: undefined,
    events,
  };
}

// ============================================================================
// Proposal linkage
// ============================================================================

/**
 * The outcome of one packet of `review`, or undefined while the owner has a
 * suggestion of it to decide. A packet that the review no longer holds was
 * retracted by its agent. A review that ends (a save after the last
 * decision, a discard) settles each packet it still holds: an undecided
 * suggestion of an ended review is cleared.
 */
function packetOutcome(
  review: ActiveReviewState,
  packetId: string,
  ended: boolean,
): AnnotationProposalAction["terminalOutcome"] {
  if (!review.packets.some((packet) => packet.packetId === packetId)) {
    return "withdrawn";
  }
  const decided = new Set<"accepted" | "rejected" | "withdrawn">();
  for (const suggestion of review.suggestions) {
    if (suggestion.packetId !== packetId) {
      continue;
    }
    if (suggestion.state === "proposed") {
      return ended ? "cleared" : undefined;
    }
    decided.add(suggestion.state);
  }
  if (decided.size === 0) {
    throw new Error(`Packet ${packetId} of review ${review.reviewId} has no suggestion.`);
  }
  return decided.size === 1 ? [...decided][0] : "mixed";
}

/**
 * The annotations with the outcome of each proposal action of `review` that
 * the owner decided. An action keeps an outcome it has; an action of another
 * review is not changed. The annotation generation does not move: an outcome
 * follows from the review, and no decision about the annotation was made.
 * Returns `annotations` itself when no action changes.
 */
export function settleProposalActions(
  annotations: AnnotationSet,
  review: ActiveReviewState,
  ended: boolean,
): AnnotationSet {
  let changed = false;
  const items = annotations.items.map((annotation) => {
    const actions = annotation.proposalActions.map((action) => {
      if (action.terminalOutcome !== undefined || action.reviewId !== review.reviewId) {
        return action;
      }
      const terminalOutcome = packetOutcome(review, action.packetId, ended);
      if (terminalOutcome === undefined) {
        return action;
      }
      changed = true;
      return { ...action, terminalOutcome };
    });
    return actions.some((action, index) => action !== annotation.proposalActions[index])
      ? { ...annotation, proposalActions: actions }
      : annotation;
  });
  return changed ? { generation: annotations.generation, items } : annotations;
}

/**
 * Record the annotations a submitted proposal says it addresses.
 *
 * Run AFTER the review plan, because a link names the packet the claim became
 * and packet ids do not exist until then. Running it late costs nothing: both
 * plans are values, and the service persists one sidecar carrying both or
 * neither, so a refusal here leaves the review plan unapplied exactly as if
 * the check had come first.
 *
 * An addressed annotation must be this document's, open, and still anchored.
 * A proposal against a resolved thread has no reader, and one against an
 * orphaned target names a stretch of text the document no longer has.
 *
 * Returns undefined when no claim addressed anything.
 */
export function prepareAnnotationProposalLinkage(input: {
  annotations: AnnotationSet;
  reviewId: string;
  links: ReadonlyArray<{ packetId: string; annotationIds: readonly string[] }>;
}): AnnotationMutationPlan<void> | AnnotationTransitionError | undefined {
  const addressed = input.links.filter((link) => link.annotationIds.length > 0);
  if (addressed.length === 0) {
    return undefined;
  }

  const items = cloneItems(input.annotations);
  const events: AgentEventDraft[] = [];
  const linkedAt = new Date().toISOString();
  const generation = input.annotations.generation + 1;

  for (const link of addressed) {
    for (const annotationId of link.annotationIds) {
      const target = items.find((candidate) => candidate.annotationId === annotationId);
      if (target === undefined) {
        return {
          ok: false,
          code: "ANNOTATION_NOT_FOUND",
          message: `Annotation ${annotationId} was not found in this document.`,
        };
      }
      if (target.state === "resolved") {
        return {
          ok: false,
          code: "ANNOTATION_RESOLVED",
          message: `Annotation ${annotationId} is resolved. Reopen it before applying a proposal.`,
        };
      }
      if (target.anchor.state === "orphaned") {
        return {
          ok: false,
          code: "ANNOTATION_ORPHANED",
          message: `The selected text for annotation ${annotationId} no longer exists. Reattach the annotation before applying a proposal.`,
        };
      }
      target.proposalActions = [
        ...target.proposalActions,
        {
          actionId: randomUUID(),
          packetId: link.packetId,
          reviewId: input.reviewId,
          linkedAt,
        },
      ];
      target.updatedAt = linkedAt;
      events.push({
        event: "annotation.proposal-linked",
        payload: {
          documentId: target.documentId,
          annotationId: target.annotationId,
          packetId: link.packetId,
          reviewId: input.reviewId,
          annotationGeneration: generation,
        },
      });
    }
  }

  return validatedPlan({ generation, items }, undefined, events);
}
