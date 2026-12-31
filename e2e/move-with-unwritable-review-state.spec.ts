/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Assembled-app test of a move whose review state cannot follow
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Each of three documents carries an annotation, and a
 *                  fourth document links to all three. The database of the
 *                  annotations then refuses each write, so the state of a
 *                  document cannot go to a new path. A rename, a
 *                  move and a rename of a folder each reach the disk. The
 *                  links to the document follow it when the author applies
 *                  the preview of the link update, and the author gets the
 *                  cause one time.
 *
 *                  The error of a folder rename is a native message box: the
 *                  spec finds and answers it on the X display of the run
 *                  (`support/native-dialog.ts`).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright";
import type { DocumentCollaborationSession } from "../source/types/common/document-collaboration";
import { allowWrites, refuseWrites } from "../test/database-lock";
import { collaborationDatabase } from "./support/collaboration-state";
import {
  assertCleanExit,
  attach,
  createFixture,
  delay,
  findEditorPage,
  preserveArtifacts,
  requireInitialized,
  shutdown,
} from "./support/electron-app";
import { captureWindow, nativeDialog, pressKey } from "./support/native-dialog";
import { answerPreview } from "./support/workspace-edit-preview";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-move-unwritable-review-e2e-latest");
const NOTE = "# Lattices\n\nAn even unimodular lattice has a rank that 8 divides.\n";
const GENUS = "# Genus\n\nA genus holds finitely many isometry classes.\n";
const RANK = "# Rank\n\nThe Leech lattice has rank 24.\n";
const INDEX = "# Index\n\nSee [[note]], [[drafts/genus]] and [[notes/rank]].\n";
const INSTRUCTION = "State the signature condition.";
const ERROR_TOAST = "#zettlr-toast-container .zettlr-toast.error";
const FOLDER_ERROR_TITLE = "Rename directory";

/** Sends a rename as the file manager does. Answers whether the command was refused. */
function renameIsRefused(page: Page, target: string, name: string): Promise<boolean> {
  return page.evaluate(
    async (payload) =>
      await window.ipc.invoke("application", { command: "file-rename", payload }).then(
        () => false,
        () => true,
      ),
    { path: target, name },
  );
}

/** Sends a move as the file manager does. Answers whether the command was refused. */
function moveIsRefused(page: Page, from: string, to: string): Promise<boolean> {
  return page.evaluate(
    async (payload) =>
      await window.ipc.invoke("application", { command: "request-move", payload }).then(
        () => false,
        () => true,
      ),
    { from, to },
  );
}

/** The message of each error that the window shows. */
function errorMessages(page: Page): Promise<string[]> {
  return page.locator(`${ERROR_TOAST} span:first-child`).allInnerTexts();
}

async function dismissErrors(page: Page): Promise<void> {
  const dismiss = page.locator(`${ERROR_TOAST} button[aria-label="Dismiss"]`);
  while ((await dismiss.count()) > 0) {
    await dismiss.first().click();
  }
}

/** Opens a document in a tab and gives it one annotation. */
async function openAndAnnotate(page: Page, documentPath: string, quote: string): Promise<void> {
  await page.evaluate(
    async (pathInPage) =>
      await window.ipc.invoke("documents-provider", {
        command: "open-file",
        payload: { path: pathInPage, newTab: true },
      }),
    documentPath,
  );
  await page
    .locator(`[role="tab"][data-path="${documentPath}"].active`)
    .waitFor({ state: "visible", timeout: 30_000 });
  // The tab is active before its editor has the document: the provider has
  // the session of a document when the editor loaded it.
  const readSession = async (): Promise<DocumentCollaborationSession | undefined> =>
    await page.evaluate(
      async (pathInPage) =>
        await window.ipc.invoke("documents-provider", {
          command: "get-collaboration-session",
          payload: { path: pathInPage },
        }),
      documentPath,
    );
  const deadline = Date.now() + 30_000;
  let session = await readSession();
  while (session === undefined && Date.now() < deadline) {
    await delay(100);
    session = await readSession();
  }
  assert.ok(session !== undefined, `the provider holds a session for ${documentPath}`);
  const from = (await readFile(documentPath, "utf8")).indexOf(quote);
  assert.ok(from >= 0, `${documentPath} holds the text to annotate`);
  const created: unknown = await page.evaluate(
    async (input) => await window.ipc.invoke("documents:create-annotation", input),
    {
      path: documentPath,
      edits: { filePath: documentPath, version: session.documentVersion ?? 0, updates: [] },
      from,
      to: from + quote.length,
      instruction: INSTRUCTION,
      expectedAnnotationGeneration: session.annotations.generation,
    },
  );
  assert.ok(
    typeof created === "object" && created !== null && "annotationId" in created,
    `the annotation was created: ${JSON.stringify(created)}`,
  );
}

/** The text of a file when it has the expected text before the time limit; else its last text. */
async function textOnDisk(filePath: string, expected: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const text = await readFile(filePath, "utf8");
    if (text === expected || Date.now() > deadline) {
      return text;
    }
    await delay(250);
  }
}

