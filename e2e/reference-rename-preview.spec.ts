/**
 * Assembled-app proof that a reference rename shows its edits before it
 * changes a document (#6).
 *
 * The author types a new key into the id of a heading and moves the caret
 * off it. The editor offers the rename across the workspace with a button,
 * which takes no key (#340); when the author takes the offer, the window
 * shows the shared preview of a workspace edit: each document that the rename
 * changes, with each changed line before and after, and the old and the new
 * key. The label itself has the key that the author typed, and no row. No document changes until the author
 * applies. Cancel leaves the key that the author typed and changes no other
 * document. Apply rewrites each use: a closed document on disk, the open
 * document in its buffer (unsaved), with Undo in the message. One undo in the
 * editor takes the rename back in all of them (#339).
 */

import { strict as assert } from "node:assert";
import { type ChildProcess } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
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
import { saveDocument } from "./support/save-document";
import { PREVIEW, previewRows, textOnceItIs } from "./support/workspace-edit-preview";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-reference-rename-preview-e2e-latest");
const OFFER = ".cm-editor .reference-rename-offer";

/** The offer to rename a label to `newKey`. Each edited label has its own. */
const offerOf = (page: Page, newKey: string): Locator =>
  page.locator(`${OFFER}[title*='to "${newKey}"']`);

const DEFINITIONS = "# Intro {#sec:intro}\n\n# Method {#sec:method}\n\nText.\n";
const USES = "See @sec:intro and @sec:method for details.\n";

/** The text of the active editor. */
async function editorText(page: Page): Promise<string> {
  return await page.locator(".cm-content").evaluate((content) => {
    const text = (
      content as HTMLElement & {
        cmTile?: { root?: { view?: { state?: { doc?: { toString(): string } } } } };
      }
    ).cmTile?.root?.view?.state?.doc?.toString();
    if (text === undefined) {
      throw new Error("Could not read the active CodeMirror document state");
    }
    return text;
  });
}

/** The text of the active editor once it is `expected`, or its text after ten seconds. */
async function editorTextOnceItIs(page: Page, expected: string): Promise<string> {
  const deadline = Date.now() + 10_000;
  let text = await editorText(page);
  while (Date.now() < deadline && text !== expected) {
    await delay(100);
    text = await editorText(page);
  }
  return text;
}

/**
 * Types `suffix` at the end of the key of the id on `line` (from 1) and moves
 * the caret to the next line, as an author does; the editor then offers the
 * rename.
 */
