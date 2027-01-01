/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The keyboard returns to the text (e2e)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The author uses the mouse beside the text, in menus, dialogs
 *                  and the outline, and types on. Each letter goes into the
 *                  text at the caret (#347), and a section that the author drags
 *                  in the outline lands between whole sections (#348).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Locator, Page } from "playwright";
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
import { pressKey, typeText, windowOfPage } from "./support/native-dialog";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-keyboard-returns-to-text-e2e-latest");
const TEXT = "# Aa\n\nText aa.\n\n## A1\n\nText a1.\n\n# Bb\n\nText bb.\n\n# Cc\n\nText cc.\n";

interface EditorContent extends HTMLElement {
  cmTile?: { root?: { view?: { state: { doc: { toString(): string } } } } };
}

async function textOf(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const view = document.querySelector<EditorContent>(".main-editor-wrapper .cm-content")?.cmTile
      ?.root?.view;
    if (view === undefined) {
      throw new Error("The pane has no editor view.");
    }
    return view.state.doc.toString();
  });
}

describe("the keyboard after an act with the mouse (#347)", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-keyboard-returns-e2e-", {
      documentName: "sections.md",
      documentContents: TEXT,
      config: { darkMode: false, editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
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

  const rowOf = (editorPage: Page, name: string): Locator =>
    editorPage.locator(`.toc-entry-container[title="${name}"]`);

  /** Waits for the outline of the text, which follows an edit after a pause. */
  async function outlineShows(editorPage: Page, names: string[]): Promise<void> {
    await editorPage.waitForFunction(
      (expected) =>
        Array.from(document.querySelectorAll<HTMLElement>(".toc-entry-container"))
          .map(({ title }) => title)
          .join() === expected,
      names.join(),
    );
  }

  /** Types a letter, and answers with the text; one undo takes the letter out. */
  async function typed(editorPage: Page): Promise<string> {
    const xWindow = await windowOfPage(editorPage);
    await delay(500);
    await typeText(xWindow, "Z");
    await delay(300);
    const text = await textOf(editorPage);
    await pressKey(xWindow, "ctrl+z");
    await delay(300);
    return text;
  }

  it("leaves the letters in the text after menus and dialogs", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const xWindow = await windowOfPage(editorPage);
    await editorPage.locator(".cm-line", { hasText: "Text bb." }).click();
    await pressKey(xWindow, "Home");
    const expected = TEXT.replace("Text bb.", "ZText bb.");

    const tab = editorPage.locator('.editor-pane [role="tab"]').first();
    await tab.click({ button: "right" });
    await pressKey(xWindow, "Escape");
    assert.equal(await typed(editorPage), expected, "the menu of a tab");

    await tab.click();
    assert.equal(await typed(editorPage), expected, "a click on the tab");

    // A button that goes away with the press, such as the last one of a review
    await editorPage.evaluate(() => {
      const button = document.createElement("button");
      button.id = "goes-away";
      button.textContent = "Accept";
      button.style.cssText = "position: fixed; top: 200px; right: 80px; z-index: 1000;";
      button.addEventListener("click", () => button.remove());
      document.body.appendChild(button);
    });
    await editorPage.locator("#goes-away").click();
    assert.equal(await typed(editorPage), expected, "a button that goes away");
  });

  it("gives the keyboard back when a field goes away that had it", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const expected = TEXT.replace("Text bb.", "ZText bb.");
    await editorPage.evaluate(() => {
      const field = document.createElement("input");
      document.body.appendChild(field);
      field.focus();
      setTimeout(() => field.remove(), 200);
    });
    assert.equal(await typed(editorPage), expected);
  });

  it("lands a dragged section between whole sections and types on at the caret", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const xWindow = await windowOfPage(editorPage);
    const outline = editorPage.locator('[data-section="outline"]');
    if ((await outline.getAttribute("data-state")) !== "open") {
      await outline.locator(".chrome-section-trigger").click();
      await rowOf(editorPage, "Cc").waitFor();
    }
    const moved =
      "# Aa\n\nText aa.\n\n## A1\n\nText a1.\n\n# Cc\n\nText cc.\n\n# Bb\n\nZText bb.\n\n";
    await rowOf(editorPage, "Cc").dragTo(rowOf(editorPage, "Aa"));
    assert.equal(await typed(editorPage), moved, "on a section with a subsection");
    await pressKey(xWindow, "ctrl+z");
    await delay(300);
    assert.equal(await textOf(editorPage), TEXT, "one undo takes the move back");
    await outlineShows(editorPage, ["Aa", "A1", "Bb", "Cc"]);

    await rowOf(editorPage, "Cc").dragTo(rowOf(editorPage, "Aa"), {
      targetPosition: { x: 30, y: 2 },
    });
    assert.equal(
      await typed(editorPage),
      "# Cc\n\nText cc.\n\n# Aa\n\nText aa.\n\n## A1\n\nText a1.\n\n# Bb\n\nZText bb.\n\n",
      "above the first",
    );
    await pressKey(xWindow, "ctrl+z");
    await outlineShows(editorPage, ["Aa", "A1", "Bb", "Cc"]);

    const list = editorPage.locator(".outline-entries");
    const { height } = requireInitialized(
      (await list.boundingBox()) ?? undefined,
      "The outline is shown",
    );
    await rowOf(editorPage, "Aa").dragTo(list, { targetPosition: { x: 30, y: height - 5 } });
    assert.equal(
      await typed(editorPage),
      "# Bb\n\nZText bb.\n\n# Cc\n\nText cc.\n\n# Aa\n\nText aa.\n\n## A1\n\nText a1.\n\n",
      "below the last",
    );
    await pressKey(xWindow, "ctrl+z");
    await delay(300);
    assert.equal(await textOf(editorPage), TEXT);
    assert.equal(await editorPage.locator(".toc-drop-above, .toc-drop-below").count(), 0);
    await pressKey(xWindow, "ctrl+s");
    await editorPage.locator('[role="tab"].modified').first().waitFor({ state: "detached" });
  });
});
