/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CollaborationStore specs
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Drives the store of the collaboration state against a real
 *                  SQLite file and a real directory of the JSON files that
 *                  earlier versions of the application wrote. The specs hold
 *                  what the store promises to its callers: state comes back
 *                  as it was written, also through the text edits stored
 *                  behind it; a refused write leaves the state before it; the
 *                  state of a legacy file is imported one time and without
 *                  loss; and a file that this version cannot read keeps its
 *                  bytes, is named, and is never hidden by new state.
 *
 * END HEADER
 */

import { DatabaseSync } from "node:sqlite";
import { ChangeSet } from "@codemirror/state";
import type { TextAnnotation } from "@dzack/pandoc-editor/types/annotation-domain";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { strict as assert } from "assert";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import os from "os";
import path from "path";
import type { CollaborationSidecarData } from "source/app/service-providers/documents/collaboration-sidecar-schema";
import {
  CollaborationStateUnreadableError,
  CollaborationStore,
} from "source/app/service-providers/documents/collaboration-store";
import { collaborationSidecarFilePath } from "source/app/service-providers/documents/legacy-collaboration-sidecar";
import { allowWrites, refuseWrites } from "./database-lock";

const FINGERPRINT = "1111111111111111111111111111111111111111111111111111111111111111";

/** The version-5 `review` block: everything version 4 kept flat, now nested. */
function persistedReview(): CollaborationSidecarData["review"] & object {
  return {
    reviewId: "review-1",
    generation: 1,
    invalidated: false,
    packets: [
      {
        packetId: "packet-1",
        reviewId: "review-1",
        clientRequestId: "request-1",
        requestFingerprint: FINGERPRINT,
        description: "capitalize alpha",
        appliedAt: "2026-08-01T00:00:00.000Z",
        patch: "--- document\n+++ document\n@@ -1 +1 @@\n-alpha\n+ALPHA\n",
        applicationGeneration: 1,
      },
    ],
    suggestions: [
      {
        suggestionId: "suggestion-1",
        packetId: "packet-1",
        kind: "substitution" as const,
        removedText: "alpha",
        restorations: [{ at: 0, text: "alpha" }],
        anchors: [{ from: 0, to: 5 }],
        seam: 0,
        state: "proposed" as const,
      },
    ],
    submissions: [
      {
        clientRequestId: "request-1",
        requestFingerprint: FINGERPRINT,
        packetIds: ["packet-1"],
        response: {
          packetId: "packet-1",
          packetIds: ["packet-1"],
          reviewId: "review-1",
          documentId: "doc-1",
          documentRevision: { sha256: FINGERPRINT },
          reviewGeneration: 1,
          unresolvedChunks: 1,
          state: "active" as const,
        },
      },
    ],
    chunkComments: [
      {
        chunkId: "suggestion-1",
        comment: "check this",
        commentedAt: "2026-08-01T00:01:00.000Z",
      },
    ],
    comments: [
      {
        text: "overall note",
        createdAt: "2026-08-01T00:02:00.000Z",
      },
    ],
  };
}

function sidecar(documentPath: string): CollaborationSidecarData {
  return {
    version: 5,
    documentPath,
    workingText: "ALPHA\n",
    diskFenceSha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    review: persistedReview(),
    annotations: { generation: 0, items: [] },
  };
}

/** The version-4 fixture on disk that this suite's migration cases lift. */
function legacySidecarBytes(documentPath: string): Record<string, unknown> {
  const review = persistedReview();
  return {
    version: 4,
    reviewId: review.reviewId,
    documentPath,
    workingText: "ALPHA\n",
    generation: review.generation,
    diskFenceSha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    invalidated: review.invalidated,
    packets: review.packets,
    suggestions: review.suggestions,
    submissions: review.submissions,
    chunkComments: review.chunkComments,
    comments: review.comments,
  };
}