async function extendKeyOnLine(page: Page, line: number, suffix: string): Promise<void> {
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+Home");
  for (let step = 1; step < line; step++) {
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type(suffix);
  await page.keyboard.press("ArrowDown");
}

describe("assembled app: a reference rename shows its edits before it changes a document (#6)", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let definitionsPath = "";
  let usesPath = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-reference-rename-preview-e2e-", {
      documentName: "a.md",
      documentContents: DEFINITIONS,
      config: { darkMode: false },
    });
    fixtureRoot = fixture.root;
    definitionsPath = fixture.documentPath;
    usesPath = path.join(path.dirname(definitionsPath), "b.md");
    await writeFile(usesPath, USES, "utf8");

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

  it("gives every key after the edit to the document (#340)", async function () {
    const activePage = requireInitialized(page, "The editor window must be open");
    await extendKeyOnLine(activePage, 1, "x");
    await offerOf(activePage, "sec:introx").waitFor({ state: "visible", timeout: 30_000 });
    await activePage.keyboard.type("The next sentence. ");
    await activePage.keyboard.press("Enter");
    await activePage.keyboard.press("Enter");

    const typed = DEFINITIONS.replace("{#sec:intro}\n", "{#sec:introx}\nThe next sentence. \n\n");
    assert.equal(await editorTextOnceItIs(activePage, typed), typed);
    assert.equal(await activePage.locator(PREVIEW).count(), 0);

    for (let step = 0; step < 40 && (await editorText(activePage)) !== DEFINITIONS; step++) {
      await activePage.keyboard.press("Control+z");
    }
    assert.equal(await editorText(activePage), DEFINITIONS);
    await offerOf(activePage, "sec:introx").waitFor({ state: "detached", timeout: 10_000 });
  });

  it("previews each use and leaves the typed key on Cancel", async function () {
    const activePage = requireInitialized(page, "The editor window must be open");
    await extendKeyOnLine(activePage, 1, "duction");
    const offer = offerOf(activePage, "sec:introduction");
    await offer.waitFor({ state: "visible", timeout: 30_000 });
    await offer.click();

    const preview = activePage.locator(PREVIEW);
    await preview.waitFor({ state: "visible", timeout: 30_000 });
    screenshots.set("reference-rename-preview-light.png", await activePage.screenshot());
    assert.equal(await preview.locator("[data-rename-old-key]").innerText(), "sec:intro");
    assert.equal(await preview.locator("[data-rename-new-key]").innerText(), "sec:introduction");
    assert.deepEqual(await previewRows(activePage), [
      {
        documentPath: usesPath,
        changes: [
          {
            before: USES.trimEnd(),
            after: "See @sec:introduction and @sec:method for details.",
          },
        ],
      },
    ]);

    // The preview stays until the author decides; nothing changed yet.
    await delay(1000);
    assert.equal(await readFile(usesPath, "utf8"), USES);

    await preview.locator("[data-cancel]").click();
    await preview.waitFor({ state: "detached", timeout: 30_000 });
    const typed = DEFINITIONS.replace("{#sec:intro}", "{#sec:introduction}");
    assert.equal(await editorTextOnceItIs(activePage, typed), typed);
    await delay(1000);
    assert.equal(await readFile(usesPath, "utf8"), USES);
    assert.equal(await readFile(definitionsPath, "utf8"), DEFINITIONS);
  });

  it("rewrites each use when the author applies, and offers Undo", async function () {
    const activePage = requireInitialized(page, "The editor window must be open");
    await activePage.evaluate(() => document.body.classList.add("dark"));
    await extendKeyOnLine(activePage, 3, "s");
    const offer = offerOf(activePage, "sec:methods");
    await offer.waitFor({ state: "visible", timeout: 30_000 });
    await offer.click();

    const preview = activePage.locator(PREVIEW);
    await preview.waitFor({ state: "visible", timeout: 30_000 });
    screenshots.set("reference-rename-preview-dark.png", await activePage.screenshot());
    await activePage.evaluate(() => document.body.classList.remove("dark"));
    assert.deepEqual(
      (await previewRows(activePage)).map((row) => row.documentPath),
      [usesPath],
    );

    await preview.locator("[data-apply]").click();
    await preview.waitFor({ state: "detached", timeout: 30_000 });

    const uses = "See @sec:intro and @sec:methods for details.\n";
    assert.equal(await textOnceItIs(usesPath, uses), uses);
    const buffer = DEFINITIONS.replace("{#sec:intro}", "{#sec:introduction}").replace(
      "{#sec:method}",
      "{#sec:methods}",
    );
    assert.equal(await editorTextOnceItIs(activePage, buffer), buffer);
    // The open document takes the rename in its buffer; the author saves it.
    assert.equal(await readFile(definitionsPath, "utf8"), DEFINITIONS);
    const undo = activePage
      .locator("#zettlr-toast-container .zettlr-toast")
      .filter({ hasText: "sec:methods" })
      .locator("[data-toast-action]");
    await undo.first().waitFor({ state: "visible", timeout: 10_000 });
    assert.deepEqual(await undo.allInnerTexts(), ["Undo"]);

    // The author saves the renamed buffer, so the app quits without a
    // prompt. This is the IPC call that the save-file shortcut makes: CDP
    // key events do not reach the shortcut.
    await saveDocument(activePage, definitionsPath);
    assert.equal(await textOnceItIs(definitionsPath, buffer), buffer);
  });

  it("puts each use back when the author clicks Undo (#47)", async function () {
    const activePage = requireInitialized(page, "The editor window must be open");
    const usesBefore = await readFile(usesPath, "utf8");
    assert.ok(usesBefore.includes("@sec:methods "), `the use of the key is there: ${usesBefore}`);

    await extendKeyOnLine(activePage, 3, "x");
    const offer = offerOf(activePage, "sec:methodsx");
    await offer.waitFor({ state: "visible", timeout: 30_000 });
    await offer.click();
    const preview = activePage.locator(PREVIEW);
    await preview.waitFor({ state: "visible", timeout: 30_000 });
    await preview.locator("[data-apply]").click();
    await preview.waitFor({ state: "detached", timeout: 30_000 });
    const renamed = usesBefore.replace("@sec:methods ", "@sec:methodsx ");
    assert.equal(await textOnceItIs(usesPath, renamed), renamed);

    await activePage
      .locator("#zettlr-toast-container .zettlr-toast")
      .filter({ hasText: "sec:methodsx" })
      .locator("[data-toast-action]")
      .first()
      .click();

    assert.equal(
      await textOnceItIs(usesPath, usesBefore),
      usesBefore,
      "the file of the uses has the text that it had before the rename",
    );
    screenshots.set("reference-rename-undone.png", await activePage.screenshot());

    // The open document keeps what the author typed; the undo of the editor
    // takes that back too.
    await activePage.locator(".cm-content").click();
    await activePage.keyboard.press("Control+z");
    const before = DEFINITIONS.replace("{#sec:intro}", "{#sec:introduction}").replace(
      "{#sec:method}",
      "{#sec:methods}",
    );
    assert.equal(await editorTextOnceItIs(activePage, before), before);
    await saveDocument(activePage, definitionsPath);
  });

  it("takes the rename back in every document with one undo, and makes it again with one redo (#339)", async function () {
    const activePage = requireInitialized(page, "The editor window must be open");
    const usesBefore = await readFile(usesPath, "utf8");
    const before = await editorText(activePage);
    const typed = before.replace("{#sec:methods}", "{#sec:methodsy}");

    await extendKeyOnLine(activePage, 3, "y");
    await offerOf(activePage, "sec:methodsy").waitFor({ state: "visible", timeout: 30_000 });
    await activePage.keyboard.press("Control+.");
    const preview = activePage.locator(PREVIEW);
    await preview.waitFor({ state: "visible", timeout: 30_000 });
    await preview.locator("[data-apply]").click();
    await preview.waitFor({ state: "detached", timeout: 30_000 });
    const renamed = usesBefore.replace("@sec:methods ", "@sec:methodsy ");
    assert.equal(await textOnceItIs(usesPath, renamed), renamed);
    assert.equal(await editorText(activePage), typed);

    await activePage.locator(".cm-content").click();
    await activePage.keyboard.press("Control+z");
    assert.equal(await textOnceItIs(usesPath, usesBefore), usesBefore);
    assert.equal(await editorText(activePage), typed);
    await activePage.keyboard.press("Control+z");
    assert.equal(await editorTextOnceItIs(activePage, before), before);

    await activePage.keyboard.press("Control+Shift+Z");
    await activePage.keyboard.press("Control+Shift+Z");
    assert.equal(await textOnceItIs(usesPath, renamed), renamed);
    assert.equal(await editorTextOnceItIs(activePage, typed), typed);

    // The author saves the buffer, so the app quits without a prompt.
    await saveDocument(activePage, definitionsPath);
  });
});
