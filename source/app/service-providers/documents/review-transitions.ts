/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Pure review transitions
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Every rule of the review state machine, as functions from
 *                  (committed review, working text, request) to a candidate
 *                  review, a candidate working text, a response, and the
 *                  events the commit owes its audiences.
 *
 *                  Nothing here reads a file, reaches for DocumentManager,
 *                  emits an event, broadcasts IPC, or touches the review it
 *                  was handed: every function clones first and validates
 *                  completely before it returns a plan. A caller that never
 *                  commits the plan therefore leaves no trace — which is what
 *                  makes "a refused proposal leaves no residue" a property of
 *                  the code rather than of the order its cleanup runs in.
 *
 *                  Applying a plan is the caller's whole obligation. The
 *                  caller persists the plan, replaces the review, applies
 *                  the working text, emits the events, and answers with
 *                  the response, in that order.
 *
 * END HEADER
 */

import { type ChangeDesc, ChangeSet, Text } from "@codemirror/state";
import { mapSuggestionThroughChanges } from "@common/util/review-suggestion-anchors";
import type {
  AgentErrorCode,
  AgentEvent,
  AgentEventType,
  DocumentRevision,
  ReviewComment,
  ReviewState,
  SubmitProposalResponse,
} from "@dts/common/agent-api";
import type { ActiveReviewState, ReviewPacket, ReviewSuggestion } from "@dts/common/review-domain";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { randomUUID } from "crypto";
import { applyPatch, diffChars, parsePatch, type StructuredPatch, structuredPatch } from "diff";
import path from "path";
import { classifyReviewState, normalizeText } from "./review-diff-store";

// ============================================================================
// Plan and error shapes
// ============================================================================

/**
 * One event a committed plan owes its audiences, before the emitter fills in
 * whatever the payload left implicit. Drafted here and emitted by the caller:
 * a plan that is never committed must announce nothing.
 */
export interface AgentEventDraft {
  event: AgentEventType;
  payload: Partial<Omit<AgentEvent, "event" | "timestamp">> & { generation?: number };
}

/**
 * The complete candidate outcome of one review mutation. `nextReview` is the
 * review afterwards: no transition ends a review (a clear keeps it, without
 * its unresolved suggestions). `nextWorkingText` is what the document must show
 * afterwards — equal to the current text for a transition that moves no
 * document bytes.
 */
export interface ReviewMutationPlan<Response> {
  nextReview: ActiveReviewState;
  nextWorkingText: string;
  response: Response;
  events: AgentEventDraft[];
}

export interface ReviewTransitionError {
  ok: false;
  code:
    | "PATCH_INVALID"
    | "PATCH_NOT_APPLICABLE"
    | "CLAIM_NOT_ATOMIC"
    | "REVIEW_NOT_FOUND"
    | "REVIEW_INVALIDATED"
    | "REVIEW_NOT_INVALIDATED"
    | "REVISION_MISMATCH"
    | "CHUNK_NOT_FOUND";
  message: string;
}

/**
 * Two claims of one submission that are one claim. The identity of a claim
 * is its description and the text it changes: one description on two ranges
 * is two claims, and one description on one range is one claim given twice.
 */
export interface DuplicateClaimError {
  ok: false;
  code: "DUPLICATE_CLAIM";
  message: string;
  /** The zero-based positions of the two claims in the submission. */
  conflictingClaimIndices: [number, number];
}

/** Why a proposal committed nothing. */
export type ProposalRefusal =
  { ok: false; code: AgentErrorCode; message: string } | DuplicateClaimError;

/** No review holds the packet. */
export interface ProposalNotFound {
  ok: false;
  code: "PROPOSAL_NOT_FOUND";
  message: string;
}

export type RetractionError =
  | { ok: false; code: "PACKET_NOT_RETRACTABLE"; message: string; reviewId: string }
  | ProposalNotFound;

/**
 * A plan and an error are told apart by the discriminant only errors carry.
 * Written over any plan shape, so the annotation transitions and the review
 * transitions share one guard rather than each growing their own.
 */
export function isTransitionError<Plan extends object, Error extends { ok: false }>(
  result: Plan | Error,
): result is Error {
  return "ok" in result;
}

// ============================================================================
// Request and response shapes owned here
// ============================================================================

/**
 * One ordered claim of a proposal: prose plus the patch implementing it, and
 * the annotations it answers.
 *
 * Linkage rides the claim rather than the individual suggestions the patch
 * decomposes into: an agent answers an owner's instruction with a claim, and
 * which characters that claim happened to split into is an artefact of the
 * diff, not something the agent said anything about.
 */
export interface ClaimInput {
  patch: string;
  description: string;
  addressesAnnotationIds?: readonly string[];
}

/** What the reviewer can decide about one chunk. */
export type ChunkDecision = "accept" | "reject";

/**
 * The three decision shapes are owned here rather than generated from the
 * OpenAPI document: adjudication is the human's, reachable only through the
 * editor's typed IPC channels, so no agent-facing contract describes it.
 */
export interface ChunkDecisionResponse {
  ok: true;
  reviewId: string;
  documentId: string;
  chunkId: string;
  decision: ChunkDecision;
  reviewGeneration: number;
  unresolvedChunks: number;
  state: ReviewState;
  documentRevision: DocumentRevision;
}

export interface AcceptAllChunksResponse {
  ok: true;
  reviewId: string;
  documentId: string;
  /** How many chunks the sweep resolved. */
  acceptedChunks: number;
  reviewGeneration: number;
  unresolvedChunks: number;
  state: ReviewState;
  documentRevision: DocumentRevision;
}

/** A frozen review mapped onto the current text and live again. */
export interface ReapplyReviewResponse {
  ok: true;
  reviewId: string;
  documentId: string;
  reviewGeneration: number;
  unresolvedChunks: number;
  /** The suggestions whose text the current file no longer holds. */
  withdrawnChunkIds: string[];
  state: ReviewState;
}

