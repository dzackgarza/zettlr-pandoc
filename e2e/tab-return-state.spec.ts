/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains: the state of a tab after the author went to another tab and back,
 *           in the assembled app
 * CVM-Role: Test
 * Maintainer: D. Zack Garza
 * License: GNU GPL v3
 *
 * Description: A pane has one editor, which shows the document of the active
 *              tab. The author edits a document, folds a section, selects a
 *              phrase, scrolls, goes to another document, edits that one and
 *              goes back. The first document returns with its fold, its
 *              selection, its scroll position and its own undo history. A
 *              code block of the document has the colours of its language,
 *              whose grammar loads with the first document that names it.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  findEditorPage,
  preserveArtifacts,
  requireInitialized,
  shutdown,
} from "./support/electron-app";
import { saveDocument } from "./support/save-document";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-tab-return-state-e2e-latest");
const SECOND_NAME = "second.md";
const SECOND = "# Second\n\nThe second document has one sentence.\n";
const PHRASE = "even unimodular";

function firstDocument(): string {
  const lines = [
    "# Lattices",
    "",
    "The rank is known.",
    "",
    "## Code",
    "",
    "```python",
    "def rank(lattice):",
    "    return 22",
    "```",
    "",
    "## Folded section",
    "",
    "This sentence is in the folded section.",
    "",
    "## Long section",
    "",
  ];
  for (let line = 1; line <= 200; line += 1) {
    lines.push(`Sentence ${line} is about ${line === 150 ? PHRASE : "other"} lattices.`, "");
  }
  return lines.join("\n");
}

/** The element of an editor, with the CodeMirror view that it carries. */
interface EditorContent extends HTMLElement {
  cmTile?: {
    root?: {
      view?: {
        state: {
          doc: { toString(): string; sliceString(from: number, to: number): string };
          selection: { main: { from: number; to: number } };
        };
        scrollDOM: HTMLElement;
      };
    };
  };
}

interface EditorState {
  text: string;
  selected: string;
  scrollTop: number;
}

/** The state of the one editor of the pane. */
async function editorState(page: Page): Promise<EditorState> {
  return await page.evaluate(() => {
    const contents = document.querySelectorAll<EditorContent>(".editor-pane .cm-content");
    if (contents.length !== 1) {
      throw new Error(`The pane has ${contents.length} editors`);
    }
    const view = contents[0].cmTile?.root?.view;
    if (view === undefined) {
      throw new Error("The editor carries no view");
    }
    const { from, to } = view.state.selection.main;
    return {
      text: view.state.doc.toString(),
      selected: view.state.doc.sliceString(from, to),
      scrollTop: view.scrollDOM.scrollTop,
    };
  });
}

