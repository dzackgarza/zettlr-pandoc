import { strict as assert } from "node:assert";
import { type ChildProcess } from "node:child_process";
import { chmod, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, type Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  delay,
  equationsAreTypeset,
  findEditorPage,
  makeUnreadableAndNewer,
  outputTail,
  paneEditorsOf,
  preserveArtifacts,
  readAppLog,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const MARKER = "ZETTLR_E2E_VISIBLE_DOCUMENT_MARKER_4E8C8D8A";
const NESTED_TABLE = `::: definition
| Object | Construction |
| --- | --- |
| $V$ | $\\operatorname{Ind}_K^L V$ where $K=\\ker(\\psi)$ and the construction uses the quotient group $L/K$ |
:::`;
const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-document-open-e2e-latest");

async function waitForAppDiagnostic(
  fixtureRoot: string,
  documentPath: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const diagnostic = await readAppLog(fixtureRoot);
    if (diagnostic.includes(documentPath) && diagnostic.includes("EACCES")) {
      return;
    }
    await delay(100);
  }

  throw new Error(`No app diagnostic identified ${documentPath} and EACCES within ${timeoutMs}ms.`);
}

async function readEditorDocument(page: Page): Promise<string> {
  return await page.locator(".cm-content").evaluate((content) => {
    const tile = (
      content as HTMLElement & {
        cmTile?: {
          root?: {
            view?: {
              state?: { doc?: { toString(): string } };
            };
          };
        };
      }
    ).cmTile;
    const documentText = tile?.root?.view?.state?.doc?.toString();
    if (documentText === undefined) {
      throw new Error("Could not read the active CodeMirror document state");
    }
    return documentText;
  });
}

async function waitForEditorDocument(
  page: Page,
  expected: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await page.locator(".cm-content").count()) > 0) {
      try {
        if ((await readEditorDocument(page)) === expected) {
          return;
        }
      } catch {
        // The editor is still being replaced by roots-add; keep observing the
        // same real page until the requested cold-start document is active.
      }
    }
    await delay(100);
  }
  throw new Error(
    `The cold-start file was not active within ${timeoutMs}ms. ` +
      `Expected ${JSON.stringify(expected)}`,
  );
}