/** Why a frozen review refuses a change, and the ways out. */
export const INVALIDATED_REVIEW_MESSAGE =
  "The file changed on disk after this review opened, so its suggestions are frozen. " +
  "Reapply the review to the current text, or discard it.";

/** The owner's comment when a frozen review goes back to its agent. */
export const RETURNED_REVIEW_COMMENT =
  "The owner returned this review. The file changed on disk after it opened, so its " +
  "suggestions are frozen. Reapply it to the current text (POST /v1/reviews/{reviewId}/reapply), " +
  "or submit its changes again against the current text.";

/** A frozen review removed; the file keeps its text. */
export interface DiscardReviewResponse {
  ok: true;
  reviewId: string;
  documentId: string;
}

export interface ClearReviewResponse {
  ok: true;
  reviewId: string;
  documentId: string;
  state: ReviewState;
  documentRevision: DocumentRevision;
  reviewGeneration: number;
  unresolvedChunks: number;
}

export interface AddReviewCommentResponse {
  ok: true;
  reviewId: string;
  documentId: string;
  reviewGeneration: number;
  comment: ReviewComment;
}

/** A chunk-anchored comment landed: annotation only, no state change. */
export interface ChunkCommentResponse {
  ok: true;
  reviewId: string;
  documentId: string;
  chunkId: string;
  reviewGeneration: number;
}

export interface RetractProposalResponse {
  ok: true;
  retracted: true;
  packetId: string;
  reviewId: string;
  documentId: string;
  reviewGeneration: number;
  unresolvedChunks: number;
  documentRevision: DocumentRevision;
}

// ============================================================================
// Cloning
// ============================================================================

/**
 * A deep-enough copy: every container a transition may append to or rewrite
 * is fresh, so mutating the clone cannot reach the committed review. The
 * leaves are strings and numbers, which are copied by assignment anyway.
 */
function cloneReview<Review extends ActiveReviewState>(review: Review): Review {
  return {
    ...review,
    packets: review.packets.map((packet) => ({ ...packet })),
    suggestions: review.suggestions.map((suggestion) => ({
      ...suggestion,
      anchors: suggestion.anchors.map((span) => ({ ...span })),
      restorations: suggestion.restorations.map((restoration) => ({ ...restoration })),
    })),
    submissions: review.submissions.map((submission) => ({
      ...submission,
      packetIds: [...submission.packetIds],
      response: { ...submission.response },
    })),
    chunkComments: review.chunkComments.map((note) => ({ ...note })),
    comments: review.comments.map((comment) => ({ ...comment })),
  };
}

/**
 * The line each unified-diff hunk of a change starts at in the text after
 * it. Hunks are recomputed from the two texts with three lines of context,
 * the default of GNU `diff -u` and `git diff`, so changes within six lines of
 * each other form one hunk however the agent wrote its patch.
 */
function hunkStartLines(before: string, after: string): number[] {
  return structuredPatch("document", "document", before, after, "", "", { context: 3 }).hunks.map(
    (hunk) => hunk.newStart,
  );
}

/**
 * The change of one claim: the shortest span that covers it, found by
 * trimming the text the two sides share at either end (the pre-pass of every
 * Myers diff, e.g. jsdiff's and CodeMirror's `findDiff` in @codemirror/view
 * domchange.ts).
 */
function claimChange(
  before: string,
  after: string,
): { from: number; removedText: string; addedLength: number } {
  const shorter = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shorter && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < shorter - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return {
    from: prefix,
    removedText: before.slice(prefix, before.length - suffix),
    addedLength: after.length - suffix - prefix,
  };
}

/**
 * The one suggestion a claim becomes: the span of its change. A claim is one
 * hunk (applyClaimSequence refuses any other), so the claim's description
 * justifies exactly the change the reviewer keeps or undoes, and a later
 * claim on the same line still owns only its own characters.
 */
function suggestionForClaim(before: string, after: string, packetId: string): ReviewSuggestion {
  const { from: prefix, removedText, addedLength } = claimChange(before, after);
  return {
    suggestionId: randomUUID(),
    packetId,
    kind: removedText === "" ? "insertion" : addedLength === 0 ? "deletion" : "substitution",
    removedText,
    restorations: removedText === "" ? [] : [{ at: prefix, text: removedText }],
    anchors: [{ from: prefix, to: prefix + addedLength }],
    seam: prefix,
    state: "proposed",
  };
}

function changeSetForTextTransition(before: string, after: string): ChangeSet {
  const changes = diffChars(before, after);
  const specs: Array<{ from: number; to: number; insert: string }> = [];
  let beforeOffset = 0;
  for (let index = 0; index < changes.length; ) {
    const change = changes[index];
    if (!change.added && !change.removed) {
      beforeOffset += change.value.length;
      index += 1;
      continue;
    }
    const from = beforeOffset;
    let insert = "";
    while (index < changes.length && (changes[index].added || changes[index].removed)) {
      const part = changes[index];
      if (part.removed) {
        beforeOffset += part.value.length;
      } else {
        insert += part.value;
      }
      index += 1;
    }
    specs.push({ from, to: beforeOffset, insert });
  }
  return ChangeSet.of(specs, before.length);
}

function mapSuggestionAnchors(suggestions: ReviewSuggestion[], changes: ChangeDesc): boolean {
  let changed = false;

  for (const suggestion of suggestions) {
    if (suggestion.state !== "proposed") {
      continue;
    }
    const mapped = mapSuggestionThroughChanges(suggestion, changes);
    changed ||= mapped.changed;
    suggestion.anchors = mapped.anchors;
    suggestion.seam = mapped.seam;
    if (mapped.destroyed) {
      suggestion.state = "withdrawn";
      changed = true;
      continue;
    }
    // The restoration lands at the seam, and the kind follows what is left
    // of the agent's text.
    suggestion.restorations =
      suggestion.removedText === "" ? [] : [{ at: mapped.seam, text: suggestion.removedText }];
    suggestion.kind =
      suggestion.removedText === ""
        ? "insertion"
        : mapped.anchors.every((anchor) => anchor.from === anchor.to)
          ? "deletion"
          : "substitution";
  }
  return changed;
}

