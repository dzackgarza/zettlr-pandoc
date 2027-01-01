/**
 * Assembled-app proof that the YAML front matter card keeps its own look
 * under the window's and the outer editor's stylesheets.
 *
 * The card is drawn around the lines of the document. In the dark Linux window
 * the YAML is set in the editor code font, and the header has the colours of
 * the card. A press on the title folds the card and leaves the keyboard in the
 * text, and the keys of the document work in the card.
 */

import { strict as assert } from "node:assert";
import { type ChildProcess } from "node:child_process";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, type Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  findEditorPage,
  preserveArtifacts,
  shutdown,
} from "./support/electron-app";

const DOCUMENT = `---
title: A note
tags: [one, two]
---

Body text.
`;

interface CardStyles {
  yamlFont: string;
  codeFont: string;
  headerBackground: string;
  cardBackground: string;
}

describe("assembled app: the YAML front matter card", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-yaml-card-e2e-", {
      documentName: "note.md",
      documentContents: DOCUMENT,
      config: { darkMode: true },
    });
    fixtureRoot = fixture.root;
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    // A new document opens with the caret after the front matter.
    await page
      .locator(".yaml-frontmatter-card .cm-line", { hasText: "title" })
      .waitFor({ state: "visible", timeout: this.timeout() });
  });

  after(async function () {
    if (page !== undefined) {
      screenshots.set(
        "yaml-frontmatter-card.png",
        await page.locator(".yaml-frontmatter-card").screenshot(),
      );
    }
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-yaml-card-e2e-latest"),
      fixtureRoot,
      getOutput(),
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    assertCleanExit(getOutput());
  });

  it("sets the YAML in the code font, under a header in the card colours", async function () {
    assert.ok(page !== undefined, "The editor window must be open");
    const styles: CardStyles = await page.evaluate(() => {
      const card = document.querySelector(".yaml-frontmatter-card");
      const header = card?.querySelector(".yaml-frontmatter-header");
      const line = card?.querySelector(".yaml-frontmatter-header + .cm-line");
      if (card === null || header == null || line == null) {
        throw new Error("The front matter card is not rendered");
      }
      // An element that resolves the code font in the same place as the card.
      const codeProbe = document.createElement("span");
      codeProbe.style.fontFamily = "var(--zettlr-editor-code-font)";
      document.querySelector(".cm-editor")?.append(codeProbe);
      const result = {
        yamlFont: getComputedStyle(line).fontFamily,
        codeFont: getComputedStyle(codeProbe).fontFamily,
        headerBackground: getComputedStyle(header).backgroundColor,
        cardBackground: getComputedStyle(card).backgroundColor,
      };
      codeProbe.remove();
      return result;
    });

    assert.equal(styles.yamlFont, styles.codeFont);
    assert.notEqual(styles.headerBackground, styles.cardBackground);
  });

  it("keeps the keyboard in the text when its title folds and opens it", async function () {
    assert.ok(page !== undefined, "The editor window must be open");
    const text = page.locator(".cm-line", { hasText: "text." });
    const lines = page.locator(".yaml-frontmatter-card .cm-line");
    await text.click();
    await page.keyboard.press("Home");

    await page.locator(".yaml-frontmatter-heading").click();
    assert.equal(await lines.count(), 1);
    await page.keyboard.type("x");
    assert.equal(await text.textContent(), "xBody text.");

    await page.locator(".yaml-frontmatter-heading").click();
    assert.equal(await lines.count(), 4);
    await page.keyboard.type("y");
    assert.equal(await text.textContent(), "xyBody text.");
  });

  it("is a part of the document for the caret, the keys and the undo history", async function () {
    assert.ok(page !== undefined, "The editor window must be open");
    const title = page.locator(".yaml-frontmatter-card .cm-line", { hasText: "title" });
    await title.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" z");
    assert.equal(await title.textContent(), "title: A note z");
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("End.");
    await page.locator(".cm-line", { hasText: "End." }).waitFor();
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+z");
    assert.equal(await title.textContent(), "title: A note");

    // An unsaved document would ask before the application ends.
    await page.keyboard.press("ControlOrMeta+s");
    await page.locator('[role="tab"].modified').waitFor({ state: "detached" });
  });
});