describe("a move whose review state cannot follow the document", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let database = "";
  let workspace = "";
  let notePath = "";
  let indexPath = "";
  let genusPath = "";
  let rankPath = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-move-unwritable-review-e2e-", {
      documentName: "note.md",
      documentContents: NOTE,
      config: { darkMode: false, editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    database = collaborationDatabase(fixture.configDirectory);
    notePath = fixture.documentPath;
    workspace = path.dirname(notePath);
    indexPath = path.join(workspace, "index.md");
    genusPath = path.join(workspace, "drafts", "genus.md");
    rankPath = path.join(workspace, "notes", "rank.md");
    await mkdir(path.join(workspace, "drafts"));
    await mkdir(path.join(workspace, "notes"));
    await mkdir(path.join(workspace, "archive"));
    await writeFile(indexPath, INDEX, "utf8");
    await writeFile(genusPath, GENUS, "utf8");
    await writeFile(rankPath, RANK, "utf8");
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());

    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });

    await openAndAnnotate(page, notePath, "even unimodular");
    await openAndAnnotate(page, genusPath, "finitely many");
    await openAndAnnotate(page, rankPath, "rank 24");
    // From here the database takes no write.
    refuseWrites(database);
  });

  after(async function () {
    allowWrites(database);
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      ARTIFACT_DIRECTORY,
      fixtureRoot,
      getOutput(),
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    console.log(`E2E artifacts: ${ARTIFACT_DIRECTORY}`);
    assertCleanExit(getOutput());
  });

  it("offers the link update of a rename, and shows the cause one time", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    assert.deepEqual(await errorMessages(editorPage), [], "no error is shown before the rename");

    const refused = await renameIsRefused(editorPage, notePath, "lattices.md");
    assert.equal(refused, true, "the rename reports the state that did not move");
    assert.deepEqual(await answerPreview(editorPage, "apply"), [indexPath]);
    assert.equal(
      await textOnDisk(indexPath, INDEX.replace("[[note]]", "[[lattices]]"), 20_000),
      INDEX.replace("[[note]]", "[[lattices]]"),
      "the link names the document at its new name",
    );
    await editorPage.locator(ERROR_TOAST).first().waitFor({ state: "visible", timeout: 20_000 });
    const messages = await errorMessages(editorPage);
    assert.equal(messages.length, 1, `one error is shown: ${JSON.stringify(messages)}`);
    screenshots.set("rename.png", await editorPage.screenshot());
    await dismissErrors(editorPage);
  });

  it("updates the links of a move, and shows the cause one time", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const expected = INDEX.replace("[[note]]", "[[lattices]]").replace(
      "[[drafts/genus]]",
      "[[genus]]",
    );

    const refused = await moveIsRefused(editorPage, genusPath, path.join(workspace, "archive"));

    assert.equal(refused, true, "the move reports the state that did not move");
    assert.deepEqual(await answerPreview(editorPage, "apply"), [indexPath]);
    assert.equal(
      await textOnDisk(indexPath, expected, 20_000),
      expected,
      "the link names the document at its new place",
    );
    await editorPage.locator(ERROR_TOAST).first().waitFor({ state: "visible", timeout: 20_000 });
    const messages = await errorMessages(editorPage);
    assert.equal(messages.length, 1, `one error is shown: ${JSON.stringify(messages)}`);
    screenshots.set("move.png", await editorPage.screenshot());
    await dismissErrors(editorPage);
  });

  it("updates the links of a renamed folder, and shows the cause one time", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const expected = INDEX.replace("[[note]]", "[[lattices]]")
      .replace("[[drafts/genus]]", "[[genus]]")
      .replace("[[notes/rank]]", "[[rank]]");

    const renamed: Promise<unknown> = editorPage.evaluate(
      async (payload) => await window.ipc.invoke("application", { command: "dir-rename", payload }),
      { path: path.join(workspace, "notes"), name: "results" },
    );
    const box = await nativeDialog(FOLDER_ERROR_TITLE, 30_000);
    screenshots.set("folder-error.png", await captureWindow(box));
    await pressKey(box, "Return");

    assert.equal(await renamed, false, "the folder rename reports the state that did not move");
    assert.deepEqual(await answerPreview(editorPage, "apply"), [indexPath]);
    assert.equal(
      await textOnDisk(indexPath, expected, 20_000),
      expected,
      "the link names the document in the renamed folder",
    );
    assert.deepEqual(
      await errorMessages(editorPage),
      [],
      "the message box is the one message of a folder rename",
    );

    // The file manager shows each document where it is.
    const row = (target: string): string => `.tree-item[data-path=${JSON.stringify(target)}]`;
    await editorPage
      .locator(row(path.join(workspace, "lattices.md")))
      .waitFor({ state: "attached", timeout: 20_000 });
    await editorPage
      .locator(row(path.join(workspace, "results")))
      .waitFor({ state: "attached", timeout: 20_000 });
    for (const former of [notePath, genusPath, path.join(workspace, "notes")]) {
      await editorPage.locator(row(former)).waitFor({ state: "detached", timeout: 20_000 });
    }
    screenshots.set("after-the-moves.png", await editorPage.screenshot());
  });
});
