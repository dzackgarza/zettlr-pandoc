/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        HTML export of the packaged app E2E
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Starts the packaged app and exports a document with the
 *                  HTML profile. The export uses the template of ~/.pandoc
 *                  for the writer, which owns the math and its macros, and
 *                  gives it the MathJax of the application; Pandoc is a
 *                  process of its own and reads no file inside `app.asar`.
 *                  The exported file, opened in Chromium, shows each formula
 *                  of the document as typeset math: a formula between \( and
 *                  \) (#199), a macro of ~/.pandoc, and a command of a
 *                  MathJax extension. The page asks no other machine for
 *                  anything, starts no worker and has no error. The
 *                  Reveal.js row of the export launcher exports the same
 *                  document to a deck: Pandoc embeds the reveal.js of the
 *                  application, and the deck, opened with each request to
 *                  another machine refused, shows its slides and the
 *                  typeset macro (#232).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Browser, chromium, type Page } from "playwright";
import {
  AGENT_API_ENVIRONMENT,
  assertCleanExit,
  createFixture,
  currentPackagedBinary,
  findEditorPage,
  observeRenderer,
  preserveArtifacts,
  readAppLog,
  requireInitialized,
  shutdown,
  waitForDevTools,
} from "./support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-html-export-packaged-e2e-latest");
const PROFILE = "HTML.yaml";
const DECK_PROFILE = "Reveal.js.yaml";
const LAUNCHER = "[data-command-launcher]";
const STATUSBAR = "#main-statusbar";
// `\ZZ` is a macro of ~/.pandoc; `\ce` is of a MathJax extension that the
// page loads when it meets the command.
const DOCUMENT =
  "# Genus\n\nThe real line $\\mathbb{R}$ holds the variable \\(x\\). The integers are $\\ZZ$, and water is $\\ce{H2O}$.\n";

/** The scene of the visual specs: Electron's Chromium in a window of its own. */
interface Scene {
  page: Page;
  close: () => Promise<void>;
}

/** What a page of a file did while it was open. */
interface PageRecord {
  /** Each request of the page to another machine. */
  requestsToOtherMachines: string[];
  /** The address of each worker that the page started. */
  workers: string[];
  /** Each exception that no script caught and each error line of the console. */
  errors: string[];
}

/**
 * Records what the page does from now on, and refuses each request to
 * another machine. A file, data of the page and a blob that a script of the
 * page made are the page's own.
 */
async function recordPage(scenePage: Page): Promise<PageRecord> {
  const record: PageRecord = { requestsToOtherMachines: [], workers: [], errors: [] };
  await scenePage.route("**/*", async (route) => {
    const url = route.request().url();
    if (["file:", "data:", "about:", "blob:"].some((scheme) => url.startsWith(scheme))) {
      await route.continue();
      return;
    }
    record.requestsToOtherMachines.push(url);
    await route.abort();
  });
  // MathJax 4 starts its speech worker from a blob. A browser refuses the
  // script of that worker to a page of a file, so the template starts none
  // on such a page.
  scenePage.on("worker", (worker) => {
    record.workers.push(worker.url());
  });
  scenePage.on("pageerror", (error) => {
    record.errors.push(`uncaught: ${error.message}`);
  });
  scenePage.on("console", (message) => {
    if (message.type() === "error") {
      record.errors.push(`console: ${message.text()}`);
    }
  });
  return record;
}

/** The typeset formulas of the page below `selector`. */
async function typesetFormulas(
  scenePage: Page,
  selector: string,
): Promise<Array<{ latex: string | null | undefined; errors: number; shownAsText: boolean }>> {
  return await scenePage.evaluate(
    (formulas) =>
      [...document.querySelectorAll(formulas)].map((math) => {
        const latex = math.querySelector("[data-latex]")?.getAttribute("data-latex");
        return {
          latex,
          errors: math.querySelectorAll("mjx-merror").length,
          // MathJax shows a command that it does not know as its own text.
          shownAsText: [...math.querySelectorAll("mjx-mtext[data-latex]")].some(
            (text) => text.getAttribute("data-latex") === latex,
          ),
        };
      }),
    selector,
  );
}

describe("packaged app: an HTML export typesets its math", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let documentPath = "";
  let processOutput = "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const binary = currentPackagedBinary();
    const fixture = await createFixture("zettlr-html-export-packaged-e2e-", {
      documentName: "genus.md",
      documentContents: DOCUMENT,
      config: { darkMode: false, export: { dir: "cwd", autoOpenExportedFiles: false } },
    });
    fixtureRoot = fixture.root;
    documentPath = fixture.documentPath;
    appProcess = spawn(
      binary,
      [
        `--data-dir=${fixture.configDirectory}`,
        "--remote-debugging-port=0",
        "--disable-hardware-acceleration",
        "--ozone-platform=x11",
      ],
      {
        detached: true,
        env: { ...process.env, ...AGENT_API_ENVIRONMENT },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const appendOutput = (chunk: Buffer): void => {
      processOutput = `${processOutput}${chunk.toString()}`.slice(-200_000);
    };
    appProcess.stdout?.on("data", appendOutput);
    appProcess.stderr?.on("data", appendOutput);
    browser = await chromium.connectOverCDP(
      await waitForDevTools(appProcess, () => processOutput, this.timeout()),
    );
    page = await findEditorPage(browser, this.timeout());
    observeRenderer(page, rendererEvents);
    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
  });

  after(async function () {
    await shutdown(browser, appProcess);
    // The packaged app writes its log to a file, not to its output.
    const log =
      fixtureRoot === undefined
        ? processOutput
        : `${processOutput}\n${await readAppLog(fixtureRoot)}`;
    await preserveArtifacts(ARTIFACT_DIRECTORY, fixtureRoot, log, rendererEvents, screenshots);
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    console.log(`E2E artifacts: ${ARTIFACT_DIRECTORY}`);
    assertCleanExit(log);
  });

  it("exports the document to an HTML file whose formulas MathJax typesets", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const exported = path.join(path.dirname(documentPath), "genus.html");

    // The call that the export launcher of the main window makes.
    await editorPage.evaluate(
      async ({ file, name }) => {
        await window.ipc.invoke("application", {
          command: "export",
          payload: { file, item: name, exportTo: "cwd", edits: [] },
        });
      },
      { file: documentPath, name: PROFILE },
    );
    assert.equal(existsSync(exported), true, "the document was exported to HTML");

    const { openScene }: { openScene: (options: object) => Promise<Scene> } = await import(
      "../test/visual/scene.mjs"
    );
    const scene = await openScene({
      width: 800,
      height: 600,
      userData: path.join(requireInitialized(fixtureRoot, "The fixture exists"), "scene"),
    });
    const record = await recordPage(scene.page);
    await scene.page.goto(pathToFileURL(exported).href);
    await scene.page.waitForFunction(
      () => document.querySelectorAll("mjx-container").length === 4,
      undefined,
      { timeout: 30_000 },
    );
    screenshots.set("exported-html.png", await scene.page.screenshot());
    const typeset = await typesetFormulas(scene.page, "mjx-container");
    await scene.close();
    assert.deepEqual(typeset, [
      { latex: "\\mathbb{R}", errors: 0, shownAsText: false },
      { latex: "x", errors: 0, shownAsText: false },
      { latex: "\\ZZ", errors: 0, shownAsText: false },
      { latex: "\\ce{H2O}", errors: 0, shownAsText: false },
    ]);
    assert.deepEqual(
      record.requestsToOtherMachines,
      [],
      "the exported page asks no other machine for anything",
    );
    assert.deepEqual(record.workers, [], "the exported page starts no worker");
    assert.deepEqual(record.errors, [], "the exported page has no error");
  });

  it("exports the document to a deck from the launcher, and the deck shows its slides and the macro without the network", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const exported = path.join(path.dirname(documentPath), "genus.reveal.js.html");

    await editorPage.evaluate(() => {
      window.ipc.send("menu-provider", { command: "click-menu-item", payload: "menu.export" });
    });
    const profileRow = editorPage.locator(
      `${LAUNCHER} [data-launcher-row][data-export-item=${JSON.stringify(DECK_PROFILE)}]`,
    );
    await profileRow.waitFor({ state: "visible", timeout: 10_000 });
    screenshots.set("export-launcher.png", await editorPage.screenshot());
    await profileRow.click();
    await editorPage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });

    // The export is done when its task is a finished row of the task list.
    // The HTML export of the test before left the first such row.
    await editorPage.locator(`${STATUSBAR} [data-statusbar-item="tasks"]`).click();
    await editorPage
      .locator("#lrt-wrapper .lrt.interactable", { hasText: "genus.md has been exported" })
      .nth(1)
      .waitFor({ state: "visible", timeout: 60_000 });
    await editorPage.keyboard.press("Escape");
    assert.equal(existsSync(exported), true, "the document was exported to a deck");

    // Pandoc embedded reveal.js: the deck names no file of the application
    // for it, and no server.
    const deck = await readFile(exported, "utf8");
    assert.ok(!deck.includes("unpkg.com"), "the deck names no reveal.js of the network");
    assert.ok(
      !deck.includes("/dist/reveal.js"),
      "the deck holds reveal.js and names no file of it",
    );

    const { openScene }: { openScene: (options: object) => Promise<Scene> } = await import(
      "../test/visual/scene.mjs"
    );
    const scene = await openScene({
      width: 800,
      height: 600,
      userData: path.join(requireInitialized(fixtureRoot, "The fixture exists"), "deck-scene"),
    });
    const record = await recordPage(scene.page);
    await scene.page.goto(pathToFileURL(exported).href);
    // reveal.js marks the deck as ready after it laid the slides out. The
    // slides hold the four formulas; reveal.js keeps a copy of the text of
    // the present slide for a screen reader outside them.
    const slideFormulas = ".reveal.ready .slides mjx-container";
    await scene.page.waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 4,
      slideFormulas,
      { timeout: 30_000 },
    );
    screenshots.set("exported-deck.png", await scene.page.screenshot());
    const typeset = await typesetFormulas(scene.page, slideFormulas);
    const slides = await scene.page.evaluate(() => ({
      present: document.querySelectorAll(".reveal .slides section.present").length,
      heading: document.querySelector(".reveal .slides section.present h1")?.textContent,
    }));
    await scene.close();
    assert.deepEqual(slides, { present: 1, heading: "Genus" }, "reveal.js shows the slide");
    assert.deepEqual(typeset, [
      { latex: "\\mathbb{R}", errors: 0, shownAsText: false },
      { latex: "x", errors: 0, shownAsText: false },
      { latex: "\\ZZ", errors: 0, shownAsText: false },
      { latex: "\\ce{H2O}", errors: 0, shownAsText: false },
    ]);
    assert.deepEqual(
      record.requestsToOtherMachines,
      [],
      "the deck asks no other machine for anything",
    );
    assert.deepEqual(record.workers, [], "the deck starts no worker");
    assert.deepEqual(record.errors, [], "the deck has no error");
  });
});