function rejectSuggestions(review: ActiveReviewState, workingText: string): string {
  const proposed = review.suggestions.filter((suggestion) => suggestion.state === "proposed");
  const operations = proposed
    .flatMap((suggestion) => [
      ...suggestion.anchors.map((span) => ({ from: span.from, to: span.to, insert: "" })),
      ...suggestion.restorations.map((restoration) => ({
        from: restoration.at,
        to: restoration.at,
        insert: restoration.text,
      })),
    ])
    .sort((left, right) => right.from - left.from || right.to - left.to);
  let result = workingText;
  for (const operation of operations) {
    result = result.slice(0, operation.from) + operation.insert + result.slice(operation.to);
  }
  for (const suggestion of proposed) {
    suggestion.state = "rejected";
  }
  return result;
}

function rejectionChangeSet(
  suggestions: readonly ReviewSuggestion[],
  documentLength: number,
): ChangeSet {
  const specs = suggestions
    .filter((suggestion) => suggestion.state === "proposed")
    .flatMap((suggestion) =>
      suggestion.anchors.map((anchor) => ({
        from: anchor.from,
        to: anchor.to,
        insert: "",
      })),
    );
  for (const suggestion of suggestions) {
    if (suggestion.state !== "proposed") {
      continue;
    }
    for (const restoration of suggestion.restorations) {
      const replacement = specs.find((spec) => spec.from === restoration.at);
      if (replacement === undefined) {
        specs.push({ from: restoration.at, to: restoration.at, insert: restoration.text });
      } else {
        replacement.insert += restoration.text;
      }
    }
  }
  specs.sort((left, right) => left.from - right.from || left.to - right.to);
  return ChangeSet.of(specs, documentLength);
}

function applyChangeSet(workingText: string, changes: ChangeSet): string {
  return changes.apply(Text.of(workingText.split("\n"))).toString();
}

// ============================================================================
// Patch validation and application
// ============================================================================

/** A parsed patch, or the reason the patch text is not one reviewable patch. */
type PatchValidation = ValidPatch | InvalidPatch;

interface ValidPatch {
  ok: true;
  patch: StructuredPatch;
}

interface InvalidPatch {
  ok: false;
  reason: string;
}

/**
 * Parse exactly one text-file patch and validate it. Reject binary, create,
 * delete, rename, copy, and mode changes.
 */
export function validateAndParsePatch(patchText: string, documentPath: string): PatchValidation {
  // Detect git binary patches before parsePatch (which doesn't parse them)
  if (patchText.includes("GIT binary patch")) {
    return { ok: false, reason: "review-diff does not support binary patches" };
  }
  let patches: StructuredPatch[];
  try {
    patches = parsePatch(patchText);
  } catch (err) {
    // jsdiff reports a malformed patch only by throwing an Error from
    // parsePatch (diff/libcjs/patch/parse.js). Any other throwable is not a
    // syntax verdict and propagates.
    if (!(err instanceof Error)) {
      throw err;
    }
    return {
      ok: false,
      reason:
        `Unified diff syntax error: ${err.message}. ` +
        `Check hunk header line counts (@@ -old,count +new,count @@) and ensure all context lines begin with a space.`,
    };
  }
  if (patches.length === 0) {
    return {
      ok: false,
      reason:
        "review-diff could not parse patch: no file diff found. " +
        "Ensure the patch begins with '--- document\n+++ document' and contains valid @@ hunk headers.",
    };
  }
  if (patches.length !== 1) {
    return {
      ok: false,
      reason: `review-diff requires exactly one file patch, but found ${patches.length}`,
    };
  }
  const patch = patches[0];
  if (patch.hunks.length === 0) {
    return {
      ok: false,
      reason: "review-diff patch does not change the target document (no hunks found)",
    };
  }
  if (patch.isBinary === true) {
    return { ok: false, reason: "review-diff does not support binary patches" };
  }
  if (
    patch.isRename === true ||
    patch.isCopy === true ||
    patch.isCreate === true ||
    patch.isDelete === true
  ) {
    return {
      ok: false,
      reason: "review-diff does not support rename, copy, create, or delete patches",
    };
  }
  if (patch.oldMode !== undefined || patch.newMode !== undefined) {
    return { ok: false, reason: "review-diff does not support mode-change patches" };
  }
  if (patch.oldFileName === "/dev/null" || patch.newFileName === "/dev/null") {
    return { ok: false, reason: "review-diff does not support create or delete patches" };
  }
  if (patch.oldFileName === undefined || patch.newFileName === undefined) {
    return {
      ok: false,
      reason:
        "review-diff patch has no '---'/'+++' file headers. " +
        `Use '--- document\n+++ document' or the target path '${documentPath}'.`,
    };
  }
  // Headers must be either the exact canonical document URI or the generic
  // "--- document" / "+++ document". Basename matching is too weak.
  if (
    !isAcceptableHeader(patch.oldFileName, documentPath) ||
    !isAcceptableHeader(patch.newFileName, documentPath)
  ) {
    return {
      ok: false,
      reason:
        `review-diff patch headers ('--- ${patch.oldFileName}', '+++ ${patch.newFileName}') ` +
        `do not match the target document. Use '--- document\n+++ document' or the target path '${documentPath}'.`,
    };
  }
  return { ok: true, patch };
}

