/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Search and replace e2e
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The Search view on VS Code's search view (M11, D11): a
 *                  query that searches as it is typed, its three matching
 *                  options, the globs that scope it, result rows that read
 *                  as one line each and show what a replacement would do,
 *                  and replacing all of them, one file's, or one match —
 *                  with the row a dismissal removed left alone. Replace
 *                  All shows the shared preview of an edit of several
 *                  documents first (#6): each document and each changed
 *                  line, before and after, and no file changes until the
 *                  author applies.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { type ChildProcess } from "node:child_process";
import { chmod, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, type Locator, type Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createWorkspaceFixture,
  delay,
  findEditorPage,
  preserveArtifacts,
  REPO_ROOT,
  requireInitialized,
  shutdown,
} from "./support/electron-app";
import { answerPreview, PREVIEW, previewRows } from "./support/workspace-edit-preview";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-search-replace-e2e-latest");

const VIEW = '#navigation-sidebar[data-view="search"] #search-view';
const QUERY = `${VIEW} input[name="search-input"]`;
const REPLACEMENT = `${VIEW} input[name="replace-input"]`;
const MESSAGE = `${VIEW} .search-message`;
const NOT_SEARCHED = `${VIEW} [data-search-not-searched]`;
const FILE_ROW = `${VIEW} .file-match`;
const ACTION = (name: string): string => `[data-search-action="${name}"]`;
const TOGGLE = (name: string): string => `${VIEW} [data-search-toggle="${name}"]`;

/** A row's own actions appear when the pointer is on it, as they do in the reference. */
async function clickRowAction(row: Locator, action: string): Promise<void> {
  await row.hover();
  await row.locator(ACTION(action)).click();
}

const TERM = "subgroupoid";
const REPLACES_WITH = "subcategory";
// A word of both files that no case replaces.
const IN_BOTH_FILES = "maximal";

async function waitUntil(
  probe: () => Promise<boolean>,
  what: string,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probe()) {
      return;
    }
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

function editorText(page: Page): Promise<string> {
  return page.locator(".cm-content").innerText();
}

/** Types a query and waits for the view to say what it found. */
async function search(page: Page, text: string, expected: RegExp): Promise<void> {
  await page.locator(QUERY).fill(text);
  await waitUntil(
    async () => expected.test(await page.locator(MESSAGE).innerText()),
    `the view to report ${String(expected)}`,
  );
}

/** Undoes the last replace. The view searches again when the undo ends. */
async function undoReplace(page: Page): Promise<void> {
  const button = page.locator(`${VIEW} ${ACTION("undo-replace")}`);
  await button.click();
  await button.waitFor({ state: "detached" });
}

/**
 * Searches again until the view shows what a search of the changed folder
 * finds: the watcher reports the change to the index of the workspaces, and a
 * search reads that index when it starts. Enter starts a search at once, and
 * the view shows no message while it runs.
 */
async function searchAgainUntil(
  page: Page,
  text: string,
  shown: () => Promise<boolean>,
  what: string,
): Promise<void> {
  await page.locator(QUERY).fill(text);
  await waitUntil(async () => {
    await page.locator(QUERY).press("Enter");
    await page.locator(MESSAGE, { hasText: /^\d+ results? in \d+ files?/ }).waitFor();
    return await shown();
  }, what);
}

function fileRow(page: Page, name: string): Locator {
  return page.locator(`${VIEW} .file-match[data-path$="/${name}"]`);
}

function matchRows(page: Page, name: string): Locator {
  return page.locator(`${VIEW} .line-match[data-path$="/${name}"]`);
}

/** The results list recycles its rows, so DOM order is not line order. */
function matchRowAt(page: Page, name: string, line: number): Locator {
  return page.locator(`${VIEW} .line-match[data-path$="/${name}"][data-line="${line}"]`);
}

describe("the Search view", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let fixtureRoot: string | undefined;
  let configDirectory: string | undefined;
  let page: Page | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  const closedFile = (): string =>
    path.join(
      requireInitialized(fixtureRoot, "fixture root"),
      "workspace",
      "computation",
      "sage.md",
    );
  const openFile = (): string =>
    path.join(
      requireInitialized(fixtureRoot, "fixture root"),
      "workspace",
      "foundations",
      "categories.md",
    );

  before(async function () {
    // categories.md is the open document and carries the term once;
    // sage.md is closed and carries it twice.
    const fixture = await createWorkspaceFixture("zettlr-search-replace-e2e-", {
      workspaceSource: path.join(REPO_ROOT, "test", "fixtures", "quarto-book"),
      activeDocument: path.join("foundations", "categories.md"),
      config: {
        darkMode: false,
        window: { fileManagerVisible: true, sidebarVisible: false },
        ui: { sidebarView: "search" },
      },
    });
    fixtureRoot = fixture.root;
    configDirectory = fixture.configDirectory;
    const app = await attach(
      requireInitialized(configDirectory, "config directory"),
      rendererEvents,
    );
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    const editorPage = await findEditorPage(browser, this.timeout());

    await editorPage.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
    await editorPage.locator(VIEW).waitFor({ timeout: 60_000 });
    await editorPage.setViewportSize({ width: 1500, height: 950 });
    page = editorPage;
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

  it("searches as the query is typed and reads out what it found, one line per match", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await search(activePage, TERM, /3 results in 2 files/);
    assert.deepEqual(
      (await activePage.locator(`${FILE_ROW} .file-match-name`).allTextContents()).sort(),
      ["categories.md", "sage.md"],
      "one row per file, named by its file",
    );
    assert.equal(
      await fileRow(activePage, "sage.md").locator(".file-match-count").innerText(),
      "2",
      "the badge counts that file's matches",
    );

    const firstSageMatch = matchRowAt(activePage, "sage.md", 3);
    assert.equal(await firstSageMatch.locator(".match-before").innerText(), "Compute the maximal ");
    assert.equal(await firstSageMatch.locator(".match-inside").innerText(), TERM);
    assert.equal(await firstSageMatch.locator(".match-after").innerText(), " with Sage.");
    screenshots.set("results.png", await activePage.screenshot());
  });

  it("shows what the replacement would do before anything is replaced", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await activePage.locator(ACTION("toggle-replace")).click();
    await activePage.locator(REPLACEMENT).fill(REPLACES_WITH);
    const firstSageMatch = matchRows(activePage, "sage.md").first();
    await waitUntil(
      async () => (await firstSageMatch.locator(".match-replace").count()) === 1,
      "the row to show the replacement",
    );
    assert.equal(await firstSageMatch.locator(".match-replace").innerText(), REPLACES_WITH);
    assert.match(
      await editorText(activePage),
      /subgroupoid/,
      "the document is untouched while it is only a preview",
    );
    screenshots.set("replace-preview.png", await activePage.screenshot());
  });

  it("narrows the search with the matching options and the file globs", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await search(activePage, "core", /3 results in 2 files/);
    await activePage.locator(TOGGLE("match-case")).click();
    await search(activePage, "Core", /1 result in 1 file/);
    await activePage.locator(TOGGLE("match-case")).click();

    await search(activePage, "group", /3 results in 2 files/);
    await activePage.locator(TOGGLE("whole-word")).click();
    await waitUntil(
      async () => /No results found/.test(await activePage.locator(MESSAGE).innerText()),
      "no whole-word match for a word inside another",
    );
    await activePage.locator(TOGGLE("whole-word")).click();

    await activePage.locator(TOGGLE("regex")).click();
    await search(activePage, "sub\\w+oid", /3 results in 2 files/);
    await activePage.locator(TOGGLE("regex")).click();

    await activePage.locator(ACTION("toggle-details")).click();
    await activePage.locator(`${VIEW} input[name="files-to-exclude"]`).fill("computation/**");
    await search(activePage, TERM, /1 result in 1 file/);
    await activePage.locator(`${VIEW} input[name="files-to-exclude"]`).fill("");
    await search(activePage, TERM, /3 results in 2 files/);
    screenshots.set("search-details.png", await activePage.screenshot());
  });

  it("previews every match before Replace All changes a file, and changes nothing on Cancel (#6)", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await activePage.locator(REPLACEMENT).fill(REPLACES_WITH);
    await activePage.locator(`${VIEW} ${ACTION("replace-all")}`).click();
    const preview = activePage.locator(PREVIEW);
    await preview.waitFor({ state: "visible", timeout: 10_000 });
    screenshots.set("replace-all-preview-light.png", await activePage.screenshot());
    await activePage.evaluate(() => document.body.classList.add("dark"));
    screenshots.set("replace-all-preview-dark.png", await activePage.screenshot());
    await activePage.evaluate(() => document.body.classList.remove("dark"));
    assert.match(
      await preview.locator(".description").innerText(),
      /3 occurrences across 2 files/,
      "the preview says what the author asked for",
    );
    assert.deepEqual(await previewRows(activePage), [
      {
        documentPath: closedFile(),
        changes: [
          {
            before: "Compute the maximal subgroupoid with Sage.",
            after: "Compute the maximal subcategory with Sage.",
          },
          {
            before: "Every subgroupoid here is finite.",
            after: "Every subcategory here is finite.",
          },
        ],
      },
      {
        documentPath: openFile(),
        changes: [{ before: "The maximal subgroupoid.", after: "The maximal subcategory." }],
      },
    ]);

    await preview.locator("[data-cancel]").click();
    await preview.waitFor({ state: "detached", timeout: 10_000 });
    await delay(1000);
    assert.match(await editorText(activePage), /subgroupoid/, "Cancel leaves the open document");
    assert.equal(
      (await readFile(closedFile(), "utf-8")).includes(REPLACES_WITH),
      false,
      "Cancel leaves the closed file",
    );
  });

  it("replaces every match once the owner applies: the open document in its editor and on disk, the closed file on disk", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await activePage.locator(REPLACEMENT).fill(REPLACES_WITH);
    await activePage.locator(`${VIEW} ${ACTION("replace-all")}`).click();
    assert.deepEqual(await answerPreview(activePage, "apply"), [closedFile(), openFile()]);

    await waitUntil(
      async () =>
        /subcategory/.test(await editorText(activePage)) &&
        !/subgroupoid/.test(await editorText(activePage)),
      "the open document to change in its editor",
    );
    await waitUntil(
      async () => (await readFile(closedFile(), "utf-8")).includes(REPLACES_WITH),
      "the closed file to change on disk",
    );
    await waitUntil(
      async () => (await readFile(openFile(), "utf-8")).includes(REPLACES_WITH),
      "the open document to be saved",
    );
    await waitUntil(
      async () => /No results found/.test(await activePage.locator(MESSAGE).innerText()),
      "the results to refresh with nothing left",
    );
    screenshots.set("after-replace-all.png", await activePage.screenshot());
  });

  it("undoes the last replace from the view", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await undoReplace(activePage);
    await waitUntil(
      async () =>
        /subgroupoid/.test(await editorText(activePage)) &&
        !/subcategory/.test(await editorText(activePage)),
      "the open document to come back",
    );
    await waitUntil(
      async () => (await readFile(closedFile(), "utf-8")).includes(TERM),
      "the closed file to come back",
    );
    await search(activePage, TERM, /3 results in 2 files/);
  });

  it("takes the replace back with one undo in the document, in the closed file too (#346)", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await activePage.locator(REPLACEMENT).fill(REPLACES_WITH);
    await activePage.locator(`${VIEW} ${ACTION("replace-all")}`).click();
    await answerPreview(activePage, "apply");
    await waitUntil(
      async () => (await readFile(openFile(), "utf-8")).includes(REPLACES_WITH),
      "the open document to be saved",
    );

    await activePage.locator(".cm-line").first().click();
    await activePage.keyboard.press("Control+z");
    await waitUntil(
      async () => !/subcategory/.test(await editorText(activePage)),
      "the undo in the open document",
    );
    await waitUntil(
      async () => !(await readFile(closedFile(), "utf-8")).includes(REPLACES_WITH),
      "the closed file to come back",
    );

    // The Undo of the view is for the same step, which nothing has any more.
    await undoReplace(activePage);
    assert.match(await editorText(activePage), /subgroupoid/);
    await search(activePage, TERM, /3 results in 2 files/);
    await activePage.locator(".cm-line").first().click();
    await activePage.keyboard.press("Control+s");
    await waitUntil(
      async () => (await readFile(openFile(), "utf-8")).includes(TERM),
      "the open document to be saved",
    );
  });

  it("replaces one file's matches from its row, and one match from its own", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await activePage.locator(REPLACEMENT).fill(REPLACES_WITH);
    await clickRowAction(fileRow(activePage, "sage.md"), "replace-file");
    await waitUntil(async () => {
      const text = await readFile(closedFile(), "utf-8");
      return [...text.matchAll(/subcategory/g)].length === 2 && !text.includes(TERM);
    }, "both matches of the closed file to change");
    assert.match(await editorText(activePage), /subgroupoid/, "the other file is untouched");
    await search(activePage, TERM, /1 result in 1 file/);

    await undoReplace(activePage);
    await search(activePage, TERM, /3 results in 2 files/);

    await activePage.locator(REPLACEMENT).fill(REPLACES_WITH);
    await clickRowAction(matchRows(activePage, "sage.md").first(), "replace-match");
    await waitUntil(async () => {
      const text = await readFile(closedFile(), "utf-8");
      return (
        [...text.matchAll(/subcategory/g)].length === 1 &&
        [...text.matchAll(/subgroupoid/g)].length === 1
      );
    }, "exactly one match of the closed file to change");
    await search(activePage, TERM, /2 results in 2 files/);
    screenshots.set("after-replace-match.png", await activePage.screenshot());
  });

  it("leaves a dismissed row out of the replace", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await undoReplace(activePage);
    await search(activePage, TERM, /3 results in 2 files/);

    await clickRowAction(fileRow(activePage, "sage.md"), "dismiss-file");
    await waitUntil(
      async () => (await fileRow(activePage, "sage.md").count()) === 0,
      "the dismissed file to leave the results",
    );
    assert.equal(
      await activePage.locator(`${FILE_ROW}:visible`).count(),
      1,
      "the other file stays",
    );

    await activePage.locator(REPLACEMENT).fill(REPLACES_WITH);
    await activePage.locator(`${VIEW} ${ACTION("replace-all")}`).click();
    assert.deepEqual(
      await answerPreview(activePage, "apply"),
      [openFile()],
      "the preview leaves the dismissed file out",
    );
    await waitUntil(
      async () => /subcategory/.test(await editorText(activePage)),
      "the file that stayed to be replaced",
    );
    assert.equal(
      (await readFile(closedFile(), "utf-8")).includes(TERM),
      true,
      "the dismissed file is untouched",
    );
    screenshots.set("after-dismiss.png", await activePage.screenshot());
  });

  it("says why a regular expression the engine refused found nothing, instead of reading out an empty search", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await activePage.locator(QUERY).fill("sub(");
    await activePage.locator(TOGGLE("regex")).click();
    assert.equal(
      await activePage.locator(TOGGLE("regex")).getAttribute("aria-pressed"),
      "true",
      "the expression has to be read as one for this to prove anything",
    );
    await waitUntil(
      async () =>
        await activePage
          .locator(MESSAGE)
          .evaluate((el) => el.classList.contains("search-message-error")),
      `the view to read the refused expression as an error (it reads "${await activePage.locator(MESSAGE).innerText()}")`,
    );
    const reported = await activePage.locator(MESSAGE).innerText();
    assert.notEqual(
      reported.trim(),
      "No results found.",
      "an expression the engine refused is not a search that found nothing",
    );
    screenshots.set("search-invalid-regex.png", await activePage.screenshot());

    await activePage.locator(TOGGLE("regex")).click();
    await search(activePage, TERM, /result/);
  });

  it("searches the other files and names the file that it cannot read", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await chmod(closedFile(), 0o000);
    await assert.rejects(
      readFile(closedFile(), "utf-8"),
      "the fixture file must really be unreadable for this to prove anything",
    );

    // sage.md is before categories.md in the order of the workspace: the
    // search reads the file that it cannot read first.
    // The view shows no message while a search runs, and the search of the
    // case before can end after this one starts. The wait is therefore for
    // a message of this search: its count, or an error.
    await activePage.locator(QUERY).fill("");
    await activePage.locator(QUERY).fill(IN_BOTH_FILES);
    const refused = activePage.locator(`${MESSAGE}.search-message-error`);
    const counted = activePage.locator(MESSAGE, { hasText: /^1 result in 1 file/ });
    await waitUntil(
      async () => (await refused.count()) + (await counted.count()) > 0,
      "the search to end with a message",
    );
    screenshots.set("search-unreadable-file.png", await activePage.screenshot());
    assert.deepEqual(
      // The list keeps the rows that it recycles in the document, hidden.
      await activePage.locator(`${FILE_ROW}:visible .file-match-name`).allTextContents(),
      ["categories.md"],
      "the file that can be read is searched",
    );
    assert.match(
      await activePage.locator(MESSAGE).innerText(),
      /1 result in 1 file/,
      "the count is that of the files that were searched",
    );
    const notSearched = activePage.locator(NOT_SEARCHED);
    assert.equal(await notSearched.count(), 1, "the view says that a file was not searched");
    assert.match(await notSearched.innerText(), /sage\.md/, "the view names the file");

    // The file can be read again: the next search reads it, and the view
    // names no file.
    await chmod(closedFile(), 0o644);
    await activePage.locator(QUERY).fill("");
    await search(activePage, IN_BOTH_FILES, /2 results in 2 files/);
    assert.equal(await notSearched.count(), 0, "each file was searched");
  });

  it("searches the other files and names the folder that it cannot list (#210)", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const folder = path.dirname(closedFile());
    await chmod(folder, 0o000);
    try {
      await assert.rejects(
        readFile(closedFile(), "utf-8"),
        "the fixture folder must really refuse its content for this to prove anything",
      );
      const unlisted = activePage.locator(NOT_SEARCHED, { hasText: /1 folder was not searched/ });
      await searchAgainUntil(
        activePage,
        IN_BOTH_FILES,
        async () => (await unlisted.count()) > 0,
        "the search to name the folder that it cannot list",
      );
      assert.match(
        await activePage.locator(MESSAGE).innerText(),
        /^1 result in 1 file/,
        "the count is that of the files that were searched",
      );
      screenshots.set("search-unlistable-folder.png", await activePage.screenshot());
      assert.deepEqual(
        await activePage.locator(`${FILE_ROW}:visible .file-match-name`).allTextContents(),
        ["categories.md"],
        "the file beside the folder is searched",
      );
      const notSearched = activePage.locator(NOT_SEARCHED);
      assert.equal(await notSearched.count(), 1, "the view says that a folder was not searched");
      assert.match(
        await notSearched.innerText(),
        /^1 folder was not searched:\s+computation/,
        "the view names the folder as a folder",
      );
    } finally {
      await chmod(folder, 0o755);
    }
    await searchAgainUntil(
      activePage,
      IN_BOTH_FILES,
      async () =>
        /2 results in 2 files/.test(await activePage.locator(MESSAGE).innerText()) &&
        (await activePage.locator(NOT_SEARCHED).count()) === 0,
      "the search to find the files of the folder again, with no folder left out",
    );
  });
});
