/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Letters typed right after a switch (e2e)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The author presses the key of another tab or of a panel and
 *                  types on, with the keys of the X server. Each letter goes to
 *                  the new document or to the field of the panel, in its order,
 *                  as in Vim; none goes to the document left behind (#297).
 *                  After a followed link they go to the document that it opens,
 *                  not to the search that the link starts, and from the
 *                  search field to the document that the author turns to (#306).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { type ChildProcess, execFile } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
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
import { pressKey, windowOfPage } from "./support/native-dialog";

const run = promisify(execFile);
const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-typed-letters-after-switch-e2e-latest");
const FIRST = "\n\nThe first document.\n";
/** Long enough that its load takes longer than the first letters. */
const SECOND = `\n\n${"A line of the long second document about even lattices.\n\n".repeat(30_000)}`;

interface EditorContent extends HTMLElement {
  cmTile?: { root?: { view?: { state: { doc: { line(n: number): { text: string } } } } } };
}

/** The first line of the document that the pane shows. */
async function firstLine(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const view = document.querySelector<EditorContent>(".main-editor-wrapper .cm-content")?.cmTile
      ?.root?.view;
    if (view === undefined) {
      throw new Error("The pane has no editor view.");
    }
    return view.state.doc.line(1).text;
  });
}

/** Puts the caret on the first line of the document that the pane shows. */
async function clickFirstLine(page: Page): Promise<void> {
  await page.locator(".main-editor-wrapper .cm-line").first().click();
}

/** Waits until the first line has a text, and answers with the last one read. */
async function firstLineBecomes(page: Page, text: string): Promise<string> {
  let line = await firstLine(page);
  for (let turn = 0; turn < 100 && line !== text; turn++) {
    await delay(100);
    line = await firstLine(page);
  }
  return line;
}

/** Presses a key and types on in one run of xdotool, with no pause for the app. */
async function pressAndType(window: string, key: string, text: string): Promise<void> {
  await run("xdotool", [
    ...["windowfocus", "--sync", window, "key", "--clearmodifiers", key],
    ...["type", "--delay", "15", text],
  ]);
}