function isAcceptableHeader(fileName: string, documentPath: string): boolean {
  // Generic headers
  const normalized = fileName.replace(/\\/g, "/");
  if (normalized === "document" || normalized === "a/document" || normalized === "b/document") {
    return true;
  }
  // Exact canonical path. The contract accepts `document`, an absolute path, or
  // an absolute path behind a git-style a/ or b/ prefix — nothing relative.
  //
  // `git diff` drops the leading slash when it prefixes an absolute path, so
  // `a//home/x.md` arrives as `a/home/x.md`; the root is restored ONLY for a
  // header that actually carried that prefix. Restoring it unconditionally
  // would accept a bare relative header like `home/x.md` as `/home/x.md`,
  // which is precisely the target check this function exists to perform.
  const gitPrefix = /^(a|b)\//;
  const carriedPrefix = gitPrefix.test(normalized);
  const stripped = normalized.replace(gitPrefix, "");
  if (path.isAbsolute(stripped)) {
    return path.resolve(stripped) === path.resolve(documentPath);
  }
  if (!carriedPrefix) {
    return false;
  }
  return path.resolve(`/${stripped}`) === path.resolve(documentPath);
}

/**
 * The text of a claim in the document as the claims after it left it, with
 * the description that decides whether a later claim is the same claim.
 */
interface ClaimTarget {
  from: number;
  to: number;
  description: string;
}

/** Case, whitespace and Unicode compatibility forms do not make a new description. */
function normalizeClaimDescription(description: string): string {
  return description.normalize("NFKC").toLocaleLowerCase("en-US").replace(/\s+/gu, "");
}

/** One validated, applied claim: its inputs plus the text it produced. */
interface AppliedClaimStep {
  patch: string;
  description: string;
  textAfter: string;
}

/**
 * Explain why applyPatch failed with zero fuzz on the target document.
 * Identifies the failing hunk, line number, and mismatch type (e.g.
 * indentation, trailing whitespace, or drifted line numbers).
 */
export function diagnoseHunkFailure(text: string, patch: StructuredPatch): string {
  const doc = text.replace(/\r\n/g, "\n");
  const docLines = doc.split("\n");
  const currentLines = [...docLines];
  let lineOffset = 0;

  for (let hIdx = 0; hIdx < patch.hunks.length; hIdx++) {
    const hunk = patch.hunks[hIdx];
    const hunkNum = hIdx + 1;
    const expectedStartLine = hunk.oldStart + lineOffset;
    const targetIdx = expectedStartLine - 1;

    const requiredDocLines: { content: string; op: "-" | " "; hunkLineIndex: number }[] = [];
    const replacementLines: string[] = [];

    for (let lIdx = 0; lIdx < hunk.lines.length; lIdx++) {
      const rawLine = hunk.lines[lIdx];
      if (rawLine.startsWith("\\")) {
        continue;
      }
      const op = rawLine.length > 0 ? rawLine[0] : " ";
      const content = rawLine.length > 0 ? rawLine.slice(1) : "";
      if (op === "-" || op === " ") {
        requiredDocLines.push({ content, op: op as "-" | " ", hunkLineIndex: lIdx + 1 });
      }
      if (op === "+" || op === " ") {
        replacementLines.push(content);
      }
    }

    if (requiredDocLines.length === 0) {
      if (targetIdx < 0 || targetIdx > currentLines.length) {
        return `Hunk ${hunkNum} targets insertion at line ${hunk.oldStart}, but document has ${currentLines.length} lines.`;
      }
      currentLines.splice(targetIdx, 0, ...replacementLines);
      lineOffset += hunk.newLines;
      continue;
    }

    if (targetIdx < 0 || targetIdx >= currentLines.length) {
      return `Hunk ${hunkNum} targets line ${hunk.oldStart} (expected at line ${expectedStartLine}), but document has ${currentLines.length} lines.`;
    }

    let mismatchIndex = -1;
    for (let rIdx = 0; rIdx < requiredDocLines.length; rIdx++) {
      const curDocIdx = targetIdx + rIdx;
      if (curDocIdx >= currentLines.length) {
        return `Hunk ${hunkNum} expects ${requiredDocLines.length} lines starting at line ${expectedStartLine}, but document ends at line ${currentLines.length}.`;
      }
      if (currentLines[curDocIdx] !== requiredDocLines[rIdx].content) {
        mismatchIndex = rIdx;
        break;
      }
    }

    if (mismatchIndex !== -1) {
      const failingLineNum = targetIdx + mismatchIndex + 1;
      const expected = requiredDocLines[mismatchIndex].content;
      const actual = currentLines[targetIdx + mismatchIndex];
      const opName = requiredDocLines[mismatchIndex].op === "-" ? "deletion" : "context";

      let reason = "";
      if (actual.trimEnd() === expected.trimEnd()) {
        reason = `trailing whitespace mismatch (document line has ${actual.length} chars, patch expected ${expected.length} chars)`;
      } else if (actual.trimStart() === expected.trimStart()) {
        reason = `indentation mismatch (document line has ${actual.length - actual.trimStart().length} leading spaces, patch expected ${expected.length - expected.trimStart().length})`;
      } else if (actual.replace(/\s+/g, " ").trim() === expected.replace(/\s+/g, " ").trim()) {
        reason = "internal whitespace differences";
      } else {
        reason = `content mismatch (expected: ${JSON.stringify(expected)}, found: ${JSON.stringify(actual)})`;
      }

      let hint = `Hunk ${hunkNum} ${opName} line failed at document line ${failingLineNum}: ${reason}.`;

      const firstExpected = requiredDocLines[0].content;
      const foundElsewhere: number[] = [];
      for (let i = 0; i < currentLines.length; i++) {
        if (currentLines[i] === firstExpected) {
          foundElsewhere.push(i + 1);
        }
      }
      const movedElsewhere = foundElsewhere.filter((line) => line !== expectedStartLine);
      if (movedElsewhere.length > 0) {
        hint += ` Matching context was found at line(s) ${movedElsewhere.join(", ")} instead of line ${expectedStartLine}; re-read document content and update hunk line numbers.`;
      } else {
        hint += ` Re-read document content to ensure context lines match the current text exactly.`;
      }

      return hint;
    }

    currentLines.splice(targetIdx, requiredDocLines.length, ...replacementLines);
    lineOffset += hunk.newLines - hunk.oldLines;
  }

  return "Context lines do not match document text with zero fuzz. Ensure all context lines match current document text exactly.";
}