describe("opening a Markdown document", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let fixtureRoot: string | undefined;
  let documentPath: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-document-open-e2e-", {
      documentName: "opened-document.md",
      // The reference-UI test needs a citing location and the section it cites,
      // so the fixture document carries both.
      documentContents:
        `# Opened document\n\n${MARKER}\n\n` +
        `${NESTED_TABLE}\n\n` +
        "Standard terminology: see @sec:terminology.\n\n" +
        "# Terminology, notation, and standard background {#sec:terminology}\n",
    });
    fixtureRoot = fixture.root;
    documentPath = fixture.documentPath;
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
  });

  after(async function () {
    await shutdown(browser, appProcess);
    if (documentPath !== undefined) {
      await chmod(documentPath, 0o600);
    }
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

  it("renders the contents of the active nonempty document", async function () {
    assert.ok(browser, "The application must be running");
    const page = await findEditorPage(browser, this.timeout());
    const editor = page.locator(".cm-content");
    await editor.waitFor({
      state: "visible",
      timeout: this.timeout(),
    });
    const diskDocumentPath = requireInitialized(
      documentPath,
      "The document path must be initialized",
    );
    const diskDocument = await readFile(diskDocumentPath, "utf8");
    await page.waitForFunction(
      (expected) => {
        const content = document.querySelector(".cm-content");
        if (content === null) {
          return false;
        }
        const tile = (
          content as HTMLElement & {
            cmTile?: {
              root?: {
                view?: { state?: { doc?: { toString(): string } } };
              };
            };
          }
        ).cmTile;
        return tile?.root?.view?.state?.doc?.toString() === expected;
      },
      diskDocument,
      { timeout: this.timeout() },
    );
    const renderedText = await editor.innerText();
    const editorDocument = await editor.evaluate((content) => {
      const tile = (
        content as HTMLElement & {
          cmTile?: {
            root?: {
              view?: {
                state?: { doc?: { toString(): string } };
              };
            };
          };
        }
      ).cmTile;
      const documentText = tile?.root?.view?.state?.doc?.toString();
      if (documentText === undefined) {
        throw new Error("Could not read the active CodeMirror document state");
      }
      return documentText;
    });
    assert.equal(
      editorDocument,
      diskDocument,
      "The active CodeMirror document must exactly equal the bytes read from disk.",
    );
    // The rule of each file of the suite (`emptyEditorsOfFilesWithText`,
    // `root-hooks.ts`) reads the panes of the window this way.
    assert.deepEqual(
      await paneEditorsOf(page),
      [{ path: diskDocumentPath, length: diskDocument.length }],
      "the pane of the window names the file of its tab and the length of its text",
    );
    assert.ok(
      renderedText.includes(MARKER),
      `The opened nonempty document rendered as an empty or incorrect buffer.\n` +
        `Rendered editor text: ${JSON.stringify(renderedText)}\n` +
        `Page URL: ${page.url()}\n` +
        `Application output:\n${outputTail(getOutput())}`,
    );
    assert.deepEqual(
      rendererEvents,
      [],
      `The renderer reported unexpected errors or dialogs:\n${rendererEvents.join("\n")}`,
    );
    // An open of a readable document reports no failure about it: each
    // entry of the error level is read with the lines of its details.
    const errorsAboutDocument = (
      await readAppLog(requireInitialized(fixtureRoot, "The fixture must be initialized"))
    )
      .split(/\n(?=\[\d\d:\d\d:\d\d\] )/u)
      .filter((entry) => entry.includes("] [Error] ") && entry.includes(diskDocumentPath));
    assert.deepEqual(errorsAboutDocument, [], "the open reports no failure about the document");
    screenshots.set("visible-document.png", await page.screenshot());
  });

  it("renders a pipe table inside a Pandoc div in the active document", async function () {
    assert.ok(browser, "The application must be running");
    const page = await findEditorPage(browser, this.timeout());
    const table = page.locator(".cm-table-editor-widget-wrapper table");

    assert.equal(
      await table.count(),
      1,
      "The editor must render the pipe table as a table widget.",
    );
    assert.equal(
      await table.locator("tr").count(),
      2,
      "The rendered table must keep its header and data rows.",
    );
    assert.equal(
      await table.locator("th, td").count(),
      4,
      "The rendered table must keep both columns.",
    );
    assert.match(await table.innerText(), /Construction/);
    assert.match(await table.innerText(), /quotient group/);
    await equationsAreTypeset(page);
    assert.equal(
      await table.locator("mjx-container").count(),
      4,
      "The rendered cells must typeset each math expression.",
    );

    screenshots.set("rendered-pipe-table.png", await page.screenshot());
  });

  it("renders reference UI and opens a badge citing location on first load", async function () {
    assert.ok(browser, "The application must be running");
    const activeDocumentPath = requireInitialized(
      documentPath,
      "The document path must be initialized",
    );
    const page = await findEditorPage(browser, this.timeout());
    const countBadge = page.locator('.reference-count-badge[data-reference-key="sec:terminology"]');

    await delay(5_000);
    screenshots.set("reference-badge-before-click.png", await page.screenshot());
    assert.equal(
      await countBadge.count(),
      1,
      `The real editor did not render the expected reference count badge.\n` +
        `Rendered editor text: ${JSON.stringify(await page.locator(".cm-content").innerText())}\n` +
        `Rendered badge keys: ${JSON.stringify(
          await page
            .locator(".reference-count-badge")
            .evaluateAll((badges) =>
              badges.map((badge) => (badge as HTMLElement).dataset.referenceKey),
            ),
        )}`,
    );
    await countBadge.waitFor({ state: "visible", timeout: 20_000 });
    assert.equal(await countBadge.innerText(), "1 reference");
    await countBadge.click();

    // M3 moved the reference search out of its own overlay and into the
    // command launcher as one of its views; the mode attribute, the query's
    // label and the occurrence rows are the ones the overlay carried.
    const referenceSearch = page.locator(
      '.reference-search-view[data-search-mode="citing-locations"]',
    );
    await referenceSearch.waitFor({ state: "visible", timeout: 20_000 });
    assert.equal(
      await referenceSearch.locator('input[aria-label="Reference search"]').inputValue(),
      "sec:terminology",
      "The badge key must survive the editor-to-launcher relay.",
    );
    const locations = referenceSearch.locator("[data-occurrence-path]");
    assert.equal(
      await locations.count(),
      1,
      "The badge must open the one citing location counted by its label.",
    );
    assert.equal(await locations.first().getAttribute("data-occurrence-path"), activeDocumentPath);
    assert.match(await locations.first().innerText(), /@sec:terminology/);
    screenshots.set("reference-badge-citing-location.png", await page.screenshot());
    await locations.first().click();
    await referenceSearch.waitFor({ state: "hidden", timeout: 20_000 });
    const caret = await page.locator(".cm-content").evaluate((content) => {
      const tile = (
        content as HTMLElement & {
          cmTile?: {
            root?: {
              view?: {
                state?: {
                  doc?: { sliceString(from: number): string };
                  selection?: { main?: { from: number; to: number } };
                };
              };
            };
          };
        }
      ).cmTile;
      const state = tile?.root?.view?.state;
      const selection = state?.selection?.main;
      if (state?.doc === undefined || selection === undefined) {
        throw new Error("Could not read the active CodeMirror selection");
      }
      return {
        selected: selection.to - selection.from,
        source: state.doc.sliceString(selection.from),
      };
    });
    // The caret is before the occurrence and nothing is selected, so that the
    // next letter replaces nothing (#298).
    assert.equal(caret.selected, 0);
    assert.ok(
      caret.source.startsWith("@sec:terminology"),
      "Selecting the citing location must navigate to the exact authored occurrence.",
    );
  });

  it("attributes a remote reload failure to the active document", async function () {
    assert.ok(browser, "The application must be running");
    const activeFixtureRoot = requireInitialized(
      fixtureRoot,
      "The fixture root must be initialized",
    );
    const activeDocumentPath = requireInitialized(
      documentPath,
      "The document path must be initialized",
    );
    const page = await findEditorPage(browser, this.timeout());

    await makeUnreadableAndNewer(activeDocumentPath, new Date(Date.now() + 60_000));

    const toast = page.locator("#zettlr-toast-container .zettlr-toast.error");
    await toast.waitFor({ state: "visible", timeout: 20_000 });
    assert.equal(
      await toast.count(),
      1,
      "The remote reload failure must produce exactly one in-app error toast.",
    );
    assert.equal(
      await toast.getAttribute("role"),
      "status",
      "The reload failure must use the app toast status surface.",
    );
    const toastText = await toast.innerText();
    assert.ok(
      toastText.includes(path.basename(activeDocumentPath)) && toastText.includes("EACCES"),
      `The error toast did not attribute the reload failure to the active document.\n` +
        `Toast text: ${JSON.stringify(toastText)}`,
    );
    screenshots.set("document-reload-error-toast.png", await page.screenshot());

    // Renderer failures are routed through the process-wide LogProvider; the
    // durable app log is the diagnostic authority rather than the retired
    // renderer-console side effect.
    await waitForAppDiagnostic(activeFixtureRoot, activeDocumentPath, 20_000);
  });
});

