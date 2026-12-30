/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Review transition and projection tests
 * CVM-Role:        Test
 * Maintainer:     D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Tests the pure review transitions and the store's read
 *                  projections. Application ordering belongs to the
 *                  collaboration application service tests.
 *
 * END HEADER
 */

import { ChangeSet } from "@codemirror/state";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { strict as assert } from "assert";
import { createPatch } from "diff";
import {
  collaborationSidecar,
  proposalRequestFingerprint,
  ReviewDiffStore,
  reviewFromSidecar,
} from "source/app/service-providers/documents/review-diff-store";
import {
  isTransitionError,
  prepareChunkComment,
  prepareChunkDecision,
  prepareClear,
  prepareProposalSubmission,
  prepareRetraction,
  prepareWorkingTextEdit,
  type ReviewTransitionError,
} from "source/app/service-providers/documents/review-transitions";

const DOCUMENT_ID = "doc-test";
const DOCUMENT_PATH = "/home/user/note.md";

function patch(oldText: string, newText: string): string {
  return createPatch(DOCUMENT_PATH, oldText, newText, "", "", { context: 3 });
}

function committedProposal(baseline: string, proposed: string, clientRequestId = "request-1") {
  const claims = [{ patch: patch(baseline, proposed), description: "one claim" }];
  const plan = prepareProposalSubmission({
    review: undefined,
    documentId: DOCUMENT_ID,
    documentPath: DOCUMENT_PATH,
    workingText: baseline,
    diskSha256: sha256Text(baseline),
    claims,
    clientRequestId,
    requestFingerprint: proposalRequestFingerprint({
      documentId: DOCUMENT_ID,
      baselineSha256: sha256Text(baseline),
      expectedReviewGeneration: 0,
      claims,
    }),
  });
  if (isTransitionError(plan)) {
    throw new Error(plan.code);
  }
  return plan;
}

function withReview(baseline: string, proposed: string) {
  const plan = committedProposal(baseline, proposed);
  return { review: plan.nextReview, workingText: plan.nextWorkingText };
}

function assertTransitionError(value: unknown, code: string): void {
  assert.equal((value as { ok?: boolean }).ok, false);
  assert.equal((value as ReviewTransitionError).code, code);
}