/**
 * Validate and apply an ordered claim sequence against startText.
 * All-or-nothing: the first claim that fails invalidates the whole sequence.
 * Claim k applies with zero fuzz to the text claim k-1 produced and must
 * change it; error messages name the failing claim by its 1-based position.
 *
 * A claim that has the description of an earlier claim and changes the text
 * of that claim, or text next to it, is that claim given twice. The same
 * description on text elsewhere is another claim.
 */
export function applyClaimSequence(
  startText: string,
  documentPath: string,
  claims: readonly ClaimInput[],
): { ok: true; steps: AppliedClaimStep[] } | ReviewTransitionError | DuplicateClaimError {
  if (claims.length === 0) {
    throw new Error("applyClaimSequence requires at least one claim");
  }
  const steps: AppliedClaimStep[] = [];
  const targets: ClaimTarget[] = [];
  let text = startText;
  for (let i = 0; i < claims.length; i++) {
    const label = claims.length === 1 ? "The patch" : `Claim ${i + 1}'s patch`;
    const validation = validateAndParsePatch(claims[i].patch, documentPath);
    if (!validation.ok) {
      return {
        ok: false,
        code: "PATCH_INVALID",
        message: `${label} is invalid: ${validation.reason}`,
      };
    }
    const patch = validation.patch;
    const applied = applyPatch(text, patch, {
      autoConvertLineEndings: true,
      fuzzFactor: 0,
    });
    if (applied === false) {
      const detail = diagnoseHunkFailure(text, patch);
      return {
        ok: false,
        code: "PATCH_NOT_APPLICABLE",
        message:
          `${label} does not apply with zero fuzz to ` +
          (i === 0 ? "the current working text." : `the text claim ${i} produced.`) +
          ` ${detail}`,
      };
    }
    const textAfter = normalizeText(applied);
    // A no-op that is allowed through still burns a generation and creates a
    // packet with no reviewable suggestion, so reject it at the claim boundary.
    if (textAfter === text) {
      return {
        ok: false,
        code: "PATCH_INVALID",
        message: `${label} does not change the target document.`,
      };
    }
    // A claim is one reviewable change: its description must justify
    // exactly the hunk the reviewer keeps or undoes.
    const hunkStarts = hunkStartLines(text, textAfter);
    if (hunkStarts.length !== 1) {
      return {
        ok: false,
        code: "CLAIM_NOT_ATOMIC",
        message:
          `${label} changes ${hunkStarts.length} separate places (unified-diff hunks starting at lines ${hunkStarts.join(", ")} of the result). ` +
          "A claim must be exactly one hunk, and its description must justify that one change. " +
          `Split it into ${hunkStarts.length} claims, one per hunk, each with its own description.`,
      };
    }
    const { from, removedText, addedLength } = claimChange(text, textAfter);
    const change = ChangeSet.of(
      { from, to: from + removedText.length, insert: textAfter.slice(from, from + addedLength) },
      text.length,
    );
    const description = normalizeClaimDescription(claims[i].description);
    const earlier = targets.findIndex(
      (target) =>
        target.description === description && change.touchesRange(target.from, target.to) !== false,
    );
    if (earlier !== -1) {
      return {
        ok: false,
        code: "DUPLICATE_CLAIM",
        message:
          `Claim ${i + 1} has the description of claim ${earlier + 1} and changes the same text. ` +
          "Make the two changes one claim, or describe what each claim changes. " +
          "One description on changes to different text is accepted.",
        conflictingClaimIndices: [earlier, i],
      };
    }
    for (const target of targets) {
      target.from = change.mapPos(target.from, -1);
      target.to = change.mapPos(target.to, 1);
    }
    targets.push({ from, to: from + addedLength, description });
    steps.push({
      patch: claims[i].patch,
      description: claims[i].description,
      textAfter,
    });
    text = textAfter;
  }
  return { ok: true, steps };
}

/**
 * Apply an ordered claim sequence, opening the review when none exists yet.
 * Opening here is what makes an all-or-nothing batch honest: a sequence that
 * does not apply produces no plan at all, so there is no empty review to
 * roll back and no `review.started` announcing one.
 *
 * Each patch maps existing suggestions before its new suggestions are added.
 */