describe("assembled app: a tab returns as the author left it", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let firstPath = "";
  let secondPath = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  function tab(activePage: Page, documentPath: string) {
    return activePage.locator(
      `.editor-pane [role="tab"][data-path=${JSON.stringify(documentPath)}]`,
    );
  }

  function line(activePage: Page, text: string) {
    return activePage.locator(".editor-pane .cm-line", { hasText: text });
  }

  before(async function () {
    const fixture = await createFixture("zettlr-tab-return-state-e2e-", {
      documentName: "first.md",
      documentContents: firstDocument(),
      config: { darkMode: false, editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    firstPath = fixture.documentPath;
    secondPath = path.join(path.dirname(firstPath), SECOND_NAME);
    await writeFile(secondPath, SECOND, "utf8");

    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    await line(page, "The rank is known.").waitFor({ state: "visible", timeout: this.timeout() });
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
    assert.deepEqual(rendererEvents, [], "the window reports no error");
  });

  it("gives a code block the colours of its language", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await line(activePage, "def rank(lattice):")
      .locator("span", { hasText: /^def$/ })
      .first()
      .waitFor({ state: "visible", timeout: 10_000 });
    screenshots.set("code-block.png", await activePage.screenshot());
  });

  it("keeps the fold, the selection, the scroll position and the undo history", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");

    await line(activePage, "The rank is known.").click();
    await activePage.keyboard.press("End");
    await activePage.keyboard.type(" FIRST");

    const heading = await line(activePage, "Folded section").first().boundingBox();
    assert.ok(heading !== null);
    const marker = activePage
      .locator(".editor-pane .cm-foldGutter .cm-gutterElement span")
      .filter({ visible: true });
    const boxes = await Promise.all((await marker.all()).map((item) => item.boundingBox()));
    const index = boxes.findIndex(
      (box) =>
        box !== null &&
        box.y + box.height / 2 > heading.y &&
        box.y + box.height / 2 < heading.y + heading.height,
    );
    assert.notEqual(index, -1, "the heading has a fold marker");
    await marker.nth(index).click();
    await activePage.locator(".cm-foldPlaceholder").waitFor({ state: "visible" });

    await activePage.locator(".editor-pane .cm-scroller").hover();
    for (let turn = 0; turn < 60; turn += 1) {
      if (await line(activePage, PHRASE).isVisible()) {
        break;
      }
      await activePage.mouse.wheel(0, 300);
      await activePage.waitForTimeout(50);
    }
    await line(activePage, PHRASE).click();
    await activePage.keyboard.press("Home");
    await activePage.keyboard.press("Shift+End");
    await activePage.waitForTimeout(300);
    const left = await editorState(activePage);
    const leftAt = await line(activePage, PHRASE).boundingBox();
    assert.match(left.selected, new RegExp(PHRASE));
    assert.ok(left.scrollTop > 0, "the document is scrolled");

    await activePage.evaluate(async (pathInPage) => {
      const windowId = new URLSearchParams(location.search).get("window_id");
      if (windowId === null) {
        throw new Error("The main window carries no window_id");
      }
      await window.ipc.invoke("documents-provider", {
        command: "open-file",
        payload: { windowId, path: pathInPage, newTab: true },
      });
    }, secondPath);
    await line(activePage, "The second document has one sentence.").click();
    await activePage.keyboard.press("End");
    await activePage.keyboard.type(" SECOND");
    assert.equal(
      (await editorState(activePage)).text,
      SECOND.replace("sentence.", "sentence. SECOND"),
    );

    await tab(activePage, firstPath).click();
    await line(activePage, PHRASE).waitFor({ state: "visible" });
    await activePage.waitForTimeout(300);
    const returned = await editorState(activePage);
    screenshots.set("returned.png", await activePage.screenshot());
    assert.equal(returned.text, left.text);
    assert.equal(returned.selected, left.selected, "the selection returns");
    // The scroll offset depends on the estimated heights of the lines that
    // were never drawn; the place of a line in the window does not.
    const returnedAt = await line(activePage, PHRASE).boundingBox();
    assert.ok(leftAt !== null && returnedAt !== null);
    assert.ok(
      Math.abs(returnedAt.y - leftAt.y) <= 2,
      `the scroll position returns: ${leftAt.y}, ${returnedAt.y}`,
    );

    await activePage.keyboard.press("Control+z");
    assert.equal(
      (await editorState(activePage)).text,
      firstDocument(),
      "undo takes back the edit of this document",
    );
    await activePage.locator(".editor-pane .cm-scroller").hover();
    await activePage.mouse.wheel(0, -100_000);
    await activePage.locator(".cm-foldPlaceholder").waitFor({ state: "visible" });
    assert.equal(await line(activePage, "This sentence is in the folded section.").count(), 0);

    await tab(activePage, secondPath).click();
    await line(activePage, "sentence. SECOND").waitFor({ state: "visible" });
    await line(activePage, "sentence. SECOND").click();
    await activePage.keyboard.press("Control+z");
    assert.equal((await editorState(activePage)).text, SECOND, "each tab has its own undo history");
    screenshots.set("undone.png", await activePage.screenshot());

    // The window closes without a question about unsaved changes.
    await saveDocument(activePage, firstPath);
    await saveDocument(activePage, secondPath);
  });
});
