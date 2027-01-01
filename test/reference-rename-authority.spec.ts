/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace rename document-authority boundary specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Proves that workspace reference edits cross the real
 *                  WorkspaceEditProvider -> DocumentManager authority boundary.
 *                  Every open touched document is changed in the central
 *                  authority before commit reports success, and an undo or a
 *                  redo of the rename reaches every document of it.
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import type { WorkspaceReferenceEdit } from "@dzack/pandoc-editor/references/types";
import { strict as assert } from "assert";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import DocumentManager from "source/app/service-providers/documents";
import { parse as parseDirectory } from "source/app/service-providers/fsal/fsal-directory";
import { readDocumentFile } from "source/app/service-providers/fsal/util/document-file";
import LogProvider from "source/app/service-providers/log";
import WorkspaceEditProvider from "source/app/service-providers/workspace-edits";
import { type BootedWorkspace, bootFsal } from "./fsal-seam";
import { userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";
import { workspaceServiceDouble } from "./workspace-service-double";

const OLD_KEY = "thm:authority-owned";
const NEW_KEY = "thm:authority-acknowledged";
const DEFINITION_SOURCE = [
  "# Authority boundary",
  "",
  "::: {.theorem #thm:authority-owned}",
  "The authority owns this live definition.",
  ":::",
  "",
].join("\n");
const OCCURRENCE_SOURCE = [
  "# Consumer",
  "",
  "The live consumer cites @thm:authority-owned before saving.",
  "",
].join("\n");
const RENAMED_DEFINITION_SOURCE = DEFINITION_SOURCE.replace(OLD_KEY, NEW_KEY);
const RENAMED_OCCURRENCE_SOURCE = OCCURRENCE_SOURCE.replace(OLD_KEY, NEW_KEY);

interface ScratchBoundary {
  root: string;
  definitionPath: string;
  occurrencePath: string;
  documents: DocumentManager;
  references: WorkspaceEditProvider;
  workspace: BootedWorkspace;
}

async function createScratchBoundary(): Promise<ScratchBoundary> {
  const root = await mkdtemp(path.join(tmpdir(), "zettlr-reference-authority-"));
  const definitionPath = path.join(root, "Definition.md");
  const occurrencePath = path.join(root, "Occurrence.md");
  writeFileSync(definitionPath, DEFINITION_SOURCE, "utf-8");
  writeFileSync(occurrencePath, OCCURRENCE_SOURCE, "utf-8");

  mkdirSync(userData, { recursive: true });
  mkdirSync(path.join(userData, "logs"), { recursive: true });

  const watcher = {
    on: () => {},
    watchOnly: () => {},
    shutdown: async () => {},
  };
  const app = {
    log: new LogProvider(),
    config: {
      get: () => ({
        app: { openFiles: [], openWorkspaces: [root] },
        editor: { autoSave: "off" as const },
        system: { avoidNewTabs: false },
        appLang: "en-US",
        files: {
          images: { openWith: "zettlr" as const },
          pdf: { openWith: "zettlr" as const },
        },
        alwaysReloadFiles: false,
      }),
      addPath: (_filePath: string) => false,
      set: (_key: string, _value: unknown) => {},
    },
    fsal: {
      getWatchdog: () => watcher,
      readDocument: readDocumentFile,
      loadAnySupportedFile: async (filePath: string) => readFileSync(filePath, "utf-8"),
      // The folders of the documents, as the FSAL reads them from disk.
      getAnyDirectoryDescriptor: async (dirPath: string) => await parseDirectory(dirPath),
      getFilesystemMetadata: async (filePath: string) => ({ modtime: statSync(filePath).mtimeMs }),
      testAccess: async (_filePath: string) => true,
      writeTextFile: async (filePath: string, content: string | Buffer) => {
        writeFileSync(filePath, content, "utf-8");
      },
    },
    recentDocs: {
      add: (_filePath: string) => {},
      markEdited: (_filePath: string) => {},
    },
    workspaceService: workspaceServiceDouble({
      "list-directory": () => ({ paths: [definitionPath, occurrencePath], notListed: [] }),
    }),
    windows: {
      askSaveChanges: async (_detail?: string) => ({ response: 0, checkboxChecked: false }),
      getFirstMainWindow: () => undefined,
      // The spec has no main window, so no window gets a message.
      tellMainWindows: () => {},
      getMainWindowKey: (_window: unknown) => "",
      // No operation of this spec asks the author for a file.
      saveFile: async (_filePath: string): Promise<string | undefined> => {
        throw new Error("This spec shows no save dialog");
      },
      // No operation of this spec opens a file with the desktop.
      showErrorMessage: (_title: string, _message: string, _contents?: string) => {
        throw new Error("This spec opens no file with the desktop");
      },
    },
  };

  const documents = new DocumentManager(app);
  const workspace = await bootFsal(root);
  const references = new WorkspaceEditProvider(app.log, workspace.service, documents, userData);
  await references.boot();

  await documents.getDocument(definitionPath);
  await documents.getDocument(occurrencePath);

  return { root, definitionPath, occurrencePath, documents, references, workspace };
}

/** The commit of the rename, which must apply; answers the id of its step. */
async function applied(references: WorkspaceEditProvider, edit: WorkspaceReferenceEdit) {
  const outcome = await references.apply(edit);
  assert.ok(outcome.status === "applied", JSON.stringify(outcome));
  return outcome.id;
}

/** The edit of the rename of the label, as the commit takes it from the service. */
async function previewedEdit({ workspace }: ScratchBoundary): Promise<WorkspaceReferenceEdit> {
  const preview = await workspace.rename.preview(OLD_KEY, NEW_KEY);
  const edit =
    preview.status === "ok"
      ? await workspace.service.invoke("workspace-references", {
          command: "take-rename",
          payload: { id: preview.id },
        })
      : null;
  if (edit === null) {
    assert.fail("The representative workspace rename was rejected");
  }
  return edit;
}

describe("Workspace reference rename authority application", function () {
  let scratch: ScratchBoundary;

  beforeEach(async function () {
    scratch = await createScratchBoundary();
  });

  afterEach(async function () {
    await scratch.references.shutdown();
    await scratch.workspace.shutdown();
    await scratch.documents.shutdown();
    await rm(scratch.root, { recursive: true, force: true });
  });

  it("previews each changed line of each document before anything changes", async function () {
    const preview = await scratch.workspace.rename.preview(OLD_KEY, NEW_KEY);

    assert.equal(preview.status, "ok");
    assert.deepEqual(preview.status === "ok" ? preview.documents : [], [
      {
        documentPath: scratch.definitionPath,
        changes: [
          {
            line: 3,
            before: "::: {.theorem #thm:authority-owned}",
            after: "::: {.theorem #thm:authority-acknowledged}",
          },
        ],
      },
      {
        documentPath: scratch.occurrencePath,
        changes: [
          {
            line: 3,
            before: "The live consumer cites @thm:authority-owned before saving.",
            after: "The live consumer cites @thm:authority-acknowledged before saving.",
          },
        ],
      },
    ]);
    assert.equal(readFileSync(scratch.definitionPath, "utf-8"), DEFINITION_SOURCE);
    assert.equal(scratch.documents.readBufferContent(scratch.occurrencePath), OCCURRENCE_SOURCE);
  });

  it("applies every open touched document in the central authority before reporting success", async function () {
    const edit = await previewedEdit(scratch);

    const outcome = await scratch.references.apply(edit);

    assert.equal(outcome.status, "applied");
    assert.equal(
      scratch.documents.readBufferContent(scratch.definitionPath),
      RENAMED_DEFINITION_SOURCE,
    );
    assert.equal(
      scratch.documents.readBufferContent(scratch.occurrencePath),
      RENAMED_OCCURRENCE_SOURCE,
    );
    assert.equal(readFileSync(scratch.definitionPath, "utf-8"), DEFINITION_SOURCE);
    assert.equal(readFileSync(scratch.occurrencePath, "utf-8"), OCCURRENCE_SOURCE);
  });

  it("changes an open LaTeX file in its editor, and leaves the file to the author's save", async function () {
    const paperPath = path.join(scratch.root, "Paper.tex");
    const paper = "By \\cref{thm:authority-owned} we conclude.\n";
    writeFileSync(paperPath, paper, "utf-8");
    await scratch.workspace.service.invoke("workspace-index", {
      command: "files-changed",
      payload: [paperPath],
    });
    await scratch.documents.getDocument(paperPath);

    const id = await applied(scratch.references, await previewedEdit(scratch));

    assert.equal(scratch.documents.readBufferContent(paperPath), paper.replace(OLD_KEY, NEW_KEY));
    assert.equal(readFileSync(paperPath, "utf-8"), paper);
    await scratch.references.step({ id, change: "undo", kind: "workspace-edit" });
    assert.equal(scratch.documents.readBufferContent(paperPath), paper);
  });

  /** The steps of the renames that the editors of a document get. */
  const steps = async (filePath: string) => {
    const updates = await invokeMain("documents-authority", {
      command: "pull-updates",
      payload: { filePath, version: 0 },
    });
    return updates === false ? [] : updates.map(({ step }) => step);
  };

  it("gives each open document the rename, its undo and its redo as steps of one id", async function () {
    const { definitionPath, occurrencePath, documents, references } = scratch;
    const id = await applied(references, await previewedEdit(scratch));

    const undone = await references.step({ id, change: "undo", kind: "workspace-edit" });

    assert.deepEqual(undone, { changed: [definitionPath, occurrencePath], kept: [] });
    assert.equal(documents.readBufferContent(definitionPath), DEFINITION_SOURCE);
    assert.equal(documents.readBufferContent(occurrencePath), OCCURRENCE_SOURCE);

    await references.step({ id, change: "redo", kind: "workspace-edit" });

    assert.equal(documents.readBufferContent(definitionPath), RENAMED_DEFINITION_SOURCE);
    assert.equal(documents.readBufferContent(occurrencePath), RENAMED_OCCURRENCE_SOURCE);
    for (const filePath of [definitionPath, occurrencePath]) {
      assert.deepEqual(await steps(filePath), [
        { id, change: "apply", kind: "workspace-edit" },
        { id, change: "undo", kind: "workspace-edit" },
        { id, change: "redo", kind: "workspace-edit" },
      ]);
    }
  });

  it("gives a document without a reference to the label each step too", async function () {
    const { definitionPath, occurrencePath, references } = scratch;
    const edit = await previewedEdit(scratch);
    const id = await applied(references, {
      ...edit,
      edits: edit.edits.filter(({ documentPath }) => documentPath === occurrencePath),
    });

    const undone = await references.step({ id, change: "undo", kind: "workspace-edit" });
    await references.step({ id, change: "redo", kind: "workspace-edit" });

    assert.deepEqual(undone, { changed: [occurrencePath], kept: [] });
    for (const filePath of [definitionPath, occurrencePath]) {
      assert.deepEqual(await steps(filePath), [
        { id, change: "apply", kind: "workspace-edit" },
        { id, change: "undo", kind: "workspace-edit" },
        { id, change: "redo", kind: "workspace-edit" },
      ]);
    }
  });

  it("leaves the document whose editor took its own part back, and changes the others", async function () {
    const { definitionPath, occurrencePath, documents, references } = scratch;
    const id = await applied(references, await previewedEdit(scratch));

    const undone = await references.step(
      { id, change: "undo", kind: "workspace-edit" },
      definitionPath,
    );

    assert.deepEqual(undone, { changed: [occurrencePath], kept: [] });
    assert.equal(documents.readBufferContent(definitionPath), RENAMED_DEFINITION_SOURCE);
    assert.equal(documents.readBufferContent(occurrencePath), OCCURRENCE_SOURCE);
  });

  it("saves the documents of an edit that ends on disk, and those of its undo (#346)", async function () {
    const { definitionPath, occurrencePath, references } = scratch;
    const files = () =>
      [definitionPath, occurrencePath].map((filePath) => readFileSync(filePath, "utf-8"));

    const outcome = await references.applyAndSave(await previewedEdit(scratch));

    assert.ok(outcome.status === "applied");
    assert.deepEqual(files(), [RENAMED_DEFINITION_SOURCE, RENAMED_OCCURRENCE_SOURCE]);

    const undone = await references.undoAndSave(outcome.id);

    assert.deepEqual(undone, {
      changed: [definitionPath, occurrencePath],
      kept: [],
      unsaved: [],
    });
    assert.deepEqual(files(), [DEFINITION_SOURCE, OCCURRENCE_SOURCE]);
    for (const filePath of [definitionPath, occurrencePath]) {
      assert.deepEqual(await steps(filePath), [
        { id: outcome.id, change: "apply", kind: "workspace-edit" },
        { id: outcome.id, change: "undo", kind: "workspace-edit" },
      ]);
    }
  });

  it("has the new labels of a closed document in the index when the commit and the undo end (#57)", async function () {
    const closedPath = path.join(scratch.root, "Closed.md");
    writeFileSync(closedPath, OCCURRENCE_SOURCE, "utf-8");
    await scratch.workspace.service.invoke("workspace-index", {
      command: "files-changed",
      payload: [closedPath],
    });
    // The open documents are unsaved: their files keep the label.
    const closedNaming = (label: string): boolean =>
      scratch.workspace.references.documentsNaming([label]).includes(closedPath);
    const edit = await previewedEdit(scratch);

    const id = await applied(scratch.references, edit);
    assert.equal(readFileSync(closedPath, "utf-8"), RENAMED_OCCURRENCE_SOURCE);
    assert.deepEqual([closedNaming(OLD_KEY), closedNaming(NEW_KEY)], [false, true]);

    await scratch.references.step({ id, change: "undo", kind: "workspace-edit" });
    assert.deepEqual([closedNaming(OLD_KEY), closedNaming(NEW_KEY)], [true, false]);
  });

  describe("a rename of open and closed documents (#57)", function () {
    // A closed document beside the two open ones: the transaction writes
    // its file, and the document authority changes the open buffers.
    let closedPath: string;
    const journalFile = path.join(userData, "workspace-edit-journal.json");

    beforeEach(async function () {
      closedPath = path.join(scratch.root, "Closed.md");
      writeFileSync(closedPath, OCCURRENCE_SOURCE, "utf-8");
      await scratch.workspace.service.invoke("workspace-index", {
        command: "files-changed",
        payload: [closedPath],
      });
    });

    afterEach(function () {
      chmodSync(closedPath, 0o644);
    });

    it("changes nothing when an open document closes before the authority takes the edit", async function () {
      const edit = await previewedEdit(scratch);

      // The commit reads the open buffers at once and then waits for the
      // file of the closed document; the open document closes in that time.
      const commit = scratch.references.apply(edit);
      assert.equal(await scratch.documents.closeFileEverywhere(scratch.occurrencePath), true);

      await assert.rejects(commit, assert.AssertionError);
      assert.equal(readFileSync(closedPath, "utf-8"), OCCURRENCE_SOURCE);
      assert.equal(readFileSync(scratch.occurrencePath, "utf-8"), OCCURRENCE_SOURCE);
      assert.equal(scratch.documents.readBufferContent(scratch.definitionPath), DEFINITION_SOURCE);
      assert.equal(existsSync(journalFile), false, "the transaction leaves no journal");
    });

    it("gives each open buffer its text again when a closed file cannot be written", async function () {
      const edit = await previewedEdit(scratch);
      chmodSync(closedPath, 0o444);

      await assert.rejects(scratch.references.apply(edit), Error);

      assert.equal(readFileSync(closedPath, "utf-8"), OCCURRENCE_SOURCE);
      assert.equal(scratch.documents.readBufferContent(scratch.definitionPath), DEFINITION_SOURCE);
      assert.equal(scratch.documents.readBufferContent(scratch.occurrencePath), OCCURRENCE_SOURCE);
      assert.equal(existsSync(journalFile), false, "the rollback leaves no journal");
    });

    it("takes the rename back in the others when an open document closes during the undo", async function () {
      const id = await applied(scratch.references, await previewedEdit(scratch));
      assert.equal(readFileSync(closedPath, "utf-8"), RENAMED_OCCURRENCE_SOURCE);

      // The close discards the renamed text of the buffer; its file keeps
      // the text before the rename, so it has nothing to take back.
      const undo = scratch.references.step({ id, change: "undo", kind: "workspace-edit" });
      assert.equal(await scratch.documents.closeFileEverywhere(scratch.occurrencePath), true);

      const undone = await undo;
      assert.deepEqual([...undone.changed].sort(), [closedPath, scratch.definitionPath].sort());
      assert.deepEqual(undone.kept, []);
      assert.equal(readFileSync(closedPath, "utf-8"), OCCURRENCE_SOURCE);
      assert.equal(scratch.documents.readBufferContent(scratch.definitionPath), DEFINITION_SOURCE);
      assert.equal(readFileSync(scratch.occurrencePath, "utf-8"), OCCURRENCE_SOURCE);
      assert.equal(existsSync(journalFile), false);
    });
  });
});
