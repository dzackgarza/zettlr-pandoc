/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Assembled-app test of unsaved text after a crash
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The author types into a document and does not save, and
 *                  the main process is killed: no shutdown runs. The next
 *                  start over the same application data opens the document
 *                  with the typed text, marked as unsaved. The file has its
 *                  old text until the author saves (#268). The references in
 *                  that text count before the author turns to its tab.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright";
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

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-unsaved-text-after-crash-e2e-latest");
const CONTENTS = "# Lattices\n\nAn even unimodular lattice has a rank that 8 divides.\n";
const FIRST = "The Leech lattice has rank 24.";
const SECOND = " It has no vector of norm 2.";
/** The editor of the tab that a pane shows; a pane keeps a hidden editor for each other tab. */
const EDITOR = ".cm-content:visible";
/** A backup is one second behind the first unsaved edit of a document. */
const BACKED_UP_MS = 3_000;

/** The paths of the documents that hold text which is not on disk. */
function modifiedDocuments(page: Page): Promise<string[]> {
  return page.evaluate(
    async () =>
      await window.ipc.invoke("documents-provider", { command: "get-file-modification-status" }),
  );
}

/**
 * Waits for an answer of the main process. `waitForFunction` of Playwright
 * cannot: it takes the promise of an async function for a true value.
 */
async function waitUntil(probe: () => Promise<boolean>, what: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!(await probe())) {
    assert.ok(Date.now() < deadline, what);
    await delay(50);
  }
}

describe("unsaved text after the application was killed", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let configDirectory = "";
  let documentPath = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  async function start(timeoutMs: number): Promise<Page> {
    const app = await attach(configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    const editorPage = await findEditorPage(app.browser, timeoutMs);
    await editorPage.locator(EDITOR).waitFor({ state: "visible", timeout: timeoutMs });
    return editorPage;
  }

  /** Ends the main process as a crash does: it gets no time for a shutdown. */
  async function kill(): Promise<void> {
    const killed = requireInitialized(appProcess, "The application must run");
    const exited = once(killed, "exit");
    killed.kill("SIGKILL");
    await exited;
    await browser?.close();
  }

  before(async function () {
    const fixture = await createFixture("zettlr-unsaved-text-after-crash-e2e-", {
      documentName: "note.md",
      documentContents: CONTENTS,
      config: { editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    configDirectory = fixture.configDirectory;
    documentPath = fixture.documentPath;
    page = await start(this.timeout());
  });

  after(async function () {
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

  it("is in the editor again and not in the file", async function () {
    const typing = requireInitialized(page, "The editor page must be initialized");
    await typing.locator(EDITOR).click();
    await typing.keyboard.press("ControlOrMeta+End");
    await typing.keyboard.type(FIRST);
    await delay(BACKED_UP_MS);
    // An edit after the backup is stored when the document takes it.
    await typing.keyboard.type(SECOND);
    await waitUntil(
      () =>
        typing.evaluate(
          async ({ file, text }) => {
            const answer = await window.ipc.invoke("documents-authority", {
              command: "get-document",
              payload: { filePath: file },
            });
            return answer.content.includes(text);
          },
          { file: documentPath, text: `${FIRST}${SECOND}` },
        ),
      "the document took the typed text",
    );
    await kill();
    assert.equal(await readFile(documentPath, "utf8"), CONTENTS);

    page = await start(this.timeout());
    await page
      .locator(EDITOR)
      .filter({ hasText: `${FIRST}${SECOND}` })
      .waitFor({ state: "visible" });
    screenshots.set("after-the-crash.png", await page.screenshot());
    assert.deepEqual(await modifiedDocuments(page), [documentPath], "the text is unsaved");
    assert.equal(await readFile(documentPath, "utf8"), CONTENTS, "the start writes no file");
  });

  /** Saves the active document, and waits until no document has unsaved text. */
  async function save(activePage: Page): Promise<void> {
    await activePage.evaluate(() => {
      window.ipc.send("menu-provider", { command: "click-menu-item", payload: "menu.save" });
    });
    await waitUntil(
      async () => (await modifiedDocuments(activePage)).length === 0,
      "the save left no unsaved text",
    );
  }

  it("goes into the file with a save, and a start after that has nothing unsaved", async function () {
    const restored = requireInitialized(page, "The editor page must be initialized");
    await save(restored);
    assert.equal(
      (await readFile(documentPath, "utf8")).trimEnd(),
      `${CONTENTS}${FIRST}${SECOND}`,
      "the save wrote the restored text",
    );
    await kill();

    page = await start(this.timeout());
    await page.locator(EDITOR).filter({ hasText: SECOND.trim() }).waitFor({ state: "visible" });
    assert.deepEqual(await modifiedDocuments(page), []);
  });

  it("counts for the references before the author turns to its tab", async function () {
    const typing = requireInitialized(page, "The editor page must be initialized");
    const labels = path.join(path.dirname(documentPath), "labels.md");
    await typing.locator(EDITOR).click();
    await typing.keyboard.press("ControlOrMeta+End");
    await typing.keyboard.insertText(" See @sec:forms.");
    await writeFile(labels, "# Forms {#sec:forms}\n\nA form is even.\n", "utf8");
    await typing.evaluate(async (file) => {
      await window.ipc.invoke("documents-provider", {
        command: "open-file",
        payload: { path: file, newTab: true },
      });
    }, labels);
    await typing.locator(EDITOR).filter({ hasText: "A form is even." }).waitFor();
    await delay(BACKED_UP_MS);
    await kill();

    page = await start(this.timeout());
    await page.locator(EDITOR).filter({ hasText: "A form is even." }).waitFor();
    assert.deepEqual(await modifiedDocuments(page), [documentPath]);
    await page
      .locator('.reference-count-badge[data-reference-key="sec:forms"][data-citing-count="1"]')
      .waitFor({ state: "visible" });
    // The application leaves only when nothing is unsaved.
    await page
      .locator(`.editor-pane [role="tab"][data-path=${JSON.stringify(documentPath)}]`)
      .click();
    await save(page);
  });
});
