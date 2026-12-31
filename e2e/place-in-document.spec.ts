/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The place of the author and the keyboard E2E
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The author works in the middle of a long document. A click
 *                  on the scrollbar, on the tab in use or beside the text
 *                  leaves the keyboard in the text (#274). A split, a close and reopen, and a
 *                  restart show the document where the author was (#282). A
 *                  close of unsaved text asks one time, also after a split
 *                  (#285).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { EditorView } from "@codemirror/view";
import type { Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  delay,
  findEditorPage,
  preserveArtifacts,
  type RunningApp,
  requireInitialized,
  shutdown,
} from "./support/electron-app";
import { nativeDialog, nativeDialogs, pressKey } from "./support/native-dialog";

const LINES = 400;
const PLACE = "Sentence 250 is about lattices.";
const PROMPT_TITLE = "Unsaved changes";
const DOCUMENT = Array.from({ length: LINES }, (_, i) => `Sentence ${i + 1} is about lattices.`)
  .join("\n\n")
  .concat("\n");

type EditorContentElement = HTMLElement & { cmTile?: { root: { view: EditorView } } };

interface PaneState {
  text: string;
  /** The text of the line that has the caret. */
  caretLine: string;
  /** Whether the pane shows that line. */
  caretInView: boolean;
  hasFocus: boolean;
}

function paneStates(page: Page): Promise<PaneState[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<EditorContentElement>(".editor-pane .cm-content")).map(
      (content) => {
        const view = content.cmTile?.root.view;
        if (view === undefined) throw new Error("No CodeMirror view is mounted");
        const { head } = view.state.selection.main;
        const caret = view.coordsAtPos(head);
        const viewport = view.scrollDOM.getBoundingClientRect();
        return {
          text: view.state.doc.toString(),
          caretLine: view.state.doc.lineAt(head).text,
          caretInView:
            caret !== null && caret.top >= viewport.top && caret.bottom <= viewport.bottom,
          hasFocus: view.hasFocus,
        };
      },
    ),
  );
}

async function clickMenuItem(page: Page, item: string): Promise<void> {
  await page.evaluate((payload) => {
    window.ipc.send("menu-provider", { command: "click-menu-item", payload });
  }, item);
}

describe("the place of the author in a long document", function () {
  let app: RunningApp | undefined;
  let page: Page | undefined;
  let configDirectory = "";
  let fixtureRoot: string | undefined;
  let output = "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  /** Starts the application with the profile of the fixture. */
  async function start(timeout: number): Promise<Page> {
    app = await attach(configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, timeout);
    await page.locator(".editor-pane .cm-content").waitFor({ state: "visible", timeout });
    return page;
  }

  before(async function () {
    const fixture = await createFixture("zettlr-place-in-document-e2e-", {
      documentName: "long.md",
      documentContents: DOCUMENT,
      config: { editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    configDirectory = fixture.configDirectory;
    const editorPage = await start(this.timeout());
    // The author scrolls to the place and clicks there.
    await editorPage.evaluate(
      ({ position }) => {
        const content = document.querySelector<EditorContentElement>(".editor-pane .cm-content");
        const view = content?.cmTile?.root.view;
        if (view === undefined) throw new Error("No CodeMirror view is mounted");
        view.scrollDOM.scrollTop = view.lineBlockAt(position).top - 200;
      },
      { position: DOCUMENT.indexOf(PLACE) },
    );
    await editorPage.locator(".cm-line", { hasText: PLACE }).click();
  });

  after(async function () {
    await shutdown(app?.browser, app?.appProcess);
    output += app?.getOutput() ?? "";
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-place-in-document-e2e-latest"),
      fixtureRoot,
      output,
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    assertCleanExit(output);
  });

  it("keeps the keyboard in the text after a click on the tab in use and on the scrollbar", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await editorPage.locator('.editor-pane [role="tab"].active .filename').click();
    await editorPage.keyboard.type("T");
    const point = await editorPage.evaluate(() => {
      const scroller = document.querySelector(".editor-pane .cm-scroller");
      if (scroller === null) throw new Error("The pane has no editor");
      const { right, top } = scroller.getBoundingClientRect();
      return { x: right - 4, y: top + scroller.clientHeight / 2 };
    });
    await editorPage.mouse.click(point.x, point.y);
    // The page moves for a moment after the press. An author types after that.
    await editorPage.evaluate(async () => {
      const scroller = document.querySelector(".editor-pane .cm-scroller");
      if (scroller === null) throw new Error("The pane has no editor");
      for (let still = 0, top = scroller.scrollTop; still < 10; ) {
        await new Promise(requestAnimationFrame);
        still = scroller.scrollTop === top ? still + 1 : 0;
        top = scroller.scrollTop;
      }
    });
    await editorPage.keyboard.type("S");
    const [state] = await paneStates(editorPage);
    assert.ok(state.hasFocus, "the text has the keyboard");
    assert.ok(state.caretLine.includes("TS"), `both letters are in the text: ${state.caretLine}`);

    await editorPage.keyboard.press("ControlOrMeta+z");
    assert.equal((await paneStates(editorPage))[0].text, DOCUMENT, "the undo takes them back");
  });

  it("keeps the keyboard in the text after a press beside it", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const [before] = await paneStates(editorPage);
    const { gutter, margin } = await editorPage.evaluate(() => {
      const content = document.querySelector<EditorContentElement>(".editor-pane .cm-content");
      const view = content?.cmTile?.root.view;
      const gutters = view?.scrollDOM.querySelector(".cm-gutters")?.getBoundingClientRect();
      const line = view?.coordsAtPos(view.state.selection.main.head);
      if (content === null || gutters === undefined || line === undefined || line === null) {
        throw new Error("The pane has no text with a caret");
      }
      return {
        gutter: { x: gutters.left + 4, y: line.top - 60 },
        margin: { x: content.getBoundingClientRect().right + 10, y: (line.top + line.bottom) / 2 },
      };
    });
    await editorPage.mouse.click(gutter.x, gutter.y);
    const [afterGutter] = await paneStates(editorPage);
    assert.ok(afterGutter.hasFocus, "the text has the keyboard after a press on the gutter");
    assert.equal(afterGutter.caretLine, before.caretLine);

    // The empty margin at the right of a line gives the caret to the line.
    await editorPage.mouse.click(margin.x, margin.y);
    await editorPage.keyboard.type("M");
    const [afterMargin] = await paneStates(editorPage);
    assert.equal(afterMargin.caretLine, `${before.caretLine}M`);
    await editorPage.keyboard.press("ControlOrMeta+z");
    assert.equal((await paneStates(editorPage))[0].text, DOCUMENT);
  });

  it("shows the document at the same place in the pane of a split", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await clickMenuItem(editorPage, "menu.split_right");
    await editorPage.locator(".editor-pane").nth(1).waitFor({ timeout: 15_000 });
    await delay(1_000);
    const states = await paneStates(editorPage);
    screenshots.set("split.png", await editorPage.screenshot());
    assert.equal(states.length, 2);
    for (const state of states) {
      assert.equal(state.caretLine, PLACE);
      assert.ok(state.caretInView, "the pane shows the place of the author");
    }
    assert.deepEqual(
      states.map((state) => state.hasFocus).sort(),
      [false, true],
      "one pane has the keyboard",
    );

    // The close of the only tab of a pane closes the pane.
    await clickMenuItem(editorPage, "menu.tab_close");
    await editorPage.locator(".editor-pane").nth(1).waitFor({ state: "detached", timeout: 15_000 });
    assert.equal((await paneStates(editorPage))[0].caretLine, PLACE);
  });

  it("asks one time about unsaved text, and opens the closed document at the same place", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await editorPage.locator(".cm-line", { hasText: PLACE }).click();
    await editorPage.keyboard.type("x");
    await editorPage
      .locator('.editor-pane [role="tab"].modified')
      .waitFor({ state: "visible", timeout: 15_000 });
    await clickMenuItem(editorPage, "menu.tab_close");
    const prompt = await nativeDialog(PROMPT_TITLE, 30_000);
    await pressKey(prompt, "Tab");
    await pressKey(prompt, "space");
    assert.deepEqual(await nativeDialogs(PROMPT_TITLE, 2_000), [], "one close asks one time");
    await editorPage.locator(".editor-pane .cm-content").waitFor({ state: "detached" });

    await clickMenuItem(editorPage, "menu.tab_reopen_closed");
    await editorPage.locator(".cm-line", { hasText: PLACE }).waitFor({ timeout: 15_000 });
    const [state] = await paneStates(editorPage);
    screenshots.set("reopened.png", await editorPage.screenshot());
    assert.equal(state.text, DOCUMENT);
    assert.equal(state.caretLine, PLACE);
    assert.ok(state.caretInView, "the pane shows the place of the author");
  });

  it("opens the document at the same place after a restart", async function () {
    await shutdown(app?.browser, app?.appProcess);
    output += app?.getOutput() ?? "";
    const editorPage = await start(this.timeout());
    await editorPage.locator(".cm-line", { hasText: PLACE }).waitFor({ timeout: 15_000 });
    const [state] = await paneStates(editorPage);
    screenshots.set("restarted.png", await editorPage.screenshot());
    assert.equal(state.caretLine, PLACE);
    assert.ok(state.caretInView, "the pane shows the place of the author");
  });
});