export function prepareProposalSubmission(input: {
  review: ActiveReviewState | undefined;
  documentId: string;
  documentPath: string;
  workingText: string;
  diskSha256: string;
  claims: readonly ClaimInput[];
  clientRequestId: string;
  requestFingerprint: string;
}): ReviewMutationPlan<SubmitProposalResponse> | ReviewTransitionError | DuplicateClaimError {
  if (input.review !== undefined && input.review.invalidated) {
    return {
      ok: false,
      code: "REVIEW_INVALIDATED",
      message: INVALIDATED_REVIEW_MESSAGE,
    };
  }
  const workingText = normalizeText(input.workingText);
  const opened = input.review === undefined;
  const next: ActiveReviewState =
    input.review === undefined
      ? {
          reviewId: randomUUID(),
          documentId: input.documentId,
          documentPath: input.documentPath,
          suggestions: [],
          generation: 0,
          packets: [],
          submissions: [],
          chunkComments: [],
          comments: [],
          diskFenceSha256: input.diskSha256,
          invalidated: false,
        }
      : cloneReview(input.review);

  const sequence = applyClaimSequence(workingText, next.documentPath, input.claims);
  if (!sequence.ok) {
    return sequence;
  }

  const events: AgentEventDraft[] = [];
  if (opened) {
    events.push({
      event: "review.started",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        generation: 0,
        unresolvedChunks: 0,
      },
    });
  }

  const packetIds: string[] = [];
  let textBefore = workingText;
  for (const step of sequence.steps) {
    const packetId = randomUUID();
    const packet: ReviewPacket = {
      packetId,
      reviewId: next.reviewId,
      clientRequestId: input.clientRequestId,
      requestFingerprint: input.requestFingerprint,
      description: step.description,
      appliedAt: new Date().toISOString(),
      patch: step.patch,
      applicationGeneration: next.generation + 1,
    };
    next.packets.push(packet);
    mapSuggestionAnchors(next.suggestions, changeSetForTextTransition(textBefore, step.textAfter));
    next.suggestions.push(suggestionForClaim(textBefore, step.textAfter, packetId));
    next.generation += 1;
    packetIds.push(packet.packetId);
    textBefore = step.textAfter;
  }

  const nextWorkingText = sequence.steps[sequence.steps.length - 1].textAfter;
  const unresolvedChunks = next.suggestions.filter(
    (suggestion) => suggestion.state === "proposed",
  ).length;

  const response: SubmitProposalResponse = {
    packetId: packetIds[packetIds.length - 1],
    packetIds,
    reviewId: next.reviewId,
    documentId: next.documentId,
    documentRevision: { sha256: sha256Text(nextWorkingText) },
    reviewGeneration: next.generation,
    unresolvedChunks,
    state: classifyReviewState(next.invalidated, unresolvedChunks),
  };
  // One event per packet, each carrying the state after the WHOLE sequence:
  // the intermediate texts never existed for any consumer.
  for (const packetId of packetIds) {
    events.push({
      event: "proposal.applied",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        packetId,
        generation: next.generation,
        unresolvedChunks,
      },
    });
  }
  // The ledger entry is appended here so it commits with the packets it
  // describes: a replay can only be answered by a state that also holds them.
  next.submissions.push({
    clientRequestId: input.clientRequestId,
    requestFingerprint: input.requestFingerprint,
    packetIds,
    response,
  });

  return { nextReview: next, nextWorkingText, response, events };
}

/**
 * Decide a single suggestion by its stable id — the ONE decision path
 * for both verbs.
 *
 * Accept makes the reference agree with the working text on the chunk (the
 * document does not change). Reject computes the working text with the chunk
 * restored to the reference. A stale id — the region changed since the
 * caller read it — fails with CHUNK_NOT_FOUND rather than acting on a
 * region that no longer means what the caller thought.
 */
export function prepareChunkDecision(input: {
  review: ActiveReviewState;
  workingText: string;
  chunkId: string;
  decision: ChunkDecision;
}): ReviewMutationPlan<ChunkDecisionResponse> | ReviewTransitionError {
  if (input.review.invalidated) {
    return {
      ok: false,
      code: "REVIEW_INVALIDATED",
      message: INVALIDATED_REVIEW_MESSAGE,
    };
  }
  const workingText = normalizeText(input.workingText);
  const next = cloneReview(input.review);
  const suggestion = next.suggestions.find(
    (candidate) => candidate.suggestionId === input.chunkId && candidate.state === "proposed",
  );
  if (suggestion === undefined) {
    return {
      ok: false,
      code: "CHUNK_NOT_FOUND",
      message: `Change ${input.chunkId} is no longer pending in this review.`,
    };
  }
  let nextWorkingText = workingText;
  if (input.decision === "accept") {
    suggestion.state = "accepted";
  } else {
    const changes = rejectionChangeSet([suggestion], workingText.length);
    nextWorkingText = applyChangeSet(workingText, changes);
    suggestion.state = "rejected";
    mapSuggestionAnchors(next.suggestions, changes);
  }
  const unresolvedChunks = next.suggestions.filter(
    (candidate) => candidate.state === "proposed",
  ).length;
  next.generation += 1;
  const events: AgentEventDraft[] = [
    {
      event: "review.changed",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        generation: next.generation,
        unresolvedChunks,
      },
    },
  ];

  if (unresolvedChunks === 0) {
    events.push({
      event: "review.resolved",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        generation: next.generation,
        unresolvedChunks: 0,
      },
    });
  }
  return {
    nextReview: next,
    nextWorkingText,
    response: {
      ok: true,
      reviewId: next.reviewId,
      documentId: next.documentId,
      chunkId: input.chunkId,
      decision: input.decision,
      reviewGeneration: next.generation,
      unresolvedChunks,
      state: classifyReviewState(next.invalidated, unresolvedChunks),
      documentRevision: { sha256: sha256Text(nextWorkingText) },
    },
    events,
  };
}

/**
 * Set, replace, or remove the comment on one outstanding chunk WITHOUT
 * deciding it. Pure annotation: the chunk stays outstanding and no text
 * moves. Non-empty text upserts the note; empty text removes it. Both
 * advance the generation — like a review-level comment, a chunk note is a
 * deliberate turn in the conversation — except emptying a chunk that
 * carries no note, which is a no-op and does NOT advance the generation.
 */