describe("pure review transitions", function () {
  it("applies ordered claims as separate packets", function () {
    const baseline = "alpha\nbeta\ngamma\n";
    const first = "alpha\nBETA\ngamma\n";
    const second = "alpha\nBETA\nGAMMA\n";
    const claims = [
      { patch: patch(baseline, first), description: "capitalize beta" },
      { patch: patch(first, second), description: "capitalize gamma" },
    ];
    const result = prepareProposalSubmission({
      review: undefined,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: baseline,
      diskSha256: sha256Text(baseline),
      claims,
      clientRequestId: "batch-1",
      requestFingerprint: sha256Text("batch-1"),
    });
    assert.ok(!isTransitionError(result));
    assert.equal(result.nextWorkingText, second);
    assert.equal(result.nextReview?.packets.length, 2);
    assert.deepEqual(result.nextReview?.submissions[0].packetIds, result.response.packetIds);
  });

  it("makes one suggestion of a claim that rewrites adjacent lines", function () {
    const baseline = "Intro.\n\n::: {#def-forms}\n\n## Forms\n\nBody.\n:::\n";
    const proposed = 'Intro.\n\n::: {#def-forms .title="Forms"}\n\nBody.\n:::\n';
    const { review, workingText } = withReview(baseline, proposed);
    assert.equal(review.suggestions.length, 1);
    const [suggestion] = review.suggestions;
    const [anchor] = suggestion.anchors;
    assert.equal(workingText.slice(anchor.from, anchor.to), ' .title="Forms"}');
    assert.equal(suggestion.removedText, "}\n\n## Forms");
  });

  it("refuses a claim whose change is two separate hunks", function () {
    const filler = "same\n".repeat(7);
    const baseline = `alpha\n${filler}omega\n`;
    const result = prepareProposalSubmission({
      review: undefined,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: baseline,
      diskSha256: sha256Text(baseline),
      claims: [{ patch: patch(baseline, `ALPHA\n${filler}OMEGA\n`), description: "capitalize" }],
      clientRequestId: "compound",
      requestFingerprint: sha256Text("compound"),
    });
    assertTransitionError(result, "CLAIM_NOT_ATOMIC");
    assert.match((result as ReviewTransitionError).message, /lines 1, 6/);
  });

  it("refuses a patch that does not apply and leaves no candidate state", function () {
    const baseline = "alpha\nbeta\n";
    const result = prepareProposalSubmission({
      review: undefined,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: baseline,
      diskSha256: sha256Text(baseline),
      claims: [{ patch: patch("unrelated\n", "other\n"), description: "wrong base" }],
      clientRequestId: "refused",
      requestFingerprint: sha256Text("refused"),
    });
    assertTransitionError(result, "PATCH_NOT_APPLICABLE");
    assert.match((result as ReviewTransitionError).message, /Hunk 1/);
  });

  it("provides targeted hunk failure diagnostics for whitespace and indentation mismatches", function () {
    const baseline = "- item 1\n  - item 2\n  - item 3\n";
    const indentedPatch =
      "--- document\n+++ document\n@@ -1,3 +1,3 @@\n - item 1\n    - item 2\n - item 3\n";
    const result = prepareProposalSubmission({
      review: undefined,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: baseline,
      diskSha256: sha256Text(baseline),
      claims: [{ patch: indentedPatch, description: "indent mismatch" }],
      clientRequestId: "test-indent",
      requestFingerprint: sha256Text("test-indent"),
    });
    assertTransitionError(result, "PATCH_NOT_APPLICABLE");
    const msg = (result as ReviewTransitionError).message;
    assert.match(msg, /indentation mismatch/);
    assert.match(msg, /document line 2/);
  });

  it("provides targeted patch invalid diagnostics for bad headers and diff syntax errors", function () {
    const baseline = "alpha\nbeta\n";
    const badHeader = "--- a/wrong.md\n+++ b/wrong.md\n@@ -1,2 +1,2 @@\n alpha\n-beta\n+BETA\n";
    const resultHeader = prepareProposalSubmission({
      review: undefined,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: baseline,
      diskSha256: sha256Text(baseline),
      claims: [{ patch: badHeader, description: "bad header" }],
      clientRequestId: "test-header",
      requestFingerprint: sha256Text("test-header"),
    });
    assertTransitionError(resultHeader, "PATCH_INVALID");
    assert.match((resultHeader as ReviewTransitionError).message, /headers/);
    assert.match((resultHeader as ReviewTransitionError).message, /wrong\.md/);

    const badSyntax = "--- document\n+++ document\n@@ -1,5 +1,5 @@\n alpha\n-beta\n+BETA\n";
    const resultSyntax = prepareProposalSubmission({
      review: undefined,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: baseline,
      diskSha256: sha256Text(baseline),
      claims: [{ patch: badSyntax, description: "bad syntax" }],
      clientRequestId: "test-syntax",
      requestFingerprint: sha256Text("test-syntax"),
    });
    assertTransitionError(resultSyntax, "PATCH_INVALID");
    assert.match((resultSyntax as ReviewTransitionError).message, /syntax error/i);
  });

  it("decides chunks, carries comments, and clears unresolved state", function () {
    const { review, workingText } = withReview("alpha\nbeta\n", "ALPHA\nBETA\n");
    const chunks = new ReviewDiffStore();
    chunks.replaceReview(DOCUMENT_ID, review);
    const outstanding = chunks.getOutstandingChunks(DOCUMENT_ID, workingText)!;
    assert.ok(outstanding.length > 0);

    const noted = prepareChunkComment({
      review,
      workingText,
      chunkId: outstanding[0].chunkId,
      text: "check this",
    });
    assert.ok(!isTransitionError(noted));
    assert.equal(noted.nextReview?.chunkComments.length, 1);

    const decided = prepareChunkDecision({
      review: noted.nextReview,
      workingText,
      chunkId: outstanding[0].chunkId,
      decision: "accept",
    });
    assert.ok(!isTransitionError(decided));
    assert.equal(decided.nextReview?.suggestions[0].state, "accepted");

    const cleared = prepareClear({ review, workingText });
    assert.ok(!isTransitionError(cleared));
    assert.equal(cleared.response.state, "cleared");
    assert.equal(cleared.nextReview?.generation, review.generation + 1);
    assert.equal(cleared.nextWorkingText, "alpha\nbeta\n");
  });

  it("retracts an older unresolved packet without discarding a later overlapping proposal", function () {
    const first = committedProposal("alpha\n", "ALPHA\n");
    const firstPacket = first.nextReview.packets.at(-1)!.packetId;
    const second = prepareProposalSubmission({
      review: first.nextReview,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: first.nextWorkingText,
      diskSha256: first.nextReview.diskFenceSha256,
      claims: [
        {
          patch: patch(first.nextWorkingText, "AL-PHA\n"),
          description: "insert a hyphen inside the first proposal",
        },
      ],
      clientRequestId: "request-2",
      requestFingerprint: sha256Text("request-2"),
    });
    assert.ok(!isTransitionError(second));
    const laterPacket = second.nextReview.packets.at(-1)!.packetId;
    const retracted = prepareRetraction({
      review: second.nextReview,
      workingText: second.nextWorkingText,
      packetId: firstPacket,
    });
    assert.ok(!isTransitionError(retracted));
    assert.equal(retracted.nextWorkingText, "alpha-\n");
    assert.equal(retracted.nextReview?.packets.length, 1);
    assert.equal(retracted.nextReview?.packets[0].packetId, laterPacket);
    const store = new ReviewDiffStore();
    store.replaceReview(DOCUMENT_ID, retracted.nextReview);
    assert.equal(
      store.getOutstandingChunks(DOCUMENT_ID, retracted.nextWorkingText)?.[0].workingText,
      "-",
    );
  });

  it("refuses retraction after the proposal was adjudicated", function () {
    const { review, workingText } = withReview("alpha\n", "ALPHA\n");
    const packetId = review.packets[0].packetId;
    const store = new ReviewDiffStore();
    store.replaceReview(DOCUMENT_ID, review);
    const chunk = store.getOutstandingChunks(DOCUMENT_ID, workingText)![0];
    const accepted = prepareChunkDecision({
      review,
      workingText,
      chunkId: chunk.chunkId,
      decision: "accept",
    });
    assert.ok(!isTransitionError(accepted));

    const refused = prepareRetraction({
      review: accepted.nextReview,
      workingText: accepted.nextWorkingText,
      packetId,
    });
    assertTransitionError(refused, "PACKET_NOT_RETRACTABLE");
  });

  it("keeps preparation pure and drafts events without emitting them", function () {
    const { review, workingText } = withReview("alpha\n", "ALPHA\n");
    const before = structuredClone(review);
    const chunks = new ReviewDiffStore();
    chunks.replaceReview(DOCUMENT_ID, review);
    const chunk = chunks.getOutstandingChunks(DOCUMENT_ID, workingText)![0];
    const decision = prepareChunkDecision({
      review,
      workingText,
      chunkId: chunk.chunkId,
      decision: "accept",
    });
    assert.ok(!isTransitionError(decision));
    assert.ok(decision.events.some((event) => event.event === "review.changed"));
    assert.deepEqual(review, before);

    const refused = prepareRetraction({
      review,
      workingText,
      packetId: "not-the-latest-packet",
    });
    assertTransitionError(refused, "PROPOSAL_NOT_FOUND");
    assert.deepEqual(review, before);
  });
});

