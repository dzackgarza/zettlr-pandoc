/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Assembled-app test of "Go back" after a jump
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     After a jump inside a document or to another one, "Go back"
 *                  returns to the line that the author left, as the jump list
 *                  of Vim does (#312), also when lines were added above it.
 *                  Without an earlier place nothing changes.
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

const LINES = 200;

function documentText(title: string, line50: string): string {
  const lines = Array.from({ length: LINES }, (_, index) =>
    index === 49 ? line50 : `Line ${index + 1} of ${title}.`,
  );
  return `${lines.join("\n")}\n`;
}

describe("going back to the place that a jump left", function () {
  let app: RunningApp | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let second = "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-go-back-to-place-e2e-", {
      documentName: "genus.md",
      documentContents: documentText("genus", "The rank is in [[rank]]"),
      // Unsaved text would ask at the end.
      config: { editor: { autoSave: "immediately" } },
    });
    fixtureRoot = fixture.root;
    second = path.join(path.dirname(fixture.documentPath), "rank.md");
    await writeFile(second, documentText("rank", "The middle of the note."), "utf8");
    app = await attach(fixture.configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, this.timeout());
    await page
      .locator(EDITOR, { hasText: "Line 1 of genus." })
      .waitFor({ timeout: this.timeout() });
  });

  after(async function () {
    await shutdown(app?.browser, app?.appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-go-back-to-place-e2e-latest"),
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

  /** Waits until the caret of the shown document is on the line with this text. */
  async function caretOn(editorPage: Page, text: string): Promise<void> {
    const deadline = Date.now() + 15_000;
    let line = "";
    while (line !== text && Date.now() < deadline) {
      await delay(50);
      line = await editorPage.locator(EDITOR).evaluate((content: EditorContent) => {
        const state = content.cmTile?.root?.view?.state;
        return state === undefined ? "" : state.doc.lineAt(state.selection.main.head).text;
      });
    }
    assert.equal(line, text);
  }

  async function goToLine(editorPage: Page, line: number): Promise<void> {
    await editorPage.keyboard.press("ControlOrMeta+Alt+g");
    const field = editorPage.locator(".cm-goto-line input");
    await field.waitFor({ state: "visible" });
    await field.fill(String(line));
    await field.press("Enter");
    await field.waitFor({ state: "detached" });
  }

  const back = async (editorPage: Page): Promise<void> => {
    await editorPage.keyboard.press("ControlOrMeta+Alt+-");
  };
  const forward = async (editorPage: Page): Promise<void> => {
    await editorPage.keyboard.press("ControlOrMeta+Shift+-");
  };

  it("changes nothing before the first jump", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await editorPage.locator(".cm-line", { hasText: "Line 3 of genus." }).click();
    // Only the place counts: the rest of the status bar follows other work, such
    // as the update of Flowmark that each start begins.
    const place = editorPage.locator('#main-statusbar [data-statusbar-item="cursor"]');
    const before = await place.innerText();
    assert.match(before, /^Ln 3, /);
    await back(editorPage);
    await delay(1_000);
    assert.equal(await place.innerText(), before);
    await caretOn(editorPage, "Line 3 of genus.");
  });

  it("returns through Go to line and a followed link, and forward again", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await goToLine(editorPage, 50);
    await caretOn(editorPage, "The rank is in [[rank]]");
    // The end of the line is the end of the link.
    await editorPage.keyboard.press("End");
    await editorPage.keyboard.press("ArrowLeft");
    await editorPage.keyboard.press("ArrowLeft");
    await editorPage.keyboard.press("ArrowLeft");
    await editorPage.keyboard.press("F12");
    await editorPage.locator(EDITOR, { hasText: "of rank." }).waitFor({ timeout: 15_000 });
    await goToLine(editorPage, 120);
    await caretOn(editorPage, "Line 120 of rank.");

    await back(editorPage);
    await caretOn(editorPage, "Line 1 of rank.");
    await back(editorPage);
    await caretOn(editorPage, "The rank is in [[rank]]");
    await back(editorPage);
    await caretOn(editorPage, "Line 3 of genus.");
    screenshots.set("back.png", await editorPage.screenshot());

    await forward(editorPage);
    await caretOn(editorPage, "The rank is in [[rank]]");
    await forward(editorPage);
    await caretOn(editorPage, "Line 1 of rank.");
    await forward(editorPage);
    await caretOn(editorPage, "Line 120 of rank.");
  });

  it("finds the line again after lines were added above it", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await goToLine(editorPage, 2);
    await caretOn(editorPage, "Line 2 of rank.");
    await editorPage.keyboard.press("End");
    await editorPage.keyboard.press("Enter");
    await editorPage.keyboard.type("Two new");
    await editorPage.keyboard.press("Enter");
    await editorPage.keyboard.type("lines.");
    await back(editorPage);
    await caretOn(editorPage, "Line 120 of rank.");

    // The application asks about text that is not saved yet when it quits.
    const deadline = Date.now() + 15_000;
    while (!(await readFile(second, "utf8")).includes("lines.")) {
      assert.ok(Date.now() < deadline, "the new lines are saved");
      await delay(100);
    }
  });
});
