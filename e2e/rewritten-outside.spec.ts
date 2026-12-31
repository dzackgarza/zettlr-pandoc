/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Assembled-app test of a file that a program writes in parts
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Another program empties the file of an open document and
 *                  writes its new text a moment later, as a redirection of a
 *                  shell and an editor without a temporary file do. The page
 *                  shows the text before or the text after, never an empty
 *                  page or a part (#311). A file that stays empty replaces no
 *                  document.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { open, rm, writeFile } from "node:fs/promises";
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

const CHANGED_BAR = '.editor-pane .disk-state-bar[data-disk-state="changed"]';
/** Longer than one read of a file, so that a reader can meet a part of it. */
const LINES = 6_000;

function documentText(version: string): string {
  const lines = Array.from({ length: LINES }, (_, index) => `Line ${index + 1} of the ${version}.`);
  return `# Lattices\n\n${lines.join("\n\n")}\n`;
}

/** Writes the file in place: empties it, waits, and writes each half. */
async function writeInParts(filePath: string, text: string, pause: number): Promise<void> {
  const file = await open(filePath, "w");
  try {
    await delay(pause);
    const half = Math.floor(text.length / 2);
    await file.write(text.slice(0, half));
    await delay(pause);
    await file.write(text.slice(half));
  } finally {
    await file.close();
  }
}

describe("a file that another program writes in parts", function () {
  let app: RunningApp | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();
  let documentPath = "";
  let shown = documentText("first text");

  before(async function () {
    const fixture = await createFixture("zettlr-rewritten-outside-e2e-", {
      documentName: "genus.md",
      documentContents: shown,
      config: { editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    documentPath = fixture.documentPath;
    app = await attach(fixture.configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(EDITOR, { hasText: "Line 1 of" }).waitFor({ timeout: this.timeout() });
  });

  after(async function () {
    await shutdown(app?.browser, app?.appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-rewritten-outside-e2e-latest"),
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

  /** The text of the document in the editor. */
  async function editorText(editorPage: Page): Promise<string> {
    return await editorPage.locator(EDITOR).evaluate((content: EditorContent) => {
      return content.cmTile?.root?.view?.state.doc.toString() ?? "";
    });
  }

  /** Waits for `text`, and accepts only the text before it until then. */
  async function editorTakes(editorPage: Page, text: string): Promise<void> {
    const deadline = Date.now() + 30_000;
    let now = await editorText(editorPage);
    while (now !== text) {
      assert.ok(now === shown, `the editor shows a whole text, not ${now.length} characters`);
      assert.ok(Date.now() < deadline, "the editor loads the text that the program wrote");
      await delay(20);
      now = await editorText(editorPage);
    }
    shown = text;
    // No later event of the same write takes the text away again.
    await delay(1_000);
    assert.equal(await editorText(editorPage), text);
    assert.equal(
      await editorPage.locator(CHANGED_BAR).count(),
      0,
      "the text is the one of the file",
    );
  }

  for (const pause of [0, 5, 20, 60, 100, 180]) {
    it(`shows the whole text of a program that waits ${pause} ms between the parts`, async function () {
      const editorPage = requireInitialized(page, "The editor page must be initialized");
      const text = documentText(`text after ${pause} ms`);
      await Promise.all([writeInParts(documentPath, text, pause), editorTakes(editorPage, text)]);
    });
  }

  it("keeps the document when the file stays empty, and takes the text that follows", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await writeFile(documentPath, "", "utf8");
    await editorPage.locator(CHANGED_BAR).waitFor({ state: "visible", timeout: 30_000 });
    screenshots.set("empty-file.png", await editorPage.screenshot());
    assert.equal(await editorText(editorPage), shown);

    const text = documentText("text of a slow program");
    await writeFile(documentPath, text, "utf8");
    await editorPage.locator(CHANGED_BAR).waitFor({ state: "detached", timeout: 30_000 });
    await editorTakes(editorPage, text);
  });
});