export function prepareChunkComment(input: {
  review: ActiveReviewState;
  workingText: string;
  chunkId: string;
  text: string;
}): ReviewMutationPlan<ChunkCommentResponse> | ReviewTransitionError {
  if (input.review.invalidated) {
    return {
      ok: false,
      code: "REVIEW_INVALIDATED",
      message: INVALIDATED_REVIEW_MESSAGE,
    };
  }
  const workingText = normalizeText(input.workingText);
  const next = cloneReview(input.review);
  const suggestion = next.suggestions.find(
    (candidate) => candidate.suggestionId === input.chunkId && candidate.state === "proposed",
  );
  if (suggestion === undefined) {
    return {
      ok: false,
      code: "CHUNK_NOT_FOUND",
      message: `Change ${input.chunkId} is no longer pending in this review.`,
    };
  }
  const response = (): ChunkCommentResponse => ({
    ok: true,
    reviewId: next.reviewId,
    documentId: next.documentId,
    chunkId: input.chunkId,
    reviewGeneration: next.generation,
  });
  const hadNote = next.chunkComments.some((note) => note.chunkId === input.chunkId);
  if (input.text === "" && !hadNote) {
    return { nextReview: next, nextWorkingText: workingText, response: response(), events: [] };
  }
  next.chunkComments = next.chunkComments.filter((note) => note.chunkId !== input.chunkId);
  if (input.text !== "") {
    next.chunkComments.push({
      chunkId: input.chunkId,
      comment: input.text,
      commentedAt: new Date().toISOString(),
    });
  }
  next.generation += 1;
  const events: AgentEventDraft[] = [
    {
      event: "review.commented",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        chunkId: input.chunkId,
        // Absent comment = the reviewer cleared the note off this chunk.
        ...(input.text === "" ? {} : { comment: input.text }),
        generation: next.generation,
        unresolvedChunks: next.suggestions.filter((candidate) => candidate.state === "proposed")
          .length,
      },
    },
  ];
  return { nextReview: next, nextWorkingText: workingText, response: response(), events };
}

/**
 * Accept every proposed suggestion at once. The document does not change.
 * Owner edits stay outside the accepted suggestions. The generation advances
 * once.
 */
export function prepareAcceptAll(input: {
  review: ActiveReviewState;
  workingText: string;
}): ReviewMutationPlan<AcceptAllChunksResponse> | ReviewTransitionError {
  if (input.review.invalidated) {
    return {
      ok: false,
      code: "REVIEW_INVALIDATED",
      message: INVALIDATED_REVIEW_MESSAGE,
    };
  }
  const workingText = normalizeText(input.workingText);
  const next = cloneReview(input.review);
  const proposedCount = next.suggestions.filter(
    (suggestion) => suggestion.state === "proposed",
  ).length;
  for (const suggestion of next.suggestions) {
    if (suggestion.state === "proposed") {
      suggestion.state = "accepted";
    }
  }
  next.generation += 1;
  const events: AgentEventDraft[] = [
    {
      event: "review.changed",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        generation: next.generation,
        unresolvedChunks: 0,
      },
    },
    {
      event: "review.resolved",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        generation: next.generation,
        unresolvedChunks: 0,
      },
    },
  ];
  return {
    nextReview: next,
    nextWorkingText: workingText,
    response: {
      ok: true,
      reviewId: next.reviewId,
      documentId: next.documentId,
      acceptedChunks: proposedCount,
      reviewGeneration: next.generation,
      unresolvedChunks: 0,
      state: classifyReviewState(next.invalidated, 0),
      documentRevision: { sha256: sha256Text(workingText) },
    },
    events,
  };
}

/**
 * Clear all unresolved suggestions: the working text becomes the reference.
 * Preserves accepted changes; discards only currently unresolved material.
 */
export function prepareClear(input: {
  review: ActiveReviewState;
  workingText: string;
}): ReviewMutationPlan<ClearReviewResponse> {
  const next = cloneReview(input.review);
  const workingText = normalizeText(input.workingText);
  const nextWorkingText = rejectSuggestions(next, workingText);
  next.generation += 1;
  const events: AgentEventDraft[] = [
    {
      event: "review.cleared",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        generation: next.generation,
        unresolvedChunks: 0,
      },
    },
  ];
  return {
    nextReview: next,
    nextWorkingText,
    response: {
      ok: true,
      reviewId: next.reviewId,
      documentId: next.documentId,
      state: "cleared",
      documentRevision: { sha256: sha256Text(nextWorkingText) },
      reviewGeneration: next.generation,
      unresolvedChunks: 0,
    },
    events,
  };
}

/**
 * Freeze a review whose file changed on disk under it. Its anchors index
 * `workingText`, which it keeps as its frozen text. A review already frozen
 * keeps the text it was frozen against.
 */
export function freezeReview(review: ActiveReviewState, workingText: string): ActiveReviewState {
  return review.invalidated ? review : { ...review, invalidated: true, frozenText: workingText };
}

function anchoredText(suggestion: ReviewSuggestion, text: string): string {
  return suggestion.anchors.map((anchor) => text.slice(anchor.from, anchor.to)).join("");
}

/**
 * Map a frozen review onto the current text and make it live again. The
 * change set is the text diff from the frozen text to the current text, so a
 * suggestion whose text survives keeps its anchors, and a suggestion whose
 * text the diff removes is withdrawn. The review is fenced to the file as it
 * is now. The current text itself does not change.
 */
export function prepareReapply(input: {
  review: ActiveReviewState;
  currentText: string;
  diskSha256: string;
}): ReviewMutationPlan<ReapplyReviewResponse> | ReviewTransitionError {
  if (!input.review.invalidated) {
    return {
      ok: false,
      code: "REVIEW_NOT_INVALIDATED",
      message: "This review is still current, so there is nothing to reapply.",
    };
  }
  const currentText = normalizeText(input.currentText);
  const frozenText = input.review.frozenText;
  const frozen = cloneReview(input.review);
  const agentTextBefore = new Map(
    frozen.suggestions
      .filter((suggestion) => suggestion.state === "proposed")
      .map((suggestion) => [suggestion.suggestionId, anchoredText(suggestion, frozenText)]),
  );
  mapSuggestionAnchors(frozen.suggestions, changeSetForTextTransition(frozenText, currentText));
  // Owner edits keep a suggestion whose agent text was partly written over.
  // Reapply revives only a suggestion whose agent text is all still there.
  for (const suggestion of frozen.suggestions) {
    if (
      suggestion.state === "proposed" &&
      anchoredText(suggestion, currentText) !== agentTextBefore.get(suggestion.suggestionId)
    ) {
      suggestion.state = "withdrawn";
    }
  }
  const proposedBefore = [...agentTextBefore.keys()];
  const { frozenText: _frozenText, ...fields } = frozen;
  const next: ActiveReviewState = {
    ...fields,
    invalidated: false,
    diskFenceSha256: input.diskSha256,
    generation: frozen.generation + 1,
  };
  const withdrawnChunkIds = proposedBefore.filter(
    (suggestionId) =>
      next.suggestions.find((suggestion) => suggestion.suggestionId === suggestionId)?.state ===
      "withdrawn",
  );
  const unresolvedChunks = next.suggestions.filter(
    (suggestion) => suggestion.state === "proposed",
  ).length;
  return {
    nextReview: next,
    nextWorkingText: currentText,
    response: {
      ok: true,
      reviewId: next.reviewId,
      documentId: next.documentId,
      reviewGeneration: next.generation,
      unresolvedChunks,
      withdrawnChunkIds,
      state: classifyReviewState(false, unresolvedChunks),
    },
    events: [
      {
        event: "review.changed",
        payload: {
          reviewId: next.reviewId,
          documentId: next.documentId,
          generation: next.generation,
          unresolvedChunks,
        },
      },
    ],
  };
}