describe("letters typed right after a switch (#297)", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-typed-letters-e2e-", {
      documentName: "first.md",
      documentContents: FIRST,
      config: { darkMode: false, editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    const second = path.join(path.dirname(fixture.documentPath), "second.md");
    await writeFile(second, SECOND, "utf8");
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
    await page.evaluate(async (documentPath) => {
      const windowId = new URLSearchParams(location.search).get("window_id");
      if (windowId === null) {
        throw new Error("The main window carries no window_id");
      }
      await window.ipc.invoke("documents-provider", {
        command: "open-file",
        payload: { path: documentPath, windowId, newTab: true },
      });
    }, second);
    await page.locator('.editor-pane [role="tab"]').nth(1).waitFor();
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

  it("writes each letter into the document of the new tab", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const xWindow = await windowOfPage(editorPage);
    await clickFirstLine(editorPage);
    // The second tab is shown: the first switch goes to the first one.
    for (const text of ["aa0", "bb1", "cc2", "dd3", "ee4", "ff5"]) {
      await pressAndType(xWindow, "ctrl+Tab", text);
    }
    const lines = [await firstLineBecomes(editorPage, "bb1dd3ff5")];
    await pressKey(xWindow, "ctrl+Tab");
    lines.push(await firstLineBecomes(editorPage, "aa0cc2ee4"));
    screenshots.set("after-switches.png", await editorPage.screenshot());
    assert.deepEqual(lines, ["bb1dd3ff5", "aa0cc2ee4"]);
  });

  it("writes each letter into the field of the panel that the key opens", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const xWindow = await windowOfPage(editorPage);
    const before = await firstLine(editorPage);
    for (const key of ["ctrl+p", "ctrl+shift+p", "ctrl+shift+f"]) {
      await clickFirstLine(editorPage);
      await pressAndType(xWindow, key, "abcdefgh");
      await delay(1000);
      const field = await editorPage.evaluate(() => {
        const active = document.activeElement;
        return active instanceof HTMLInputElement ? active.value : null;
      });
      assert.equal(field, "abcdefgh", key);
      await pressKey(xWindow, "Escape");
      await delay(500);
      assert.equal(await firstLine(editorPage), before, key);
    }
  });

  it("saves each document on Ctrl+S right after a switch", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const xWindow = await windowOfPage(editorPage);
    await clickFirstLine(editorPage);
    await pressKey(xWindow, "ctrl+s");
    await pressKey(xWindow, "ctrl+Tab");
    await pressKey(xWindow, "ctrl+s");
    await editorPage.locator('[role="tab"].modified').first().waitFor({ state: "detached" });
  });

  it("writes the letters after a followed link into the document that it opens", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const xWindow = await windowOfPage(editorPage);
    const query = editorPage.locator("#navigation-sidebar input").first();
    // The second document is shown again: the first one is behind its link.
    if ((await firstLine(editorPage)) === "aa0cc2ee4") {
      await pressKey(xWindow, "ctrl+Tab");
    }
    await firstLineBecomes(editorPage, "bb1dd3ff5");
    await clickFirstLine(editorPage);
    await run("xdotool", ["type", "--delay", "15", " #lattice [[first]]"]);
    await firstLineBecomes(editorPage, "bb1dd3ff5 #lattice [[first]]");
    await pressKey(xWindow, "Left");
    await pressKey(xWindow, "Left");
    await pressKey(xWindow, "Left");
    await pressAndType(xWindow, "F12", "gg6");
    assert.equal(await firstLineBecomes(editorPage, "aa0cc2ee4gg6"), "aa0cc2ee4gg6");
    assert.equal(await query.inputValue(), "first");
    // Both documents are saved, so that the application asks nothing at the end.
    await pressKey(xWindow, "ctrl+s");
    await pressKey(xWindow, "ctrl+Tab");
    await pressKey(xWindow, "ctrl+s");
    await editorPage.locator('[role="tab"].modified').first().waitFor({ state: "detached" });
  });

  it("leads from the search field to the document that the author turns to", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const xWindow = await windowOfPage(editorPage);
    const query = editorPage.locator("#navigation-sidebar input").first();
    const lineGets = async (text: string): Promise<boolean> => {
      for (let turn = 0; turn < 100; turn++) {
        if ((await firstLine(editorPage)).includes(text)) {
          return true;
        }
        await delay(100);
      }
      return false;
    };
    const search = async (): Promise<void> => {
      await pressKey(xWindow, "ctrl+shift+f");
      await pressAndType(xWindow, "ctrl+a", "query");
    };
    // Each act begins in the search field. The caret of both documents is on
    // their first line, where the letters after the act must be.
    const acts: Array<[key: string, typed: string]> = [
      ["ctrl+Tab", "hh1"],
      ["ctrl+Tab", "hh2"],
      ["Escape", "hh3"],
      ["ctrl+alt+minus", "hh4"],
    ];
    for (const [key, typed] of acts) {
      await search();
      await pressAndType(xWindow, key, typed);
      assert.ok(await lineGets(typed), `${key}: ${typed} is in the document`);
      assert.equal(await query.inputValue(), "query", key);
    }
    await search();
    await pressAndType(xWindow, "ctrl+shift+p", "first.md");
    await delay(1000);
    await pressAndType(xWindow, "Return", "hh5");
    assert.ok(await lineGets("hh5"), "Go to file: hh5 is in the document");
    assert.equal(await query.inputValue(), "query", "Go to file");
    await search();
    await pressAndType(xWindow, "ctrl+alt+g", "1");
    await pressAndType(xWindow, "Return", "hh6");
    assert.ok(await lineGets("hh6"), "Go to line: hh6 is in the document");
    assert.equal(await query.inputValue(), "query", "Go to line");
    await pressKey(xWindow, "ctrl+s");
    await pressKey(xWindow, "ctrl+Tab");
    await pressKey(xWindow, "ctrl+s");
    await editorPage.locator('[role="tab"].modified').first().waitFor({ state: "detached" });
  });
});
