/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Assembled-app test of Vim keys in tables and on empty lines
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A jump by line number or search into a drawn table leaves the
 *                  keys with Vim: they act on the row, and :w saves the file and
 *                  writes nothing into the cell (#315). A change of the word on
 *                  an empty line leaves the next paragraph whole (#314).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { readFile, rm, writeFile } from "node:fs/promises";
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

const EDITOR = ".editor-pane .cm-content:visible";

/** The element of an editor, with the CodeMirror view that it carries. */
interface EditorContent extends HTMLElement {
  cmTile?: { root?: { view?: EditorView } };
}

const TEXT = `One two.

The next paragraph.

| name | value |
|------|-------|
| alpha beta | gamma |
| delta | epsilon |

The end.
`;

describe("the keys of Vim", function () {
  let app: RunningApp | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let documentPath = "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-vim-keys-e2e-", {
      documentName: "keys.md",
      documentContents: TEXT,
      config: { editor: { autoSave: "off", inputMode: "vim" } },
    });
    fixtureRoot = fixture.root;
    documentPath = fixture.documentPath;
    app = await attach(fixture.configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(EDITOR, { hasText: "One two." }).waitFor({ timeout: this.timeout() });
  });

  after(async function () {
    await shutdown(app?.browser, app?.appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-vim-keys-e2e-latest"),
      fixtureRoot,
      app?.getOutput() ?? "",
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    assertCleanExit(app?.getOutput() ?? "");
  });

  /** Types keys one at a time where the keyboard is. */
  async function type(editorPage: Page, ...keys: string[]): Promise<void> {
    for (const key of keys) {
      if (key.startsWith("<")) {
        await editorPage.keyboard.press(key.slice(1, -1));
      } else {
        await editorPage.keyboard.type(key, { delay: 20 });
      }
    }
  }

  /** Saves with :w and waits until the file holds the text. */
  async function savesAs(editorPage: Page, text: string): Promise<void> {
    await type(editorPage, ":w", "<Enter>");
    const deadline = Date.now() + 15_000;
    let written = "";
    while (written !== text && Date.now() < deadline) {
      await delay(50);
      written = await readFile(documentPath, "utf8");
    }
    assert.equal(written, text);
  }

  it("runs the keys after a jump into a table on its text", async function () {
    const editorPage = requireInitialized(page, "editor page");
    await editorPage.locator(EDITOR).getByText("One two.").click();
    await type(editorPage, "<Escape>", ":7", "<Enter>", "dw");
    await savesAs(editorPage, TEXT.replace("alpha beta", "beta"));
    await type(editorPage, "/eps", "<Enter>", "cwzeta", "<Escape>");
    await savesAs(editorPage, TEXT.replace("alpha beta", "beta").replace("epsilon", "zeta"));
    await type(editorPage, "kdd");
    await savesAs(
      editorPage,
      TEXT.replace("| alpha beta | gamma |\n", "").replace("epsilon", "zeta"),
    );
    await type(editorPage, "uuu");
    await savesAs(editorPage, TEXT);
  });

  it("draws the cursor on the letter under it", async function () {
    const editorPage = requireInitialized(page, "editor page");
    await type(editorPage, "<Escape>", "/silon", "<Enter>");
    const places = await editorPage.waitForFunction(() => {
      const cursor = document.querySelector(".editor-pane .cm-vimCursorLayer .cm-fat-cursor");
      const cell = [...document.querySelectorAll(".editor-pane td .cm-pipe-table-cell")].find(
        ({ textContent }) => textContent === "epsilon",
      );
      const text = cell?.firstChild;
      if (cursor?.textContent !== "s" || text == null) {
        return undefined;
      }
      const letter = document.createRange();
      letter.setStart(text, 2);
      letter.setEnd(text, 3);
      return {
        cursor: Math.round(cursor.getBoundingClientRect().left),
        letter: Math.round(letter.getBoundingClientRect().left),
      };
    });
    const { cursor, letter } = (await places.jsonValue()) ?? {};
    assert.equal(cursor, letter);
  });

  it("has Vim in a cell that a click opens", async function () {
    const editorPage = requireInitialized(page, "editor page");
    await editorPage.locator(".editor-pane td:visible", { hasText: "delta" }).click();
    await type(editorPage, "0iZ", "<Escape>");
    await savesAs(editorPage, TEXT.replace("delta", "Zdelta"));
    await type(editorPage, "u");
    await savesAs(editorPage, TEXT);
  });

  it("changes an empty line and not the paragraph after it", async function () {
    const editorPage = requireInitialized(page, "editor page");
    await type(editorPage, ":2", "<Enter>", "cwNew.", "<Escape>");
    await savesAs(editorPage, TEXT.replace("two.\n\n", "two.\nNew.\n"));
    await type(editorPage, "u");
    await type(editorPage, ":2", "<Enter>", "diw");
    await savesAs(editorPage, TEXT);
  });
});
