/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        What a window shows of a file that it does not have open
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A hover over a wikilink or over a link to a file shows a
 *                  preview of that file, and the file list shows how much of
 *                  its writing target a file has. Both take the values from
 *                  the index of the workspace service, also after the file
 *                  changed on disk.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Browser, Locator, Page } from "playwright";
import { hoverText } from "./support/editor-hover";
import {
  assertCleanExit,
  attach,
  createFixture,
  type Fixture,
  findEditorPage,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const DOCUMENT = [
  "# Genus",
  "",
  "The wikilink [[leech]] and the path [the lattice](leech.md) name one file.",
  "",
].join("\n");

describe("assembled app: the values of a file that is not open", function () {
  let browser: Browser | undefined;
  let appProcess: ChildProcess | undefined;
  let getOutput: () => string = () => "";
  let page: Page | undefined;
  let fixture: Fixture | undefined;
  let leech = "";

  before(async function () {
    fixture = await createFixture("zettlr-file-values-", {
      documentName: "genus.md",
      documentContents: DOCUMENT,
      // Source text, so that the hover targets are the authored characters.
      config: { fileManagerMode: "expanded", fileMeta: true, display: { renderingMode: "raw" } },
    });
    leech = path.join(path.dirname(fixture.documentPath), "leech.md");
    await writeFile(leech, "No vector of norm two.\n");
    await writeFile(
      path.join(fixture.configDirectory, "targets.json"),
      JSON.stringify([{ path: leech, mode: "words", count: 10 }]),
    );
    ({ browser, appProcess, getOutput } = await attach(fixture.configDirectory, []));
    page = await findEditorPage(browser, this.timeout());
  });

  after(async function () {
    await shutdown(browser, appProcess);
    assertCleanExit(getOutput());
  });

  function tooltip(text: string): Locator {
    return requireInitialized(page, "editor page").locator(".cm-tooltip", { hasText: text });
  }

  it("the hover of a wikilink shows the text of the file", async function () {
    const editor = requireInitialized(page, "editor page");
    await hoverText(editor, "[[leech]]");
    const preview = editor.locator(".editor-note-preview");
    await preview
      .locator(".note-content", { hasText: "No vector of norm two." })
      .waitFor({ state: "visible", timeout: 20_000 });
    assert.match(await preview.locator(".metadata").innerText(), /Word count: 5\b/);
    await editor.mouse.move(5, 5);
    await preview.waitFor({ state: "detached" });
  });

  it("the hover of a link to a file shows the text of the file", async function () {
    const editor = requireInitialized(page, "editor page");
    await hoverText(editor, "leech.md");
    await tooltip("No vector of norm two.").waitFor({ state: "visible", timeout: 20_000 });
    await editor.mouse.move(5, 5);
  });

  it("the row of a file shows its share of the writing target, also after a change", async function () {
    const editor = requireInitialized(page, "editor page");
    await editor
      .locator(`#file-tree [data-path=${JSON.stringify(path.dirname(leech))}]`)
      .first()
      .click();
    const row = editor
      .locator(`#file-list .list-item[data-path=${JSON.stringify(leech)}]`)
      .filter({ visible: true });
    await row.locator(".badge", { hasText: "5 / 10 Words (50 %)" }).waitFor({ state: "visible" });
    await writeFile(leech, "No vector of norm two is in it.\n");
    await row.locator(".badge", { hasText: "8 / 10 Words (80 %)" }).waitFor({ state: "visible" });
  });
});
