/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Undo of a load from disk and of review decisions
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     "Load from disk" (#345) and a decision on a proposed change
 *                  (#346) are steps of the undo history of the editor. An
 *                  editor, with the history and the connection of the
 *                  application, works on a document of the real
 *                  DocumentManager, so an undo reaches the file state and the
 *                  review through the updates alone.
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { getSyncedVersion, receiveUpdates } from "@codemirror/collab";
import { redo, undo } from "@codemirror/commands";
import { EditorState, Transaction } from "@codemirror/state";
import type { ReviewDiffSession } from "@dzack/pandoc-editor/types/review-diff";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { strict as assert } from "assert";
import { createPatch } from "diff";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import {
  documentAuthority,
  unconfirmedEdits,
} from "source/common/modules/markdown-editor/plugins/remote-doc";
import { undoHistory } from "source/common/modules/markdown-editor/util/undo-history";
import { deserializeUpdate } from "source/common/util/serialize-change-set";
import type { DocumentCollaborationSession } from "source/types/common/document-collaboration";
import { DP_EVENTS, type EditorEdits } from "source/types/common/documents";
import { bootDocumentManager, emitWatchdogEvent } from "./documents-provider-seam";
import { userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";
import { removeStoredState } from "./stored-collaboration-state";

const PARAGRAPHS = Array.from({ length: 9 }, (_, i) => `Paragraph ${i} of the note.`);
const SOURCE = `${PARAGRAPHS.join("\n\n")}\n`;
const EXTERNAL = SOURCE.replace("Paragraph 2", "Changed paragraph 2").replace(
  "Paragraph 5",
  "New.\n\nParagraph 5",
);
/** The proposed changes: a replaced, an inserted and a deleted word. */
const PROPOSED: ReadonlyArray<[string, string]> = [
  ["Paragraph 1", "Section 1"],
  ["4 of the note", "4 of the long note"],
  ["7 of the note", "7 of note"],
];
/** The text with the proposed changes. */
const REVISED = PROPOSED.reduce((text, [from, to]) => text.replace(from, to), SOURCE);

describe("The undo history takes back a load from disk and a review decision", function () {
  let root: string;
  let filePath: string;
  let provider: DocumentManager;
  let state: EditorState;
  let time: number;
  let writes: number;

  const text = (): string => state.doc.toString();
  const authorityText = (): string | undefined => provider.readBufferContent(filePath);
  const edits = (): EditorEdits => unconfirmedEdits(state, filePath);

  /** The author types at the end of a text that is in the document. */
  function type(after: string, insert: string): void {
    const from = text().indexOf(after) + after.length;
    time += 1000; // Each act is a step of its own
    state = state.update({
      changes: { from, insert },
      userEvent: "input.type",
      annotations: Transaction.time.of(time),
    }).state;
  }

  /** The editor sends what it has and takes what the document has. */
  async function sync(): Promise<void> {
    const version = (): number => getSyncedVersion(state);
    await invokeMain("documents-authority", { command: "push-updates", payload: edits() });
    const doc = await provider.getDocument(filePath);
    if (doc.startVersion === version()) {
      return;
    }
    const updates = await invokeMain("documents-authority", {
      command: "pull-updates",
      payload: { filePath, version: version() },
    });
    assert.ok(updates !== false, "the document has each update that the editor lacks");
    for (const update of updates.map(deserializeUpdate)) {
      state = receiveUpdates(state, [update]).state;
    }
    assert.equal(text(), authorityText(), "the editor has the text of the document");
  }

  async function step(command: typeof undo): Promise<void> {
    assert.equal(command({ state, dispatch: (tr) => (state = tr.state) }), true);
    await sync();
  }

  /** Another program writes the file. */
  async function writeOutside(content: string): Promise<void> {
    writeFileSync(filePath, content, "utf-8");
    writes += 1;
    const later = new Date(Date.now() + writes * 10_000);
    utimesSync(filePath, later, later);
    emitWatchdogEvent("change", filePath);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  async function loadFromDisk(): Promise<void> {
    await invokeMain("documents-provider", {
      command: "load-from-disk",
      payload: { path: filePath, edits: [edits()] },
    });
    await sync();
  }

  async function diskStates(): Promise<unknown> {
    return await invokeMain("documents-provider", { command: "get-disk-states" });
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-undo-load-"));
    filePath = path.join(root, "note.md");
    writeFileSync(filePath, SOURCE, "utf-8");
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    removeStoredState();
    provider = await bootDocumentManager([root], { alwaysReloadFiles: true });
    const { content, startVersion } = await provider.getDocument(filePath);
    state = EditorState.create({
      doc: content,
      extensions: [undoHistory(), documentAuthority(startVersion)],
    });
    time = 0;
    writes = 0;
  });

  afterEach(async function () {
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  describe("Load from disk (#345)", function () {
    /** The author has unsaved text, another program writes the file, and the author loads it. */
    async function loadOverUnsavedText(): Promise<string> {
      type("8 of the note.", " FIRST");
      type("FIRST", " SECOND");
      await sync();
      await writeOutside(EXTERNAL);
      assert.deepEqual(await diskStates(), { [filePath]: "changed" });
      type("SECOND", " THIRD"); // The editor did not send it yet
      const own = text();
      await loadFromDisk();
      assert.equal(text(), EXTERNAL);
      assert.equal(provider.isModified(filePath), false);
      assert.deepEqual(await diskStates(), {});
      return own;
    }

    it("is one step: an undo brings the unsaved text back and a redo the file", async function () {
      const own = await loadOverUnsavedText();
      type("8 of the note.", " LOD");
      await sync();

      await step(undo);
      assert.equal(text(), EXTERNAL);
      await step(undo);
      assert.equal(text(), own);
      await step(undo);
      assert.equal(text(), own.replace(" THIRD", ""));
      await step(redo);
      await step(redo);
      assert.equal(text(), EXTERNAL);
      assert.equal(provider.isModified(filePath), false);
      assert.deepEqual(await diskStates(), {});
      await step(redo);
      assert.ok(text().endsWith(" LOD\n"));
      assert.equal((await provider.saveFile(filePath)).ok, true);
    });

    it("leaves the other text in the file for the author to decide on after the undo", async function () {
      const own = await loadOverUnsavedText();
      await step(undo);

      assert.equal(text(), own);
      assert.equal(provider.isModified(filePath), true);
      assert.deepEqual(await diskStates(), { [filePath]: "changed" });
      const saved = await provider.saveFile(filePath);
      assert.equal(!saved.ok && saved.refusal.reason, "disk-changed");
      assert.equal(readFileSync(filePath, "utf-8"), EXTERNAL);

      await loadFromDisk();
      assert.equal(text(), EXTERNAL);
      await step(undo);
      assert.equal(text(), own, "a second load is a step as the first");
    });

    it("keeps the state of a file that changed once more after the undo", async function () {
      await loadOverUnsavedText();
      await step(undo);
      await writeOutside(`${EXTERNAL}\nOnce more.\n`);
      await step(redo);

      assert.equal(text(), EXTERNAL);
      assert.deepEqual(await diskStates(), { [filePath]: "changed" });
      assert.equal(provider.isModified(filePath), true);
    });

    it("is an ordinary unsaved text when the author saved after the load", async function () {
      const own = await loadOverUnsavedText();
      type("8 of the note.", " LOD");
      await sync();
      assert.equal((await provider.saveFile(filePath)).ok, true);
      await step(undo);
      await step(undo);

      assert.equal(text(), own);
      assert.deepEqual(await diskStates(), {});
      assert.equal((await provider.saveFile(filePath)).ok, true);
      assert.equal(readFileSync(filePath, "utf-8"), own);
    });

    it("is a step too when the document takes a change by itself", async function () {
      await writeOutside(EXTERNAL);
      await sync();
      assert.equal(text(), EXTERNAL);
      await step(undo);

      assert.equal(text(), SOURCE);
      assert.equal(provider.isModified(filePath), true);
      assert.deepEqual(await diskStates(), { [filePath]: "changed" });
    });
  });

  describe("A decision on a proposed change (#346)", function () {
    let documentId: string;

    /** The review that the windows show, as the document last told them. */
    let shown: ReviewDiffSession | undefined;
    const pending = (): string[] =>
      (shown?.suggestions ?? []).map(({ suggestionId }) => suggestionId);

    function precondition(): { expectedReviewGeneration: number; expectedWorkingSha256: string } {
      return {
        expectedReviewGeneration: provider.reviewStatus(documentId)!.generation,
        expectedWorkingSha256: sha256Text(text()),
      };
    }

    async function decide(suggestionId: string, decision: "accept" | "reject"): Promise<void> {
      const { reviewId } = provider.reviewStatus(documentId)!;
      const answer = await provider.decideReviewChunk(
        reviewId,
        suggestionId,
        decision,
        precondition(),
      );
      assert.ok(answer.ok, "the decision is taken");
      await sync();
    }

    beforeEach(async function () {
      documentId = provider.getDocumentId(filePath)!;
      shown = undefined;
      provider.on(DP_EVENTS.DOCUMENT_COLLABORATION, (...[change]: unknown[]) => {
        shown = (change as { collaborationSession: DocumentCollaborationSession })
          .collaborationSession.review;
      });
      const submitted = await provider.submitProposal(
        documentId,
        sha256Text(SOURCE),
        PROPOSED.map(([from, to]) => ({
          description: to,
          patch: createPatch("document", SOURCE, SOURCE.replace(from, to), "", "", { context: 0 }),
        })),
        "undo-review",
        0,
      );
      assert.ok(submitted.ok, "the proposal opens a review");
      await sync();
      assert.equal(text(), REVISED);
      assert.equal(pending().length, 3);
    });

    for (const decision of ["accept", "reject"] as const) {
      it(`gives the text and the pending change back after an undo of "${decision}"`, async function () {
        const all = pending();
        type("3 of the note.", " OWN");
        await sync();
        const before = text();
        await decide(all[1], decision);
        const decided = text();
        assert.equal(decided === before, decision === "accept");
        type("6 of the note.", " LATER");
        await sync();

        await step(undo);
        assert.equal(text(), decided);
        assert.equal(pending().length, 2);
        await step(undo);
        assert.equal(text(), before);
        assert.deepEqual(pending(), all);
        await step(undo);
        assert.equal(text(), REVISED);
        assert.deepEqual(pending(), all);

        await step(redo);
        await step(redo);
        assert.equal(text(), decided);
        assert.deepEqual(pending(), [all[0], all[2]]);
      });
    }

    for (const all of ["acceptAllReviewChunks", "clearReview"] as const) {
      it(`gives each change of one click back after one undo of ${all}`, async function () {
        const before = pending();
        type("3 of the note.", " OWN");
        await sync();
        const own = text();
        const { reviewId } = provider.reviewStatus(documentId)!;
        assert.ok((await provider[all](reviewId, precondition())).ok);
        await sync();
        assert.deepEqual(pending(), []);

        await step(undo);
        assert.equal(text(), own);
        assert.deepEqual(pending(), before);
        await step(redo);
        assert.deepEqual(pending(), []);
        await step(undo);
        await decide(before[0], "reject");
        assert.ok(text().includes("Paragraph 1"));
        assert.deepEqual(pending(), before.slice(1));
      });
    }

    it("opens the review again after a save that ended it", async function () {
      const before = pending();
      const { reviewId } = provider.reviewStatus(documentId)!;
      assert.ok((await provider.acceptAllReviewChunks(reviewId, precondition())).ok);
      await sync();
      assert.equal((await provider.saveFile(filePath)).ok, true);
      assert.equal(provider.reviewStatus(documentId), undefined);

      await step(undo);
      assert.deepEqual(pending(), before);
      await decide(before[0], "reject");
      assert.ok(text().includes("Paragraph 1"));
    });

    it("undoes a load that took the review's text", async function () {
      await decide(pending()[0], "accept");
      type("3 of the note.", " OWN");
      await sync();
      const own = text();
      const left = pending();
      await writeOutside(EXTERNAL);
      await loadFromDisk();
      assert.equal(text(), EXTERNAL);

      await step(undo);
      assert.equal(text(), own);
      assert.deepEqual(pending(), left);
    });
  });
});