describe("suggestions through owner edits and later claims", function () {
  it("reconciles a working-text edit without mutating the input", function () {
    const baseline = "alpha\n";
    const { review, workingText } = withReview(baseline, "ALPHA\n");
    const store = new ReviewDiffStore();
    store.replaceReview(DOCUMENT_ID, review);
    const chunk = store.getOutstandingChunks(DOCUMENT_ID, workingText)![0];
    const noted = prepareChunkComment({
      review,
      workingText,
      chunkId: chunk.chunkId,
      text: "keep this context",
    });
    assert.ok(!isTransitionError(noted));
    const before = structuredClone(noted.nextReview);
    const edit = prepareWorkingTextEdit({
      review: noted.nextReview,
      workingText: baseline,
      changes: ChangeSet.of(
        { from: 0, to: workingText.length, insert: baseline },
        workingText.length,
      ),
    });
    assert.ok(edit !== undefined);
    assert.deepEqual(noted.nextReview, before);
  });

  it("maps a deletion restoration when owner text lands before its seam", function () {
    const baseline = "one middle two\n";
    const proposed = "one middle\n";
    const { review, workingText } = withReview(baseline, proposed);
    assert.deepEqual(
      review.suggestions.map((suggestion) => suggestion.anchors),
      [[{ from: 10, to: 10 }]],
    );
    const insertionAt = workingText.indexOf("middle");
    const ownerText = "OWNER ";
    const edited = workingText.slice(0, insertionAt) + ownerText + workingText.slice(insertionAt);
    const edit = prepareWorkingTextEdit({
      review,
      workingText: edited,
      changes: ChangeSet.of({ from: insertionAt, insert: ownerText }, workingText.length),
    });
    assert.ok(edit !== undefined);

    const rejected = prepareClear({
      review: edit.nextReview,
      workingText: edited,
    });
    assert.ok(!isTransitionError(rejected));
    assert.equal(rejected.nextWorkingText, "one OWNER middle two\n");
  });

  it("keeps the owner's text when rejecting a suggestion the owner wrote over", function () {
    const { review, workingText } = withReview("alpha beta\n", "alpha GAMMA\n");
    const from = workingText.indexOf("GAMMA");
    const edited = workingText.replace("GAMMA", "OWNER");
    const edit = prepareWorkingTextEdit({
      review,
      workingText: edited,
      changes: ChangeSet.of(
        { from, to: from + "GAMMA".length, insert: "OWNER" },
        workingText.length,
      ),
    });
    // No plan means the edit left the review as it was.
    const reviewAfterEdit = edit?.nextReview ?? review;
    assert.equal(
      reviewAfterEdit.suggestions[0].state,
      "proposed",
      "the suggestion keeps its identity while it has text to restore",
    );

    const rejected = prepareClear({ review: reviewAfterEdit, workingText: edited });
    assert.ok(!isTransitionError(rejected));
    assert.equal(rejected.nextWorkingText, "alpha betaOWNER\n");
  });

  it("maps an earlier suggestion through a later claim and later rejection", function () {
    const baseline = "alpha beta\n";
    const first = "ALPHA beta\n";
    const final = "prefix ALPHA beta\n";
    const claims = [
      { patch: patch(baseline, first), description: "capitalize alpha" },
      { patch: patch(first, final), description: "add prefix" },
    ];
    const submitted = prepareProposalSubmission({
      review: undefined,
      documentId: DOCUMENT_ID,
      documentPath: DOCUMENT_PATH,
      workingText: baseline,
      diskSha256: sha256Text(baseline),
      claims,
      clientRequestId: "mapped-claims",
      requestFingerprint: sha256Text("mapped-claims"),
    });
    assert.ok(!isTransitionError(submitted));
    const store = new ReviewDiffStore();
    store.replaceReview(DOCUMENT_ID, submitted.nextReview);
    const chunks = store.getOutstandingChunks(DOCUMENT_ID, final)!;
    const capitalized = chunks.find((chunk) => chunk.descriptions.includes("capitalize alpha"));
    const prefixed = chunks.find((chunk) => chunk.descriptions.includes("add prefix"));
    assert.equal(capitalized?.workingText, "ALPHA");
    assert.equal(prefixed?.workingText, "prefix ");

    const prefixRejected = prepareChunkDecision({
      review: submitted.nextReview,
      workingText: final,
      chunkId: prefixed!.chunkId,
      decision: "reject",
    });
    assert.ok(!isTransitionError(prefixRejected));
    assert.equal(prefixRejected.nextWorkingText, first);

    const capitalRejected = prepareChunkDecision({
      review: prefixRejected.nextReview,
      workingText: prefixRejected.nextWorkingText,
      chunkId: capitalized!.chunkId,
      decision: "reject",
    });
    assert.ok(!isTransitionError(capitalRejected));
    assert.equal(capitalRejected.nextWorkingText, baseline);
  });

  it("maps sibling identity through rejection of repeated text", function () {
    const { review } = withReview("", "aa");
    const packetId = review.packets[0].packetId;
    review.suggestions = [
      {
        suggestionId: "first-a",
        packetId,
        kind: "insertion",
        removedText: "",
        restorations: [],
        anchors: [{ from: 0, to: 1 }],
        seam: 0,
        state: "proposed",
      },
      {
        suggestionId: "second-a",
        packetId,
        kind: "insertion",
        removedText: "",
        restorations: [],
        anchors: [{ from: 1, to: 2 }],
        seam: 1,
        state: "proposed",
      },
    ];
    const firstRejected = prepareChunkDecision({
      review,
      workingText: "aa",
      chunkId: "first-a",
      decision: "reject",
    });
    assert.ok(!isTransitionError(firstRejected));
    assert.equal(firstRejected.nextWorkingText, "a");
    assert.deepEqual(firstRejected.nextReview?.suggestions[1].anchors, [{ from: 0, to: 1 }]);

    const secondRejected = prepareChunkDecision({
      review: firstRejected.nextReview,
      workingText: firstRejected.nextWorkingText,
      chunkId: "second-a",
      decision: "reject",
    });
    assert.ok(!isTransitionError(secondRejected));
    assert.equal(secondRejected.nextWorkingText, "");
  });

  it("keeps the first twin in its place when the author decides the second twin first (#57)", function () {
    // Two insertions of the same text, one after the other. The spec above
    // decides the first one first; an author can start with the second.
    const { review } = withReview("", "aa");
    const packetId = review.packets[0].packetId;
    review.suggestions = [
      {
        suggestionId: "first-a",
        packetId,
        kind: "insertion",
        removedText: "",
        restorations: [],
        anchors: [{ from: 0, to: 1 }],
        seam: 0,
        state: "proposed",
      },
      {
        suggestionId: "second-a",
        packetId,
        kind: "insertion",
        removedText: "",
        restorations: [],
        anchors: [{ from: 1, to: 2 }],
        seam: 1,
        state: "proposed",
      },
    ];

    const secondRejected = prepareChunkDecision({
      review,
      workingText: "aa",
      chunkId: "second-a",
      decision: "reject",
    });
    assert.ok(!isTransitionError(secondRejected));
    assert.equal(secondRejected.nextWorkingText, "a");
    assert.deepEqual(
      secondRejected.nextReview?.suggestions[0].anchors,
      [{ from: 0, to: 1 }],
      "the first twin keeps its text: the rejected text was after it",
    );
    assert.equal(secondRejected.nextReview?.suggestions[0].state, "proposed");

    const firstAccepted = prepareChunkDecision({
      review: secondRejected.nextReview,
      workingText: secondRejected.nextWorkingText,
      chunkId: "first-a",
      decision: "accept",
    });
    assert.ok(!isTransitionError(firstAccepted));
    assert.equal(firstAccepted.nextWorkingText, "a", "the accepted twin stays in the text");
  });

  for (const decision of ["accept", "reject"] as const) {
    it(`${decision}s a claim that puts one blank line in the place of a line of text (#57)`, function () {
      const baseline = "one\ntwo\nthree\n";
      const proposed = "one\n\nthree\n";
      const { review, workingText } = withReview(baseline, proposed);
      assert.equal(workingText, proposed, "the working text holds the proposal");
      assert.equal(review.suggestions.length, 1, "the claim is one suggestion");

      const decided = prepareChunkDecision({
        review,
        workingText,
        chunkId: review.suggestions[0].suggestionId,
        decision,
      });

      assert.ok(!isTransitionError(decided));
      assert.equal(
        decided.nextWorkingText,
        decision === "accept" ? proposed : baseline,
        "an accept keeps the blank line, and a reject gives the line of text back",
      );
    });
  }

  it("withdraws a suggestion when an owner edit destroys its complete anchor", function () {
    const baseline = "prefix suffix\n";
    const proposed = "prefix AGENT suffix\n";
    const { review, workingText } = withReview(baseline, proposed);
    const anchor = review.suggestions[0].anchors[0];
    const edited = workingText.slice(0, anchor.from) + workingText.slice(anchor.to);
    const edit = prepareWorkingTextEdit({
      review,
      workingText: edited,
      changes: ChangeSet.of({ from: anchor.from, to: anchor.to }, workingText.length),
    });
    assert.ok(edit !== undefined);
    assert.equal(edit.nextReview?.suggestions[0].state, "withdrawn");
    const store = new ReviewDiffStore();
    store.replaceReview(DOCUMENT_ID, edit.nextReview);
    assert.deepEqual(store.getOutstandingChunks(DOCUMENT_ID, edited), []);
  });

  it("round-trips packet attribution through the sidecar", function () {
    const { review, workingText } = withReview("alpha\n", "ALPHA\n");
    const restored = reviewFromSidecar(
      "restored",
      collaborationSidecar({
        documentPath: review.documentPath,
        workingText,
        diskFenceSha256: review.diskFenceSha256,
        review,
        endedReview: undefined,
        annotations: { generation: 0, items: [] },
      }),
    );
    assert.deepEqual(restored.suggestions, review.suggestions);
    assert.deepEqual(restored.submissions, review.submissions);
  });
});

describe("ReviewDiffStore projections", function () {
  it("derive status, chunks, and a composite diff from live text", function () {
    const { review, workingText } = withReview("alpha\n", "ALPHA\n");
    const store = new ReviewDiffStore();
    store.replaceReview(DOCUMENT_ID, review);
    const status = store.getStatus(DOCUMENT_ID, workingText)!;
    assert.equal(status.unresolvedChunks, 1);
    assert.ok(store.getOutstandingChunks(DOCUMENT_ID, workingText)?.length === 1);
    assert.equal(store.getReviewDiff(DOCUMENT_ID, workingText)?.includes("-alpha"), true);
  });
});