/**
 * Attach a review-level comment. Advances the generation — a comment is a
 * deliberate turn in the conversation, and the generation cursor IS the
 * "what changed since my last turn" query.
 */
export function prepareReviewComment(input: {
  review: ActiveReviewState;
  workingText: string;
  text: string;
}): ReviewMutationPlan<AddReviewCommentResponse> {
  const workingText = normalizeText(input.workingText);
  const next = cloneReview(input.review);
  const comment: ReviewComment = {
    text: input.text,
    createdAt: new Date().toISOString(),
  };
  next.comments.push(comment);
  next.generation += 1;
  return {
    nextReview: next,
    nextWorkingText: workingText,
    response: {
      ok: true,
      reviewId: next.reviewId,
      documentId: next.documentId,
      reviewGeneration: next.generation,
      comment,
    },
    events: [
      {
        event: "review.commented",
        payload: {
          reviewId: next.reviewId,
          documentId: next.documentId,
          comment: comment.text,
          generation: next.generation,
        },
      },
    ],
  };
}

/**
 * Retract any unresolved proposal packet. Suggestions are stable entities in
 * current-buffer coordinates, so later proposals and owner edits do not make
 * an older packet immutable: removing its suggestion changes only the agent
 * text that still belongs to that packet and restores only what it removed.
 */
export function prepareRetraction(input: {
  review: ActiveReviewState;
  workingText: string;
  packetId: string;
}): ReviewMutationPlan<RetractProposalResponse> | RetractionError {
  const refuse = (message: string): RetractionError => ({
    ok: false,
    code: "PACKET_NOT_RETRACTABLE",
    message,
    reviewId: input.review.reviewId,
  });
  const packetIndex = input.review.packets.findIndex(
    (packet) => packet.packetId === input.packetId,
  );
  if (packetIndex === -1) {
    return { ok: false, code: "PROPOSAL_NOT_FOUND", message: "Proposal not found." };
  }
  const workingText = normalizeText(input.workingText);
  const next = cloneReview(input.review);
  const retractedSuggestions = next.suggestions.filter(
    (suggestion) => suggestion.packetId === input.packetId,
  );
  if (
    retractedSuggestions.length === 0 ||
    retractedSuggestions.some((suggestion) => suggestion.state !== "proposed")
  ) {
    return refuse("Only an unresolved proposal can be retracted.");
  }
  const retractionChanges = rejectionChangeSet(retractedSuggestions, workingText.length);
  const nextWorkingText = applyChangeSet(workingText, retractionChanges);
  next.packets.splice(packetIndex, 1);
  const retractedSuggestionIds = new Set(
    retractedSuggestions.map((suggestion) => suggestion.suggestionId),
  );
  next.suggestions = next.suggestions.filter(
    (suggestion) => suggestion.packetId !== input.packetId,
  );
  next.chunkComments = next.chunkComments.filter(
    (comment) => !retractedSuggestionIds.has(comment.chunkId),
  );
  next.generation += 1;
  mapSuggestionAnchors(next.suggestions, retractionChanges);
  const unresolvedChunks = next.suggestions.filter(
    (suggestion) => suggestion.state === "proposed",
  ).length;
  const events: AgentEventDraft[] = [
    {
      event: "proposal.retracted",
      payload: {
        reviewId: next.reviewId,
        documentId: next.documentId,
        packetId: input.packetId,
        generation: next.generation,
        unresolvedChunks,
      },
    },
  ];
  return {
    nextReview: next,
    nextWorkingText,
    response: {
      ok: true,
      retracted: true,
      packetId: input.packetId,
      reviewId: next.reviewId,
      documentId: next.documentId,
      reviewGeneration: next.generation,
      unresolvedChunks,
      documentRevision: { sha256: sha256Text(nextWorkingText) },
    },
    events,
  };
}

/**
 * Reconcile a review against a working text that changed outside it —
 * ordinary editor typing. No decision was made, so the generation does not
 * advance and the document is not rewritten. Returns undefined when no
 * suggestion coordinate or state changed.
 */
export function prepareWorkingTextEdit(input: {
  review: ActiveReviewState;
  workingText: string;
  changes: ChangeDesc;
}): ReviewMutationPlan<void> | undefined {
  // A frozen review's anchors index its frozen text, not the buffer.
  if (input.review.invalidated) {
    return undefined;
  }
  const workingText = normalizeText(input.workingText);
  const next = cloneReview(input.review);
  const anchorsChanged = mapSuggestionAnchors(next.suggestions, input.changes);
  if (!anchorsChanged) {
    return undefined;
  }
  return {
    nextReview: next,
    nextWorkingText: workingText,
    response: undefined,
    events: [],
  };
}
