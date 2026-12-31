/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Save of a document whose file changed outside E2E
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The author has unsaved text, and another program writes
 *                  the file. The pane says so. File → Save, the item of
 *                  Ctrl+S, does not replace the text of the other program:
 *                  the author decides between their text and the file (#273).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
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

const CONTENTS = "# Genus\n\nTwo lattices in one genus are isometric over each localization.\n";
const EDITOR = ".editor-pane .cm-content";
const CHANGED_BAR = '.editor-pane .disk-state-bar[data-disk-state="changed"]';
const ERROR_TOAST = "#zettlr-toast-container .zettlr-toast.error";

/** File → Save: the menu item that Ctrl+S runs. */
async function save(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.ipc.send("menu-provider", { command: "click-menu-item", payload: "menu.save" });
  });
}

/** Waits until the file has the text that a save or a program writes into it. */
async function fileHolds(filePath: string, text: string): Promise<boolean> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if ((await readFile(filePath, "utf8")).includes(text)) {
      return true;
    }
    await delay(100);
  }
  return false;
}

describe("a save of a document whose file another program changed", function () {
  let app: RunningApp | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let documentPath = "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-changed-on-disk-save-e2e-", {
      documentName: "genus.md",
      documentContents: CONTENTS,
      config: { editor: { autoSave: "off" } },
    });
    fixtureRoot = fixture.root;
    documentPath = fixture.documentPath;
    app = await attach(fixture.configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(EDITOR).waitFor({ state: "visible", timeout: this.timeout() });
  });

  after(async function () {
    await shutdown(app?.browser, app?.appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-changed-on-disk-save-e2e-latest"),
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

  /**
   * The author types `sentence` at the end, another program writes `other`,
   * and the author saves. The file still has the text of the other program.
   */
  async function saveAfterChangeOutside(sentence: string, other: string): Promise<Page> {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    await editorPage.locator(EDITOR).click();
    await editorPage.keyboard.press("ControlOrMeta+End");
    await editorPage.keyboard.type(sentence);
    await editorPage.locator(EDITOR, { hasText: sentence }).waitFor({ timeout: 10_000 });

    await writeFile(documentPath, other, "utf8");
    await editorPage.locator(CHANGED_BAR).waitFor({ state: "visible", timeout: 30_000 });
    await save(editorPage);
    await editorPage.locator(ERROR_TOAST).first().waitFor({ state: "visible", timeout: 15_000 });
    await delay(1_000);
    assert.equal(await readFile(documentPath, "utf8"), other, "the save replaced nothing");
    assert.equal(
      await editorPage.locator(EDITOR, { hasText: sentence }).count(),
      1,
      "the editor keeps the text of the author",
    );
    return editorPage;
  }

  it("keeps the change until the author says Overwrite", async function () {
    const sentence = "The class number is one.";
    const editorPage = await saveAfterChangeOutside(
      sentence,
      `${CONTENTS}\nA line of the other program.\n`,
    );
    screenshots.set("save-refused.png", await editorPage.screenshot());

    await editorPage.locator(CHANGED_BAR).getByRole("button", { name: "Overwrite" }).click();
    assert.ok(await fileHolds(documentPath, sentence), "the file has the text of the author");
    await editorPage.locator(CHANGED_BAR).waitFor({ state: "detached", timeout: 15_000 });
  });

  it("takes the change when the author says Load from disk", async function () {
    const sentence = "A sentence that the author gives up.";
    const other = `${CONTENTS}\nThe second change of the other program.\n`;
    const editorPage = await saveAfterChangeOutside(sentence, other);

    await editorPage.locator(CHANGED_BAR).getByRole("button", { name: "Load from disk" }).click();
    await editorPage
      .locator(EDITOR, { hasText: "The second change of the other program." })
      .waitFor({ timeout: 15_000 });
    assert.equal(await editorPage.locator(EDITOR, { hasText: sentence }).count(), 0);
    await editorPage.locator(CHANGED_BAR).waitFor({ state: "detached", timeout: 15_000 });
    assert.equal(await readFile(documentPath, "utf8"), other);
  });
});
