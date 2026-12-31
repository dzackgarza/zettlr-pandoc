/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Collaboration state of no document specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The annotations and the review of a closed document are in
 *                  the application data, keyed by the path of the document. A
 *                  delete of the document or of its folder in the application
 *                  sets that state aside: a new file at the path does not get
 *                  the state of the deleted one. The state can outlive its
 *                  document: another program removes the document, or a move
 *                  cannot write the new path. This spec drives the real
 *                  documents provider: the workspace listing names each
 *                  document path whose state has no file, the author can set
 *                  that state aside, and state whose document is only left
 *                  out of the listing, or is outside every open workspace, is
 *                  not named (#210).
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { DatabaseSync } from "node:sqlite";
import { strict as assert } from "assert";
import { BrowserWindow } from "electron";
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import type { WorkspaceCollaborationListing } from "source/types/common/document-collaboration";
import { allowWrites, refuseWrites } from "./database-lock";
import {
  bootDocumentManager,
  dirDeleteCommand,
  fileDeleteCommand,
} from "./documents-provider-seam";
import { messageBoxes, userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";
import { removeStoredState, STATE_DATABASE } from "./stored-collaboration-state";
import { workspaceServiceDouble } from "./workspace-service-double";

const SOURCE = "An even unimodular lattice has a rank that 8 divides.\n";
const INSTRUCTION = "State the signature.";
// The first button of the delete prompt: delete the file.
const DELETE = 0;

describe("Collaboration state whose document has no file", function () {
  let root: string;
  let outside: string;
  let filePath: string;
  let provider: DocumentManager;
  let windowId: string;
  let window: BrowserWindow;

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-sidecar-of-no-document-"));
    outside = await mkdtemp(path.join(tmpdir(), "zettlr-sidecar-outside-"));
    filePath = path.join(root, "note.md");
    writeFileSync(filePath, SOURCE, "utf-8");
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    removeStoredState();
    messageBoxes.shown.length = 0;
    messageBoxes.answer = undefined;

    // The one open workspace is `root`.
    provider = await bootDocumentManager([root]);
    windowId = provider.windowKeys()[0];
    window = new BrowserWindow();
  });

  afterEach(async function () {
    allowWrites(STATE_DATABASE);
    window.close();
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  function pane(): string {
    const leaves = provider.leafIds(windowId);
    assert.equal(leaves.length, 1, "the window has one pane");
    return leaves[0];
  }

  /** Gives the document one annotation and closes it: its state is only in the database. */
  async function annotateAndClose(documentPath: string): Promise<void> {
    await provider.getDocument(documentPath);
    assert.equal(await provider.openFile(windowId, pane(), documentPath), true);
    const id = provider.getDocumentId(documentPath);
    assert.ok(id !== undefined, "a loaded document has an id");
    const from = SOURCE.indexOf("rank");
    const created = await provider.createAnnotation(
      id,
      "owner",
      from,
      from + "rank".length,
      INSTRUCTION,
      provider.annotationQueries.getAnnotations(id).generation,
    );
    if ("ok" in created) {
      assert.fail(`The annotation was refused: ${created.code}`);
    }
    assert.equal(await provider.closeFileEverywhere(documentPath), true);
  }

  /** The listing that the Annotations view reads for the files of the workspace. */
  async function workspaceListing(): Promise<WorkspaceCollaborationListing> {
    return await invokeMain("documents-provider", {
      command: "get-workspace-collaboration-sessions",
      payload: {},
    });
  }

  /** Each document path that the listing names as state of no document. */
  async function stateOfNoDocument(): Promise<string[]> {
    return (await workspaceListing()).ownerless;
  }

  /** The annotations that the document at `documentPath` has when the author opens it. */
  async function annotationsWhenOpened(documentPath: string): Promise<string[]> {
    await provider.getDocument(documentPath);
    assert.equal(await provider.openFile(windowId, pane(), documentPath), true);
    const id = provider.getDocumentId(documentPath);
    assert.ok(id !== undefined, "a loaded document has an id");
    return provider.annotationQueries.getAnnotations(id).items.map((item) => item.messages[0].text);
  }

  /** The former path and the instruction of each annotation that was set aside. */
  function annotationsSetAside(): Array<[string, string]> {
    const database = new DatabaseSync(STATE_DATABASE, { readOnly: true });
    const rows = database
      .prepare(
        `SELECT former_path, record FROM annotation JOIN document USING (document_key)
         WHERE path IS NULL`,
      )
      .all() as unknown as Array<{ former_path: string; record: string }>;
    database.close();
    return rows.map((row) => [row.former_path, JSON.parse(row.record).messages[0].text]);
  }

  it("gives the state of a deleted document to no new file at its path", async function () {
    await annotateAndClose(filePath);

    messageBoxes.answer = DELETE;
    assert.equal(await fileDeleteCommand(provider).run("file-delete", { path: filePath }), true);
    // The author writes a new note under the name of the deleted one.
    writeFileSync(filePath, SOURCE, "utf-8");

    assert.deepEqual(await annotationsWhenOpened(filePath), [], "the new note has no annotation");
    assert.deepEqual(annotationsSetAside(), [[filePath, INSTRUCTION]], "the state is kept");
    assert.deepEqual(await stateOfNoDocument(), [], "no state waits for a document");
  });

  it("gives the state of the documents of a deleted folder to no new file", async function () {
    const folder = path.join(root, "lattices");
    const notePath = path.join(folder, "note.md");
    mkdirSync(folder);
    writeFileSync(notePath, SOURCE, "utf-8");
    await annotateAndClose(notePath);

    messageBoxes.answer = DELETE;
    assert.equal(await dirDeleteCommand(provider).run("dir-delete", { path: folder }), true);
    mkdirSync(folder);
    writeFileSync(notePath, SOURCE, "utf-8");

    assert.deepEqual(await annotationsWhenOpened(notePath), [], "the new note has no annotation");
    assert.deepEqual(annotationsSetAside(), [[notePath, INSTRUCTION]], "the state is kept");
  });

  it("names a document removed outside the application, and sets its state aside when the author asks", async function () {
    await annotateAndClose(filePath);

    // A shell or another program removes the file.
    unlinkSync(filePath);

    // The workspace has no file now.
    assert.deepEqual(await stateOfNoDocument(), [filePath]);

    await invokeMain("documents-provider", {
      command: "set-aside-collaboration-state",
      payload: { documentPath: filePath },
    });

    assert.deepEqual(await stateOfNoDocument(), [], "the listing names no document");
    assert.deepEqual(annotationsSetAside(), [[filePath, INSTRUCTION]], "the state is kept");
    // A new document at the path does not get the state of the removed one.
    writeFileSync(filePath, SOURCE, "utf-8");
    assert.deepEqual(await annotationsWhenOpened(filePath), []);
  });

  it("names the old path of a document whose move could not carry the state", async function () {
    await annotateAndClose(filePath);
    const movedPath = path.join(root, "lattices.md");

    refuseWrites(STATE_DATABASE);
    renameSync(filePath, movedPath);
    await assert.rejects(provider.hasMovedFile(filePath, movedPath));
    allowWrites(STATE_DATABASE);

    const listing = await workspaceListing();
    assert.deepEqual(
      listing.ownerless,
      [filePath],
      "the state is still of the old path, where no file is",
    );
    assert.deepEqual(listing.sessions, [], "the moved document has no state");
  });

  it("does not name the state of a document that has its file", async function () {
    await annotateAndClose(filePath);

    // The index lists no document: a file filter hides it.
    await provider.shutdown();
    provider = await bootDocumentManager([root], { workspaceService: workspaceServiceDouble() });
    assert.deepEqual(await stateOfNoDocument(), []);
  });

  it("does not name the state of a document outside the open workspaces", async function () {
    // A file on a volume that is not mounted has no file at its path, and it
    // is not a deleted document.
    const outsidePath = path.join(outside, "note.md");
    writeFileSync(outsidePath, SOURCE, "utf-8");
    await annotateAndClose(outsidePath);
    await rm(outside, { recursive: true, force: true });

    assert.deepEqual(await stateOfNoDocument(), []);
  });
});
