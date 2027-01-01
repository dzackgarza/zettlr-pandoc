/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The HTML of a document, printed and copied E2E
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The author opens the print window of a document and copies
 *                  parts of it as HTML. Both show the document as its HTML
 *                  export does: references with their numbers, the head of a
 *                  theorem, the links of its notes, a wikilink as the words
 *                  of its page, and no address inside the application.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  delay,
  findEditorPage,
  preserveArtifacts,
  requestWindowClose,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-document-html-e2e-latest");
// One transparent pixel.
const PIXEL_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const CONTENTS = `# Orbits {#sec:orbits}

See [@thm:closed] and [[other]].[^n] Read <https://example.org> first.

![A disc](disc.png)

::: {.theorem #thm:closed title="Closed orbits"}
Each orbit is closed.
:::

[^n]: The note.
`;

describe("the HTML of a document", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let documentPath = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-document-html-e2e-", {
      documentName: "orbits.md",
      documentContents: CONTENTS,
      config: { darkMode: false },
    });
    fixtureRoot = fixture.root;
    documentPath = fixture.documentPath;
    const folder = path.dirname(documentPath);
    await writeFile(path.join(folder, "disc.png"), Buffer.from(PIXEL_BASE64, "base64"));
    await writeFile(path.join(folder, "other.md"), "# Other\n");
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(".cm-content").first().waitFor({ timeout: this.timeout() });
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

  /** Presses Copy as HTML, and answers the HTML that the clipboard holds then. */
  async function copySelection(): Promise<string> {
    const editor = requireInitialized(page, "editor page");
    await editor.evaluate(async () => {
      await navigator.clipboard.writeText("nothing copied");
    });
    await editor.keyboard.press("Control+Alt+c");
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const html = await editor.evaluate(async () => {
        // Without `unsanitized`, a page gets the addresses that the HTML would
        // have in that page. The types of TypeScript do not have the option yet.
        const clipboard = navigator.clipboard as unknown as {
          read: (options: { unsanitized: string[] }) => Promise<ClipboardItem[]>;
        };
        const [item] = await clipboard.read({ unsanitized: ["text/html"] });
        return item.types.includes("text/html")
          ? await (await item.getType("text/html")).text()
          : undefined;
      });
      if (html !== undefined) {
        return html;
      }
      await delay(200);
    }
    throw new Error("The clipboard got no HTML");
  }

  it("is copied whole, with the real place of its image and its notes", async function () {
    const editor = requireInitialized(page, "editor page");
    await editor.locator(".cm-content").first().click();
    await editor.keyboard.press("Control+a");
    const html = await copySelection();
    const image = pathToFileURL(path.join(path.dirname(documentPath), "disc.png")).href;
    assert.ok(html.includes(`src="${image}"`), html);
    assert.match(html, /theorem&nbsp;<a href="#thm:closed">1\.1<\/a> and other\b/);
    assert.match(html, /<a href="#fn1"[^>]*id="fnref1"/);
    assert.match(html, /<li id="fn1"[^>]*><p>The note\.<a href="#fnref1"/);
    assert.match(html, /<strong>Theorem 1\.1 \(Closed orbits\)\.<\/strong>/);
    assert.doesNotMatch(html, /app\.asar|safe-file:/);
  });

  it("is copied in part, as the words of the selection", async function () {
    const editor = requireInitialized(page, "editor page");
    const line = editor.locator(".cm-line", { hasText: "Read" }).first();
    await line.click({ position: { x: 2, y: 5 } });
    await editor.keyboard.press("Home");
    for (let word = 0; word < 3; word++) {
      await editor.keyboard.press("ArrowRight");
    }
    await editor.keyboard.press("Shift+End");
    const html = await copySelection();
    assert.match(html, /^(?:<meta[^>]*>)?\s?<?.*theorem&nbsp;1\.1 and .*Read <a/s);
    assert.ok(!html.includes("<p>See"), "the text before the selection is not in the copy");
  });

  it("comes after the text, and leaves what the author copied meanwhile", async function () {
    const editor = requireInitialized(page, "editor page");
    const clipboardText = async (): Promise<string> =>
      await editor.evaluate(async () => await navigator.clipboard.readText());
    await editor.locator(".cm-line", { hasText: "Each orbit" }).first().click();
    await editor.keyboard.press("Home");
    await editor.keyboard.press("Shift+End");
    await editor.keyboard.press("Control+Alt+c");
    await editor.waitForFunction(
      async () => (await navigator.clipboard.readText()) === "Each orbit is closed.",
    );
    await editor.keyboard.press("Home");
    await editor.keyboard.press("Control+Shift+ArrowRight");
    await editor.keyboard.press("Control+c");
    const later = await clipboardText();
    assert.equal(later.trim(), "Each");
    // Pandoc has written the HTML of the first copy long before this is over.
    await delay(5000);
    assert.equal(await clipboardText(), later);
  });

  it("is printed with its references, the head of its theorem and its page link", async function () {
    const editor = requireInitialized(page, "editor page");
    await editor.evaluate(async (filePath) => {
      await window.ipc.invoke("application", {
        command: "print",
        payload: { filePath, edits: [] },
      });
    }, documentPath);
    const findPrintPage = (): Page | undefined =>
      requireInitialized(browser, "browser")
        .contexts()
        .flatMap((context) => context.pages())
        .find((candidate) => candidate.url().includes("/print/"));
    const deadline = Date.now() + 20_000;
    while (findPrintPage() === undefined) {
      assert.ok(Date.now() < deadline, "the print window opened");
      await delay(100);
    }
    const printPage = requireInitialized(findPrintPage(), "print window");
    const printed = printPage.frameLocator("#print-page").locator("body");
    await printed.waitFor({ timeout: 20_000 });
    const text = (await printed.innerText()).replace(/\s+/g, " ");
    screenshots.set("print-window.png", await printPage.screenshot());
    assert.match(text, /See theorem 1\.1 and other\.1 Read https:\/\/example\.org first\./);
    assert.match(text, /Theorem 1\.1 \(Closed orbits\)\. Each orbit is closed\./);

    const closed = printPage.waitForEvent("close", { timeout: 10_000 });
    await requestWindowClose(printPage);
    await closed;
  });
});