function annotation(annotationId: string): TextAnnotation {
  return {
    annotationId,
    documentId: "doc-1",
    anchor: { state: "range", from: 0, to: 5, quotedText: "ALPHA" },
    state: "open",
    agentStatus: { state: "pending" },
    messages: [
      {
        messageId: "message-1",
        author: "owner",
        text: "check this capitalization",
        createdAt: "2026-08-01T00:00:00.000Z",
      },
      {
        messageId: "message-2",
        author: "agent",
        clientRequestId: "request-a1",
        text: "capitalization is intentional here",
        createdAt: "2026-08-01T00:03:00.000Z",
      },
    ],
    proposalActions: [
      {
        actionId: "action-1",
        packetId: "packet-1",
        reviewId: "review-1",
        linkedAt: "2026-08-01T00:04:00.000Z",
        terminalOutcome: "accepted",
      },
    ],
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:03:00.000Z",
  };
}

describe("CollaborationStore", function () {
  let directory: string;
  let databaseFile: string;
  let legacyDirectory: string;
  let documentPath: string;
  let store: CollaborationStore;

  /** The store of the next session of the application. */
  function restart(): void {
    store.close();
    store = new CollaborationStore(databaseFile, legacyDirectory);
  }

  function legacyFile(ofPath: string = documentPath): string {
    return collaborationSidecarFilePath(legacyDirectory, ofPath);
  }

  /** What an earlier version of the application left for `ofPath`, before the next session. */
  function persistLegacy(payload: unknown, ofPath: string = documentPath): string {
    mkdirSync(legacyDirectory, { recursive: true });
    const bytes = JSON.stringify(payload);
    writeFileSync(legacyFile(ofPath), bytes, "utf8");
    restart();
    return bytes;
  }

  beforeEach(function () {
    directory = mkdtempSync(path.join(os.tmpdir(), "zettlr-collaboration-store-"));
    databaseFile = path.join(directory, "collaboration.sqlite");
    legacyDirectory = path.join(directory, "review-sidecars");
    documentPath = path.join(directory, "document.md");
    store = new CollaborationStore(databaseFile, legacyDirectory);
  });

  afterEach(function () {
    allowWrites(databaseFile);
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  describe("the state of a document", function () {
    it("comes back as it was written, pendingSave included, also after a restart", function () {
      const written: CollaborationSidecarData = {
        ...sidecar(documentPath),
        annotations: { generation: 3, items: [annotation("annotation-1")] },
        pendingSave: { beforeDiskSha256: FINGERPRINT, afterDiskSha256: FINGERPRINT },
      };
      store.write(written);
      assert.deepEqual(store.read(documentPath), written);
      restart();
      assert.deepEqual(store.read(documentPath), written);
    });

    it("follows the text edits stored behind it, and a write covers them", function () {
      store.write({
        ...sidecar(documentPath),
        annotations: { generation: 1, items: [annotation("annotation-1")] },
      });

      // "ALPHA\n" becomes "An ALPHA\n" and then "An ALPHA.\n".
      store.appendEdits(documentPath, [
        ChangeSet.of({ from: 0, insert: "An " }, 6),
        ChangeSet.of({ from: 8, insert: "." }, 9),
      ]);
      restart();
      const edited = store.read(documentPath);

      assert.equal(edited?.workingText, "An ALPHA.\n");
      assert.deepEqual(edited.review?.suggestions[0].anchors, [{ from: 3, to: 8 }]);
      const anchor = edited.annotations.items[0].anchor;
      assert.deepEqual(anchor.state === "range" && [anchor.from, anchor.to], [3, 8]);

      store.write(edited);
      restart();
      assert.deepEqual(store.read(documentPath), edited, "no edit is applied a second time");
    });

    it("takes no text edit without a stored state", function () {
      assert.throws(
        () => store.appendEdits(documentPath, [ChangeSet.of({ from: 0, insert: "a" }, 0)]),
        /No state is stored/,
      );
    });

    it("stays as it was when the database refuses a write", function () {
      const first = sidecar(documentPath);
      store.write(first);

      refuseWrites(databaseFile);
      assert.throws(
        () => store.write({ ...first, workingText: "SECOND\n", review: null }),
        /database is locked/,
      );
      assert.throws(
        () => store.appendEdits(documentPath, [ChangeSet.of({ from: 0, insert: "a" }, 6)]),
        /database is locked/,
      );
      allowWrites(databaseFile);

      assert.deepEqual(store.read(documentPath), first);
    });

    it("moves with its document, and replaces the state at the new path", function () {
      const movedPath = path.join(directory, "moved.md");
      const moved = sidecar(documentPath);
      store.write({
        ...sidecar(movedPath),
        review: null,
        annotations: { generation: 1, items: [annotation("annotation-1")] },
      });
      store.write(moved);

      store.rename(documentPath, movedPath);

      assert.equal(store.read(documentPath), undefined);
      assert.deepEqual(store.list(), [{ ...moved, documentPath: movedPath }]);
    });

    it("is found by its review and by its proposal", function () {
      const written = sidecar(documentPath);
      store.write(written);

      assert.deepEqual(store.findReview("review-1"), written);
      assert.deepEqual(store.findReviewOfPacket("packet-1"), written);
      assert.equal(store.findReview("packet-1"), undefined);
      assert.equal(store.findReviewOfPacket("review-1"), undefined);
    });

    it("goes to no new document at the path once it is set aside, and stays in the database", function () {
      store.write(sidecar(documentPath));
      store.setAsideDocuments([documentPath]);

      assert.equal(store.read(documentPath), undefined);
      assert.equal(store.findReview("review-1"), undefined);
      assert.deepEqual(store.documentPaths(), []);
      store.close();
      const database = new DatabaseSync(databaseFile);
      const rows = database.prepare("SELECT former_path, working_text FROM document").all();
      database.close();
      assert.deepEqual(
        rows.map((row) => ({ ...row })),
        [{ former_path: documentPath, working_text: "ALPHA\n" }],
      );
    });

    it("is refused when its review is of another document", function () {
      const otherPath = path.join(directory, "other.md");
      store.write(sidecar(documentPath));

      assert.throws(() => store.write(sidecar(otherPath)), /belongs to another document/);
      assert.equal(store.read(otherPath), undefined);
      assert.deepEqual(store.read(documentPath), sidecar(documentPath));
    });
  });

  it("rejects a version-3 file rather than importing it", function () {
    persistLegacy({ ...legacySidecarBytes(documentPath), version: 3 });
    assert.throws(() => store.read(documentPath), /not a valid collaboration sidecar/);
  });

  it("rejects a field the schema does not declare", function () {
    persistLegacy({ ...sidecar(documentPath), savedAt: "2026-08-01T00:03:00.000Z" });
    assert.throws(() => store.read(documentPath), /not a valid collaboration sidecar/);
  });

  it("rejects a packet field retired from the suggestion model", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    const legacyPacket = { ...review.packets[0], refSpans: [{ from: 1, to: 2 }] };
    persistLegacy({ ...valid, review: { ...review, packets: [legacyPacket] } });
    assert.throws(() => store.read(documentPath), /not a valid collaboration sidecar/);
  });

  it("rejects a hash that is not a sha256", function () {
    persistLegacy({ ...sidecar(documentPath), diskFenceSha256: "fence" });
    assert.throws(() => store.read(documentPath), /diskFenceSha256/);
  });

  it("rejects duplicate suggestion identities", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    persistLegacy({
      ...valid,
      review: { ...review, suggestions: [review.suggestions[0], review.suggestions[0]] },
    });
    assert.throws(() => store.read(documentPath), /duplicate suggestion id suggestion-1/);
  });

  it("rejects a packet of another review, on a read and on a write (#57)", function () {
    // A review owns each packet of its sidecar. A packet that names another
    // review would bring the proposals of that review into this one.
    const valid = sidecar(documentPath);
    const review = valid.review!;
    const foreign = {
      ...valid,
      review: { ...review, packets: [{ ...review.packets[0], reviewId: "review-2" }] },
    };

    assert.throws(() => store.write(foreign), /packet packet-1 belongs to another review/);
    assert.equal(store.read(documentPath), undefined);

    persistLegacy(foreign);
    assert.throws(() => store.read(documentPath), /packet packet-1 belongs to another review/);
  });

  it("rejects two packets with one id (#57)", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    persistLegacy({
      ...valid,
      review: { ...review, packets: [review.packets[0], review.packets[0]] },
    });
    assert.throws(() => store.read(documentPath), /duplicate packet id packet-1/);
  });

  it("rejects a suggestion without an owning packet", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    persistLegacy({
      ...valid,
      review: {
        ...review,
        suggestions: [{ ...review.suggestions[0], packetId: "missing-packet" }],
      },
    });
    assert.throws(() => store.read(documentPath), /has no owning packet/);
  });

  it("rejects unsorted, overlapping, and out-of-bounds anchors", function () {
    const invalidAnchors = [
      [
        { from: 3, to: 5 },
        { from: 1, to: 2 },
      ],
      [
        { from: 0, to: 4 },
        { from: 3, to: 5 },
      ],
      [{ from: 0, to: 7 }],
      [{ from: -1, to: 1 }],
    ];
    for (const anchors of invalidAnchors) {
      const valid = sidecar(documentPath);
      const review = valid.review!;
      persistLegacy({
        ...valid,
        review: { ...review, suggestions: [{ ...review.suggestions[0], anchors }] },
      });
      assert.throws(() => store.read(documentPath), /has invalid anchors|must be >= 0/);
    }
  });

  it("rejects out-of-bounds seams and restorations", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;

    persistLegacy({
      ...valid,
      review: {
        ...review,
        suggestions: [{ ...review.suggestions[0], seam: valid.workingText.length + 1 }],
      },
    });
    assert.throws(() => store.read(documentPath), /has an invalid seam|must be >= 0/);

    persistLegacy({
      ...valid,
      review: { ...review, suggestions: [{ ...review.suggestions[0], seam: -1 }] },
    });
    assert.throws(() => store.read(documentPath), /has an invalid seam|must be >= 0/);

    persistLegacy({
      ...valid,
      review: {
        ...review,
        suggestions: [
          {
            ...review.suggestions[0],
            restorations: [{ at: valid.workingText.length + 1, text: "alpha" }],
          },
        ],
      },
    });
    assert.throws(() => store.read(documentPath), /has an invalid restoration|must be >= 0/);

    persistLegacy({
      ...valid,
      review: {
        ...review,
        suggestions: [{ ...review.suggestions[0], restorations: [{ at: -1, text: "alpha" }] }],
      },
    });
    assert.throws(() => store.read(documentPath), /has an invalid restoration|must be >= 0/);
  });

  it("rejects incoherent insertion, deletion, and substitution data", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    const incoherent = [
      { ...review.suggestions[0], kind: "insertion", removedText: "alpha" },
      { ...review.suggestions[0], kind: "deletion", anchors: [{ from: 0, to: 5 }] },
      { ...review.suggestions[0], kind: "substitution", restorations: [] },
    ];
    for (const suggestion of incoherent) {
      persistLegacy({ ...valid, review: { ...review, suggestions: [suggestion] } });
      assert.throws(() => store.read(documentPath), /has incoherent change data/);
    }
  });

  it("accepts a deletion represented by one zero-length anchor", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    const deletion: CollaborationSidecarData = {
      ...valid,
      review: {
        ...review,
        suggestions: [
          { ...review.suggestions[0], kind: "deletion", anchors: [{ from: 0, to: 0 }] },
        ],
      },
    };
    store.write(deletion);
    assert.deepEqual(store.read(documentPath), deletion);
  });

  it("accepts one deletion with multiple zero-length anchors", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    const deletion: CollaborationSidecarData = {
      ...valid,
      review: {
        ...review,
        suggestions: [
          {
            ...review.suggestions[0],
            kind: "deletion",
            restorations: [
              { at: 0, text: "al" },
              { at: 2, text: "pha" },
            ],
            anchors: [
              { from: 0, to: 0 },
              { from: 2, to: 2 },
            ],
          },
        ],
      },
    };
    store.write(deletion);
    assert.deepEqual(store.read(documentPath), deletion);
  });

  it("rejects overlapping proposed suggestion anchors", function () {
    const valid = sidecar(documentPath);
    const review = valid.review!;
    persistLegacy({
      ...valid,
      review: {
        ...review,
        suggestions: [
          review.suggestions[0],
          { ...review.suggestions[0], suggestionId: "suggestion-2" },
        ],
      },
    });
    assert.throws(
      () => store.read(documentPath),
      /suggestions suggestion-1 and suggestion-2 overlap/,
    );
  });

  it("rejects a sidecar whose payload path does not match its hashed filename", function () {
    persistLegacy({ ...sidecar(documentPath), documentPath: path.join(directory, "other.md") });
    assert.throws(() => store.read(documentPath), /does not match its document path/);
  });

  it("round-trips a text annotation exactly, including its message thread", function () {
    const withAnnotation: CollaborationSidecarData = {
      ...sidecar(documentPath),
      review: null,
      annotations: { generation: 1, items: [annotation("annotation-1")] },
    };
    store.write(withAnnotation);
    assert.deepEqual(store.read(documentPath), withAnnotation);
  });

  it("rejects a version-5 annotation without required agentStatus", function () {
    const incompleteAnnotation = structuredClone(annotation("annotation-1"));
    Reflect.deleteProperty(incompleteAnnotation, "agentStatus");
    const invalid = {
      ...sidecar(documentPath),
      review: null,
      annotations: { generation: 1, items: [incompleteAnnotation] },
    };
    const bytes = persistLegacy(invalid);

    assert.throws(() => store.read(documentPath));
    assert.throws(() => store.list());
    assert.equal(readFileSync(legacyFile(), "utf8"), bytes);
  });

  it("rejects a duplicate annotation id", function () {
    persistLegacy({
      ...sidecar(documentPath),
      review: null,
      annotations: {
        generation: 1,
        items: [annotation("annotation-1"), annotation("annotation-1")],
      },
    });
    assert.throws(() => store.read(documentPath), /annotation-1 is duplicated/);
  });

  it("admits distinct annotations that repeat one creation instruction", function () {
    const first = annotation("annotation-1");
    const secondBase = annotation("annotation-2");
    const second: TextAnnotation = {
      ...secondBase,
      messages: [
        {
          ...secondBase.messages[0],
          messageId: "message-3",
          text: "  CHECK   THIS CAPITALIZATION  ",
        },
      ],
      proposalActions: [],
    };
    const repeated: CollaborationSidecarData = {
      ...sidecar(documentPath),
      review: null,
      annotations: { generation: 2, items: [first, second] },
    };
    persistLegacy(repeated);
    assert.deepEqual(store.read(documentPath), repeated);
  });

  it("rejects an annotation with no messages", function () {
    const empty = { ...annotation("annotation-1"), messages: [] };
    persistLegacy({
      ...sidecar(documentPath),
      review: null,
      annotations: { generation: 1, items: [empty] },
    });
    assert.throws(() => store.read(documentPath), /not a valid collaboration sidecar/);
  });

  it("keeps state alive on annotations alone, and removes it once both clear", function () {
    const annotationOnly: CollaborationSidecarData = {
      ...sidecar(documentPath),
      diskFenceSha256: sha256Text("ALPHA\n"),
      review: null,
      annotations: { generation: 1, items: [annotation("annotation-1")] },
    };
    store.write(annotationOnly);
    assert.deepEqual(store.read(documentPath), annotationOnly);

    store.write({ ...annotationOnly, annotations: { generation: 1, items: [] } });
    assert.equal(store.read(documentPath), undefined);
    assert.deepEqual(store.documentPaths(), []);
  });

  it("keeps the unsaved text of a document without a review or an annotation", function () {
    const unsaved: CollaborationSidecarData = {
      ...sidecar(documentPath),
      review: null,
      diskFenceSha256: sha256Text("alpha\n"),
    };
    assert.equal(store.write(unsaved), true);
    store.appendEdits(documentPath, [ChangeSet.of({ from: 5, insert: " beta" }, 6)]);

    assert.equal(store.read(documentPath)?.workingText, "ALPHA beta\n");
    assert.deepEqual(store.pathsOfUnsavedText(), [documentPath]);
    assert.deepEqual(store.list(), [], "a backup is not a review or an annotation");

    assert.equal(store.write({ ...unsaved, workingText: "alpha\n" }), false, "saved text");
    assert.equal(store.read(documentPath), undefined);
  });

  it("removes the backup of a document, and leaves a review or an annotation", function () {
    const annotated: CollaborationSidecarData = {
      ...sidecar(documentPath),
      review: null,
      annotations: { generation: 1, items: [annotation("annotation-1")] },
    };
    store.write(annotated);
    store.removeBackup(documentPath);
    assert.deepEqual(store.read(documentPath), annotated);

    store.write({ ...annotated, annotations: { generation: 2, items: [] } });
    store.removeBackup(documentPath);
    assert.equal(store.read(documentPath), undefined);
  });

  describe("the files of earlier versions", function () {
    it("are imported one time without loss, and then removed", function () {
      const otherPath = path.join(directory, "other.md");
      const other: CollaborationSidecarData = {
        ...sidecar(otherPath),
        review: null,
        annotations: { generation: 4, items: [annotation("annotation-1")] },
        pendingSave: { beforeDiskSha256: FINGERPRINT, afterDiskSha256: FINGERPRINT },
      };
      persistLegacy(legacySidecarBytes(documentPath));
      persistLegacy(other, otherPath);

      assert.deepEqual(store.read(documentPath), sidecar(documentPath));
      assert.deepEqual(store.read(otherPath), other);
      assert.equal(existsSync(legacyDirectory), false, "no file is left");
      restart();
      assert.deepEqual(store.read(documentPath), sidecar(documentPath));
      assert.deepEqual(store.read(otherPath), other);
    });

    it("give the text of an invalidated review of an early version 5 file as its frozen text", function () {
      const review = { ...persistedReview(), invalidated: true };
      persistLegacy({ ...sidecar(documentPath), review });

      assert.deepEqual(store.read(documentPath), {
        ...sidecar(documentPath),
        review: { ...review, frozenText: "ALPHA\n" },
      });
    });

    it("stay when the database refuses the import, and the next operation imports them", function () {
      // The database exists, from a session without state.
      assert.deepEqual(store.list(), []);
      const bytes = persistLegacy(sidecar(documentPath));

      refuseWrites(databaseFile);
      assert.throws(() => store.read(documentPath), CollaborationStateUnreadableError);
      assert.equal(readFileSync(legacyFile(), "utf8"), bytes);
      allowWrites(databaseFile);

      assert.deepEqual(store.read(documentPath), sidecar(documentPath));
      assert.equal(existsSync(legacyDirectory), false);
    });

    it("never replace state that the database has", function () {
      store.write(sidecar(documentPath));
      const bytes = persistLegacy({ ...sidecar(documentPath), workingText: "ALPHA older\n" });

      const inventory = store.inventory();

      assert.deepEqual(inventory.records, [sidecar(documentPath)]);
      assert.deepEqual(
        inventory.unreadable.map((entry) => entry.file),
        [legacyFile()],
      );
      assert.equal(readFileSync(legacyFile(), "utf8"), bytes);
    });
  });

  describe("with a file that it cannot read", function () {
    let otherPath: string;
    let unreadableBytes: string;
    let readable: CollaborationSidecarData;

    beforeEach(function () {
      otherPath = path.join(directory, "other.md");
      readable = sidecar(otherPath);
      store.write(readable);
      // A later version of the application wrote the file of document.md.
      unreadableBytes = persistLegacy({ ...sidecar(documentPath), version: 6 });
    });

    /** The bytes of the files that were moved aside. */
    function setAsideFiles(): string[] {
      return readdirSync(legacyDirectory)
        .filter((name) => !name.endsWith(".json"))
        .map((name) => readFileSync(path.join(legacyDirectory, name), "utf8"));
    }

    it("gives the readable state and names the file in its inventory", function () {
      const inventory = store.inventory();

      assert.deepEqual(inventory.records, [readable]);
      assert.deepEqual(
        inventory.unreadable.map((entry) => entry.file),
        [legacyFile()],
      );
      assert.throws(() => store.list(), CollaborationStateUnreadableError);
      assert.throws(() => store.findReview("review-9"), CollaborationStateUnreadableError);
      assert.deepEqual(store.findReview("review-1"), readable);
    });

    it("takes no new state for the document of the file", function () {
      assert.throws(() => store.write(sidecar(documentPath)), CollaborationStateUnreadableError);
      assert.throws(
        () => store.write({ ...sidecar(documentPath), review: null }),
        CollaborationStateUnreadableError,
      );
      assert.equal(readFileSync(legacyFile(), "utf8"), unreadableBytes);
    });

    it("moves the file aside with its bytes, and then stores the state of the document", function () {
      const annotated: CollaborationSidecarData = {
        ...sidecar(documentPath),
        review: null,
        annotations: { generation: 1, items: [annotation("annotation-1")] },
      };
      assert.equal(store.read(otherPath)?.documentPath, otherPath);
      const aside = store.setAsideFile(legacyFile());

      assert.equal(path.dirname(aside), legacyDirectory);
      assert.equal(readFileSync(aside, "utf8"), unreadableBytes);
      assert.equal(store.read(documentPath), undefined);
      store.write(annotated);
      restart();
      assert.deepEqual(store.read(documentPath), annotated);
      assert.deepEqual(store.inventory().unreadable, []);
      assert.deepEqual(setAsideFiles(), [unreadableBytes]);
    });

    it("moves aside no other file", function () {
      const outside = path.join(directory, "outside.json");
      writeFileSync(outside, "{}", "utf8");
      store.inventory();

      assert.throws(() => store.setAsideFile(outside));
      assert.equal(readFileSync(outside, "utf8"), "{}");
    });

    it("keeps the bytes of the file when a moved document takes its path", function () {
      store.rename(otherPath, documentPath);

      assert.deepEqual(store.read(documentPath), { ...readable, documentPath });
      assert.equal(store.read(otherPath), undefined);
      assert.deepEqual(setAsideFiles(), [unreadableBytes]);
    });
  });

  it("names a database that it cannot read, and starts a new one once that is set aside", function () {
    writeFileSync(
      databaseFile,
      "not a database, and longer than the header of one".repeat(4),
      "utf8",
    );

    assert.deepEqual(
      store.inventory().unreadable.map((entry) => entry.file),
      [databaseFile],
    );
    const aside = store.setAsideFile(databaseFile);

    assert.match(readFileSync(aside, "utf8"), /^not a database/);
    store.write(sidecar(documentPath));
    assert.deepEqual(store.read(documentPath), sidecar(documentPath));
  });
});