describe("cold-launch file delivery", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let fixtureRoot: string | undefined;
  let documentPath: string | undefined;
  let expectedContents: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-cold-file-e2e-", {
      documentName: "initial-document.md",
      documentContents: "# Initial document\n",
    });
    fixtureRoot = fixture.root;
    documentPath = path.join(fixture.root, "workspace", "cold launch document.md");
    expectedContents =
      "# Cold launch\n\n" + "This exact buffer arrived through the application argv.\n";
    await writeFile(documentPath, expectedContents, "utf8");

    const app = await attach(fixture.configDirectory, rendererEvents, {
      files: [documentPath],
    });
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
  });

  after(async function () {
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-cold-file-e2e-latest"),
      fixtureRoot,
      getOutput(),
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    console.log("E2E artifacts: /tmp/zettlr-cold-file-e2e-latest");
    assertCleanExit(getOutput());
  });

  it("opens the requested file as the active editor with its exact contents", async function () {
    assert.ok(browser, "The application must be running");
    const expected = requireInitialized(
      expectedContents,
      "The requested file contents must be initialized",
    );
    const page = await findEditorPage(browser, this.timeout());
    await waitForEditorDocument(page, expected, this.timeout());
    assert.equal(await readEditorDocument(page), expected);
    screenshots.set("cold-launch-document.png", await page.screenshot());
    assert.deepEqual(
      rendererEvents,
      [],
      `The renderer reported unexpected errors or dialogs:\n${rendererEvents.join("\n")}`,
    );
  });
});
