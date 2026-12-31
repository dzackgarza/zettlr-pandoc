/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider removed file specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Another program removes the file of a loaded document.
 *                  The REAL DocumentManager keeps a document whose text is
 *                  not on disk and tells each window what a save does: it
 *                  writes the file again, or, for a document with a review,
 *                  it is refused. An annotation of such a document is kept,
 *                  and a proposal is refused with the cause. A document
 *                  whose text is on disk closes; when its review state
 *                  cannot be written, the window gets the refused close
 *                  with "Close anyway" (#210).
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { strict as assert } from "assert";
import { createPatch } from "diff";
import { BrowserWindow } from "electron";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import type { DocumentsUpdateContext } from "source/app/service-providers/documents";
import {
  DP_EVENTS,
  FILE_REMOVED_KEPT_CHANNEL,
  type FileRemovedKeptBroadcast,
  REMOTE_CHANGE_KEPT_CHANNEL,
  SAVE_REFUSED_CHANNEL,
  type SaveRefusedBroadcast,
} from "source/types/common/documents";
import { allowWrites, refuseWrites } from "./database-lock";
import {
  bootDocumentManager,
  emitWatchdogEvent,
  publishAddedPaths,
  publishRemovedPaths,
} from "./documents-provider-seam";
import { messageBoxes, sentMessagesFor, userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";
import { removeStoredState, STATE_DATABASE } from "./stored-collaboration-state";

const SOURCE = "A lattice is a free abelian group with a bilinear form.\n";
const TARGET = SOURCE.replace("bilinear", "symmetric bilinear");
const PREFIX = "Definition. ";
// The second button of the close prompt: discard the unsaved text.
const DISCARD = 1;

describe("Documents-provider removed file", function () {
  let root: string;
  let filePath: string;
  let provider: DocumentManager;
  let window: BrowserWindow;
  let windowId: string;
  let leafId: string;
  let closedFiles: DocumentsUpdateContext[];

  /** Waits until the watchdog event has run through the provider. */
  async function settle(): Promise<void> {
    for (let tick = 0; tick < 20; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** What the windows show about the files of the open documents. */
  async function diskStates(): Promise<unknown> {
    return await invokeMain("documents-provider", { command: "get-disk-states" });
  }

  function removedBroadcasts(): FileRemovedKeptBroadcast[] {
    return sentMessagesFor(window)
      .filter(([channel]) => channel === FILE_REMOVED_KEPT_CHANNEL)
      .map(([, payload]) => payload as FileRemovedKeptBroadcast);
  }

  /** Another program removes the file, and the watcher reports it. */
  async function removeOnDisk(): Promise<void> {
    unlinkSync(filePath);
    emitWatchdogEvent("unlink", filePath);
    await settle();
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-removed-file-"));
    filePath = path.join(root, "Lattices.md");
    writeFileSync(filePath, SOURCE, "utf-8");
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    removeStoredState();
    messageBoxes.shown.length = 0;
    messageBoxes.answer = undefined;
    provider = await bootDocumentManager([root]);
    windowId = provider.windowKeys()[0];
    leafId = provider.leafIds(windowId)[0];
    closedFiles = [];
    provider.on(DP_EVENTS.CLOSE_FILE, (...args: unknown[]) => {
      closedFiles.push(args[0] as DocumentsUpdateContext);
    });
    await provider.getDocument(filePath);
    assert.equal(await provider.openFile(windowId, leafId, filePath), true);
    window = new BrowserWindow();
  });

  afterEach(async function () {
    allowWrites(STATE_DATABASE);
    window.close();
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("keeps a document with unsaved text, and a save writes the file again", async function () {
    await provider.applyWorkspaceTextEdits([
      { documentPath: filePath, range: { from: 0, to: 0 }, insert: PREFIX },
    ]);

    await removeOnDisk();

    assert.deepEqual(closedFiles, [], "no tab of the document closes");
    assert.equal(provider.readMarkdownBufferContent(filePath), `${PREFIX}${SOURCE}`);
    assert.equal(provider.isModified(filePath), true);
    assert.deepEqual(removedBroadcasts(), [{ filePath, saveWritesFile: true }]);

    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    assert.equal(readFileSync(filePath, "utf-8"), `${PREFIX}${SOURCE}`);
    assert.equal(provider.isModified(filePath), false);

    // The watcher reports the file of the save as a new file. The next
    // change of another program is not that event: the provider handles it.
    emitWatchdogEvent("add", filePath);
    await settle();
    writeFileSync(filePath, TARGET, "utf-8");
    const later = new Date(Date.now() + 10_000);
    utimesSync(filePath, later, later);
    emitWatchdogEvent("change", filePath);
    await settle();
    assert.deepEqual(
      sentMessagesFor(window)
        .filter(([channel]) => channel === REMOTE_CHANGE_KEPT_CHANNEL)
        .map(([, payload]) => payload),
      [{ filePath, unsavedChanges: false, frozenReview: false }],
      "the window hears of the change of the new file",
    );
  });

  it("shows a removed file after a rename of its folder, until the folder is back", async function () {
    // The watcher of the file hears nothing of a rename of the folder; the
    // workspace index lists the folder and reports it.
    const elsewhere = `${root}-renamed`;
    renameSync(root, elsewhere);
    publishRemovedPaths([root]);
    await settle();
    assert.deepEqual(await diskStates(), { [filePath]: "removed" });
    assert.deepEqual(closedFiles, [], "no tab of the document closes");

    renameSync(elsewhere, root);
    publishAddedPaths([root, filePath]);
    await settle();
    assert.deepEqual(await diskStates(), {});
    assert.equal(provider.readMarkdownBufferContent(filePath), SOURCE);
  });

  it("keeps a document with a review, whose save is refused", async function () {
    const documentId = provider.ensureDocumentId(filePath);
    const submitted = await provider.submitProposal(
      documentId,
      sha256Text(SOURCE),
      [
        {
          description: "Name the symmetry",
          patch: createPatch("document", SOURCE, TARGET, "", "", { context: 0 }),
        },
      ],
      "removed-file-proposal",
      0,
    );
    assert.equal(submitted.ok, true, "the proposal opens a review");
    assert.equal(provider.isModified(filePath), true, "the working text holds the proposal");

    await removeOnDisk();

    assert.deepEqual(closedFiles, [], "no tab of the document closes");
    assert.equal(provider.readMarkdownBufferContent(filePath), TARGET);
    assert.equal(provider.reviewStatus(documentId)?.unresolvedChunks, 1);
    assert.deepEqual(removedBroadcasts(), [{ filePath, saveWritesFile: false }]);

    const saved = await provider.saveFile(filePath);
    if (saved.ok) {
      assert.fail("a save cannot compare a file that is not there with the review");
    }
    assert.equal(saved.refusal.reason, "disk-unreadable");
  });

  it("takes an annotation on a kept document, which a save writes with the file", async function () {
    await provider.applyWorkspaceTextEdits([
      { documentPath: filePath, range: { from: 0, to: 0 }, insert: PREFIX },
    ]);
    await removeOnDisk();
    const documentId = provider.ensureDocumentId(filePath);

    const created = await provider.createAnnotation(
      documentId,
      "owner",
      PREFIX.length,
      PREFIX.length + 9,
      "Say which group.",
      0,
    );
    if ("ok" in created) {
      assert.fail(`the annotation is refused: ${created.message}`);
    }
    assert.equal(created.messages[0].text, "Say which group.");

    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    assert.equal(readFileSync(filePath, "utf-8"), `${PREFIX}${SOURCE}`);
    assert.deepEqual(
      provider.annotationQueries
        .getAnnotations(documentId)
        .items.map((item) => item.messages[0].text),
      ["Say which group."],
      "the annotation stays with the saved file",
    );
  });

  it("refuses a proposal for a kept document with the cause", async function () {
    await provider.applyWorkspaceTextEdits([
      { documentPath: filePath, range: { from: 0, to: 0 }, insert: PREFIX },
    ]);
    await removeOnDisk();
    const documentId = provider.ensureDocumentId(filePath);
    const working = `${PREFIX}${SOURCE}`;

    const submitted = await provider.submitProposal(
      documentId,
      sha256Text(working),
      [
        {
          description: "Name the symmetry",
          patch: createPatch("document", working, `${PREFIX}${TARGET}`, "", "", { context: 0 }),
        },
      ],
      "removed-file-proposal",
      0,
    );
    if (submitted.ok) {
      assert.fail("a review needs the file that its proposals are compared with");
    }
    assert.equal(submitted.code, "DOCUMENT_UNREADABLE");
    assert.equal(provider.readMarkdownBufferContent(filePath), working, "the text stays");
  });

  it("closes a kept document when the author discards its unsaved text", async function () {
    await provider.applyWorkspaceTextEdits([
      { documentPath: filePath, range: { from: 0, to: 0 }, insert: PREFIX },
    ]);
    await removeOnDisk();

    messageBoxes.answer = DISCARD;
    assert.equal(
      await provider.closeFile(windowId, leafId, filePath),
      true,
      "the text that the author discards needs no file",
    );

    assert.deepEqual(
      closedFiles.map((context) => context.filePath),
      [filePath],
    );
    assert.deepEqual(
      sentMessagesFor(window).filter(([channel]) => channel === SAVE_REFUSED_CHANNEL),
      [],
      "no close is refused",
    );
    assert.equal(provider.readMarkdownBufferContent(filePath), undefined);
    assert.equal(existsSync(filePath), false, "the discard writes no file");
  });

  it("keeps the tab of a saved document, and a save writes the file again (#282)", async function () {
    await removeOnDisk();

    assert.equal(provider.getActiveFile(leafId), filePath, "the pane keeps the tab");
    assert.equal(provider.readMarkdownBufferContent(filePath), SOURCE, "the text stays");
    assert.deepEqual(removedBroadcasts(), [{ filePath, saveWritesFile: true }]);
    assert.deepEqual(await diskStates(), { [filePath]: "removed" }, "the tab shows it");

    const saved = await provider.saveFile(filePath);

    assert.equal(saved.ok, true);
    assert.equal(readFileSync(filePath, "utf-8"), SOURCE);
    assert.deepEqual(await diskStates(), {}, "the file is there again");
  });

  it("shows the file again when another program writes it back (#282)", async function () {
    await removeOnDisk();
    writeFileSync(filePath, SOURCE, "utf-8");
    emitWatchdogEvent("add", filePath);
    await settle();

    assert.deepEqual(await diskStates(), {});
    assert.equal(provider.isModified(filePath), false);
  });

  it("closes a removed document at the word of the author, without a question", async function () {
    await removeOnDisk();

    assert.equal(await provider.closeFile(windowId, leafId, filePath), true);

    assert.deepEqual(messageBoxes.shown, []);
    assert.deepEqual(await diskStates(), {}, "no tab is left to show it");
    assert.equal(existsSync(filePath), false, "the close writes no file");
  });

  it("keeps the renamed document when the unlink of the file that the rename replaced is late (#210)", async function () {
    // The document whose file the rename replaces has an annotation, so its
    // close writes the sidecar before the tabs close.
    const replacedId = provider.ensureDocumentId(filePath);
    const created = await provider.createAnnotation(replacedId, "owner", 2, 9, "Which lattice?", 0);
    if ("ok" in created) {
      assert.fail(`the annotation is refused: ${created.message}`);
    }
    const renamedPath = path.join(root, "Groups.md");
    const RENAMED = "A group is a set with an associative operation.\n";
    writeFileSync(renamedPath, RENAMED, "utf-8");
    await provider.getDocument(renamedPath);
    assert.equal(await provider.openFile(windowId, leafId, renamedPath), true);

    // A rename over an existing file (file-rename.ts) moves that file to the
    // trash and then renames. When more than 100 ms pass between the two,
    // chokidar reports `unlink` for the replaced path before the rename;
    // the provider is still closing that document when the rename and
    // `hasMovedFile` run.
    unlinkSync(filePath);
    emitWatchdogEvent("unlink", filePath);
    renameSync(renamedPath, filePath);
    await provider.hasMovedFile(renamedPath, filePath);
    await settle();

    assert.equal(
      provider.readMarkdownBufferContent(filePath),
      RENAMED,
      "the renamed document is loaded at its new path",
    );
    assert.equal(provider.getActiveFile(leafId), filePath, "its tab stays open");
  });

  it("moves the document when the watcher reports the old path before the move ends (#261)", async function () {
    const renamedPath = path.join(root, "Discriminant groups.md");
    await provider.duringMove(filePath, async () => {
      renameSync(filePath, renamedPath);
      emitWatchdogEvent("unlink", filePath);
      await settle();
      await provider.hasMovedFile(filePath, renamedPath);
    });
    await settle();

    assert.equal(provider.readMarkdownBufferContent(renamedPath), SOURCE, "it stays loaded");
    assert.equal(provider.getActiveFile(leafId), renamedPath, "its tab has the new path");
  });

  it("keeps a document whose file went away while its move failed (#261)", async function () {
    await assert.rejects(
      provider.duringMove(filePath, async () => {
        unlinkSync(filePath);
        emitWatchdogEvent("unlink", filePath);
        await settle();
        throw new Error("no such file");
      }),
      /no such file/,
    );
    await settle();

    assert.equal(provider.readMarkdownBufferContent(filePath), SOURCE);
    assert.deepEqual(await diskStates(), { [filePath]: "removed" });
  });

  it("refuses the close of a removed file whose review state cannot be written, with the action (#210)", async function () {
    const documentId = provider.ensureDocumentId(filePath);
    const created = await provider.createAnnotation(documentId, "owner", 2, 9, "Which lattice?", 0);
    if ("ok" in created) {
      assert.fail(`the annotation is refused: ${created.message}`);
    }
    await removeOnDisk();
    refuseWrites(STATE_DATABASE);

    assert.equal(await provider.closeFile(windowId, leafId, filePath), false);

    assert.deepEqual(
      sentMessagesFor(window)
        .filter(([channel]) => channel === SAVE_REFUSED_CHANNEL)
        .map(([, payload]) => (payload as SaveRefusedBroadcast).refused),
      [{ documentId, action: "close" }],
      "the window gets the refused close with its action",
    );
    assert.equal(closedFiles.length, 0, "no tab of the document closes");
    assert.equal(provider.readMarkdownBufferContent(filePath), SOURCE, "the document stays loaded");

    assert.equal(
      await invokeMain("documents-provider", {
        command: "close-without-review",
        payload: { documentId },
      }),
      true,
    );
    assert.deepEqual(
      closedFiles.map((context) => context.filePath),
      [filePath],
      "Close anyway closes the tab of the removed file",
    );
    assert.equal(provider.readMarkdownBufferContent(filePath), undefined);
  });
});
