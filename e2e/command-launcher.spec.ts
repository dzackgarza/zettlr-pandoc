/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Command launcher e2e (PLAN-command-launcher, M3)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Drives the assembled app's Ctrl+P command launcher by
 *                  keyboard only and asserts effects, never visibility: the
 *                  sidebar toggle leaves the DOM and flips its config value,
 *                  Insert › Footnote lands a marker at the cursor, Search
 *                  references moves the cursor to the definition's line in
 *                  the defining document, Escape returns focus to where it
 *                  was.
 *
 *                  Ctrl+P and Ctrl+Shift+P are keys of the application menu
 *                  (#202): the editor has no binding of its own for them.
 *                  Electron's application-menu accelerators do not fire
 *                  from keys synthesised over CDP, so a test that presses
 *                  one presses the key of the X server (xdotool) in the
 *                  main window. The other tests open the launcher by
 *                  clicking the View menu item, through the same
 *                  click-menu-item IPC the custom menubar uses; the
 *                  serialised menu proves the item carries the key.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { type ChildProcess, execFile } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { type Browser, type Locator, type Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createWorkspaceFixture,
  delay,
  findEditorPage,
  findMenuNode,
  preserveArtifacts,
  REPO_ROOT,
  readApplicationMenu,
  requireInitialized,
  shutdown,
} from "./support/electron-app";
import { pressKey, windowOfPage } from "./support/native-dialog";
import { saveDocument } from "./support/save-document";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-command-launcher-e2e-latest");

const LAUNCHER = "[data-command-launcher]";
const LAUNCHER_INPUT = `${LAUNCHER} [data-command-launcher-input]`;
const HIGHLIGHTED_ROW = `${LAUNCHER} [data-launcher-row][data-highlighted]`;
const NAVIGATION_SIDEBAR = "#navigation-sidebar";
const FILTER_INPUT = "#navigation-sidebar .chrome-filter-input";
const LAUNCHER_MENU_ITEM = "menu.command_launcher";
const execFileAsync = promisify(execFile);

/** Opens the launcher the way the accelerator would: by clicking its menu item. */
async function openLauncherFromMenu(page: Page): Promise<void> {
  await page.evaluate((id) => {
    window.ipc.send("menu-provider", { command: "click-menu-item", payload: id });
  }, LAUNCHER_MENU_ITEM);
  await page.locator(LAUNCHER_INPUT).waitFor({ state: "visible", timeout: 10_000 });
}

async function findPreferencesPage(browser: Browser, timeoutMs = 20_000): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().includes("/preferences/"));
    if (page !== undefined) {
      return page;
    }
    await delay(100);
  }
  throw new Error("Preferences window did not open");
}

function readConfig(page: Page): Promise<{ fileManagerVisible: boolean }> {
  return page.evaluate(() => {
    const config: unknown = window.config.get();
    if (typeof config !== "object" || config === null || !("window" in config)) {
      throw new Error("The config provider returned no window section");
    }
    const windowSection: unknown = config.window;
    if (
      typeof windowSection !== "object" ||
      windowSection === null ||
      !("fileManagerVisible" in windowSection) ||
      typeof windowSection.fileManagerVisible !== "boolean"
    ) {
      throw new Error("The config provider returned no window.fileManagerVisible boolean");
    }
    return { fileManagerVisible: windowSection.fileManagerVisible };
  });
}

/**
 * The active document's editor. Every open tab keeps its initialized editor
 * mounted and hides the inactive ones, so the active document is the one
 * visible `.cm-content`, not the first in document order.
 */
function activeEditor(page: Page): Locator {
  return page.locator(".cm-content").filter({ visible: true });
}

function readEditorDocument(page: Page): Promise<string> {
  return activeEditor(page).evaluate((content) => {
    const tile = (
      content as HTMLElement & {
        cmTile?: { root?: { view?: { state?: { doc?: { toString(): string } } } } };
      }
    ).cmTile;
    const text = tile?.root?.view?.state?.doc?.toString();
    if (text === undefined) {
      throw new Error("Could not read the active CodeMirror document state");
    }
    return text;
  });
}

function readCursorLine(page: Page): Promise<number> {
  return activeEditor(page).evaluate((content) => {
    const tile = (
      content as HTMLElement & {
        cmTile?: {
          root?: {
            view?: {
              state?: {
                doc: { lineAt(pos: number): { number: number } };
                selection: { main: { head: number } };
              };
            };
          };
        };
      }
    ).cmTile;
    const state = tile?.root?.view?.state;
    if (state === undefined) {
      throw new Error("Could not read the active CodeMirror selection");
    }
    return state.doc.lineAt(state.selection.main.head).number;
  });
}

/** Places the editor cursor at an offset and focuses the editor. */
async function placeCursor(page: Page, offset: number): Promise<void> {
  await activeEditor(page).evaluate((content, anchor) => {
    const tile = (
      content as HTMLElement & {
        cmTile?: {
          root?: {
            view?: { dispatch(spec: { selection: { anchor: number } }): void; focus(): void };
          };
        };
      }
    ).cmTile;
    const view = tile?.root?.view;
    if (view === undefined) {
      throw new Error("Could not reach the active CodeMirror view");
    }
    view.dispatch({ selection: { anchor } });
    view.focus();
  }, offset);
}

/** Puts the focus outside the editor, in the sidebar's filter input. */
async function focusOutsideEditor(page: Page): Promise<void> {
  await page.locator(FILTER_INPUT).focus({ timeout: 30_000 });
}

async function typeAndWaitForHighlight(page: Page, query: string, label: string): Promise<void> {
  await page.locator(LAUNCHER_INPUT).fill(query);
  await page.locator(HIGHLIGHTED_ROW, { hasText: label }).waitFor({ timeout: 10_000 });
}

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
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

describe("the Ctrl+P command launcher", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let fixtureRoot: string | undefined;
  let page: Page | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createWorkspaceFixture("zettlr-command-launcher-e2e-", {
      workspaceSource: path.join(REPO_ROOT, "test", "fixtures", "quarto-book"),
      activeDocument: "index.md",
      config: {
        darkMode: false,
        window: { fileManagerVisible: true, sidebarVisible: true },
      },
    });
    fixtureRoot = fixture.root;
    const workspaceRoot = path.join(fixture.root, "workspace");
    await execFileAsync("git", ["init", "-q", workspaceRoot]);
    await writeFile(
      path.join(workspaceRoot, "justfile"),
      [
        "# Run a parameterless fixture check",
        "[group('checks')]",
        "fixture-check:",
        "  @echo fixture-check",
        "",
        "# Run a fixture check with one argument",
        "fixture-with-arg name:",
        "  @echo {{name}}",
        "",
        "[private]",
        "fixture-hidden:",
        "  @true",
        "",
      ].join("\n"),
    );
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(browser, this.timeout());

    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
    await page.locator(FILTER_INPUT).waitFor({ state: "visible", timeout: 60_000 });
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

  it("carries Ctrl+P on a View menu item that opens the launcher from file-tree focus", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const menu = await readApplicationMenu(activePage);
    const viewMenu = findMenuNode(menu, "view-menu");
    assert.ok(viewMenu?.submenu !== undefined, "the View menu must be serialised");
    const item = findMenuNode(viewMenu.submenu, LAUNCHER_MENU_ITEM);
    assert.ok(item !== undefined, "the View menu must carry the command launcher item");
    assert.equal(item.accelerator, "CmdOrCtrl+P", "the launcher item must own Ctrl+P");
    const fileItem = findMenuNode(viewMenu.submenu, "menu.file_launcher");
    assert.ok(fileItem !== undefined, "the View menu must carry the quick-file item");
    assert.equal(
      fileItem.accelerator,
      "CmdOrCtrl+Shift+P",
      "the quick-file item must own Ctrl+Shift+P",
    );

    await focusOutsideEditor(activePage);
    await openLauncherFromMenu(activePage);
    assert.equal(await activePage.locator(LAUNCHER).count(), 1, "exactly one launcher opens");
    screenshots.set("launcher-root.png", await activePage.screenshot());

    await activePage.keyboard.press("Escape");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });
    const focusReturned = await activePage
      .locator(FILTER_INPUT)
      .evaluate((element) => element === document.activeElement);
    assert.ok(focusReturned, "Escape must return the focus to the filter input that had it");
  });

  it("exposes the three desktop file actions through the File menu and Ctrl+P search", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const menu = await readApplicationMenu(activePage);
    const fileMenu = findMenuNode(menu, "file-menu");
    assert.ok(fileMenu?.submenu !== undefined, "the File menu must be serialised");
    const expected = [
      ["menu.open_terminal_here", "Open terminal here"],
      ["menu.open_file_externally", "Open file in external editor"],
      ["menu.open_file_browser_here", "Open file browser here"],
    ] as const;
    for (const [id, label] of expected) {
      const item = findMenuNode(fileMenu.submenu, id);
      assert.equal(item?.label, label, `${id} must be a File-menu command`);

      await focusOutsideEditor(activePage);
      await openLauncherFromMenu(activePage);
      await typeAndWaitForHighlight(activePage, label.toLowerCase(), label);
      await activePage.keyboard.press("Escape");
      await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });
    }
  });

  it("indexes menu breadcrumbs and deep-links the real Preferences schema", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const activeBrowser = requireInitialized(browser, "The browser must be initialized");

    // Parent-menu labels are search terms, not merely decoration. This is a
    // command from File whose visible leaf does not itself contain "File".
    await focusOutsideEditor(activePage);
    await openLauncherFromMenu(activePage);
    await typeAndWaitForHighlight(activePage, "file rename", "Rename file");
    await activePage.keyboard.press("Escape");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });

    // Preferences is a browsable first-class source. The catalogue is derived
    // from the actual form schemas, so representative settings across unrelated
    // sections must all be present rather than a small hand-authored shortlist.
    await openLauncherFromMenu(activePage);
    await typeAndWaitForHighlight(activePage, "preferences", "Preferences");
    await activePage.keyboard.press("Enter");
    for (const model of [
      "darkModeEditor",
      "editor.fontSize",
      "editor.lint.languageTool.active",
      "zkn.idGen",
      "export.cslStyle",
      "fileNameDisplay",
      "shortcuts.ui.next-tab",
    ]) {
      assert.ok(
        (await activePage.locator(`${LAUNCHER} [data-preference-model="${model}"]`).count()) > 0,
        `Preferences index must expose ${model}`,
      );
    }
    await activePage.keyboard.press("Escape");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });

    // Search aliases include the schema path, label, model name and option
    // labels. Selecting a result opens the separate Preferences renderer at
    // the actual control, not just the generic Preferences window.
    await openLauncherFromMenu(activePage);
    await activePage.locator(LAUNCHER_INPUT).fill("preferences editor font size");
    const fontSizeRow = activePage.locator(
      `${LAUNCHER} [data-preference-model="editor.fontSize"][data-highlighted]`,
    );
    await fontSizeRow.waitFor({ timeout: 10_000 });
    await activePage.keyboard.press("Enter");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });

    const preferencesPage = await findPreferencesPage(activeBrowser);
    const fontSize = preferencesPage.locator('[id="field-input-editor.fontSize"]');
    await fontSize.waitFor({ state: "visible", timeout: 20_000 });
    await preferencesPage.waitForFunction(() => {
      const input = document.getElementById("field-input-editor.fontSize");
      return input !== null && document.activeElement === input;
    });
    assert.match(await preferencesPage.locator("body").innerText(), /Editor/);
    await preferencesPage.close();
  });

  it("edits registered shortcuts in a searchable keybindings table", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const activeBrowser = requireInitialized(browser, "The browser must be initialized");

    await openLauncherFromMenu(activePage);
    await activePage.locator(LAUNCHER_INPUT).fill("preferences shortcuts annotate");
    await activePage
      .locator(
        `${LAUNCHER} [data-preference-model="shortcuts.editor.annotate-selection"][data-highlighted]`,
      )
      .waitFor({ timeout: 10_000 });
    await activePage.keyboard.press("Enter");
    const preferencesPage = await findPreferencesPage(activeBrowser);
    try {
      const search = preferencesPage.locator("[data-keybindings-search]");
      await search.waitFor({ state: "visible", timeout: 20_000 });

      const headers = await preferencesPage
        .locator("[data-keybindings-table] [role=columnheader]")
        .allTextContents();
      assert.deepEqual(headers, ["Command", "Keybinding", "When", "Source", "Actions"]);
      await search.scrollIntoViewIfNeeded();
      screenshots.set("keyboard-shortcuts.png", await preferencesPage.screenshot());

      // The setting opens at its command with the keyboard in the search field: a
      // key that is pressed now must not become the new shortcut (#301).
      await preferencesPage.waitForFunction(
        () => document.activeElement?.matches("[data-keybindings-search]") === true,
      );
      assert.equal(await search.inputValue(), "annotate-selection");
      assert.equal(await preferencesPage.locator("[data-keybinding-capture]").count(), 0);

      await search.fill("annotate");
      const row = preferencesPage.locator('[data-command-id="annotate-selection"]');
      await row.waitFor({ state: "visible" });
      assert.equal(await preferencesPage.locator("[data-keybinding-row]").count(), 1);
      assert.match(await row.innerText(), /Annotate for AI/);
      assert.match(await row.innerText(), /editorHasSelection/);
      assert.match(await row.innerText(), /Default/);

      await row.locator("[data-edit-keybinding]").click();
      const capture = row.locator("[data-keybinding-capture]");
      await capture.press("Control+Shift+1");
      await capture.press("Enter");
      assert.match(await row.innerText(), /User/);
      assert.match(await row.innerText(), /Ctrl/i);

      await row.locator("[data-reset-keybinding]").click();
      assert.match(await row.innerText(), /Default/);
      assert.match(await row.innerText(), /Unassigned/);

      // The default key of Go Back ends in "-", the character that also
      // parts the modifiers of the key name (#202).
      await search.fill("nav-history-back");
      const back = preferencesPage.locator('[data-command-id="nav-history-back"]');
      await back.waitFor({ state: "visible" });
      const keys = await back.locator(".keybinding-cell kbd").allTextContents();
      assert.equal(keys.at(-1), "-", `the row shows the keys ${JSON.stringify(keys)}`);
    } finally {
      await preferencesPage.close();
    }
  });

  it("discovers the workspace Git root and browses its public Justfile recipes", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await focusOutsideEditor(activePage);
    await openLauncherFromMenu(activePage);
    await typeAndWaitForHighlight(activePage, "justfile", "Justfile commands");
    await activePage.keyboard.press("Enter");

    await activePage
      .locator(`${LAUNCHER} [data-just-recipe="fixture-check"]`)
      .waitFor({ timeout: 10_000 });
    assert.equal(
      await activePage.locator(`${LAUNCHER} [data-just-recipe="fixture-hidden"]`).count(),
      0,
      "private Just recipes must not be exposed",
    );

    await activePage.locator(LAUNCHER_INPUT).fill("fixture-with-arg");
    await activePage
      .locator(`${LAUNCHER} [data-just-recipe="fixture-with-arg"][data-highlighted]`)
      .waitFor({ timeout: 10_000 });
    await activePage.keyboard.press("Enter");
    await activePage
      .locator(`${LAUNCHER} [data-just-recipe-arguments]`)
      .waitFor({ timeout: 10_000 });
    await activePage.locator(LAUNCHER_INPUT).fill('"two words"');
    await activePage.keyboard.press("Escape");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });
  });

  it("names the repository whose justfile Just cannot read, with the cause", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const root = requireInitialized(fixtureRoot, "The fixture must be initialized");
    const justfile = path.join(root, "workspace", "justfile");
    const readable = await readFile(justfile, "utf8");
    await writeFile(justfile, `${readable}\nfixture-broken:\n  @echo {{ unclosed\n`);

    await focusOutsideEditor(activePage);
    await openLauncherFromMenu(activePage);
    await activePage.locator(LAUNCHER_INPUT).fill("justfile");
    await waitUntil(
      async () =>
        (await activePage
          .locator(`${LAUNCHER} [data-launcher-row]`, { hasText: "Justfile commands" })
          .count()) > 0,
      "the Justfile commands group while the justfile does not parse",
      10_000,
    );
    await typeAndWaitForHighlight(activePage, "justfile", "Justfile commands");
    await activePage.keyboard.press("Enter");

    const unlisted = activePage.locator(`${LAUNCHER} [data-row-kind="just-unlisted"]`);
    await unlisted.waitFor({ timeout: 10_000 });
    screenshots.set("launcher-justfile-unlisted.png", await activePage.screenshot());
    const workspaceRoot = (
      await execFileAsync("git", [
        "-C",
        path.join(root, "workspace"),
        "rev-parse",
        "--show-toplevel",
      ])
    ).stdout.trim();
    assert.equal(await unlisted.getAttribute("data-just-repository"), workspaceRoot);
    // The row shows the first line of the diagnosis of Just, and its title the
    // whole diagnosis with the line of the justfile.
    assert.match(
      await unlisted.innerText(),
      /workspace: Just did not list the recipes: .*unterminated interpolation/,
    );
    assert.ok(
      (await unlisted.getAttribute("title"))?.includes("@echo {{ unclosed"),
      "the title of the row gives the diagnosis of Just",
    );
    assert.equal(
      await unlisted.getAttribute("data-disabled"),
      "",
      "a repository without recipes is no command to run",
    );
    assert.equal(
      await activePage.locator(`${LAUNCHER} [data-row-kind="just-recipe"]`).count(),
      0,
      "a justfile that does not parse lists no recipe",
    );

    await activePage.keyboard.press("Escape");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });
    await writeFile(justfile, readable);
  });

  it("toggles the sidebar off and on through a typed command", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    await focusOutsideEditor(activePage);
    await openLauncherFromMenu(activePage);
    await typeAndWaitForHighlight(activePage, "sidebar", "Toggle Sidebar");
    await activePage.keyboard.press("Enter");
    await activePage.locator(NAVIGATION_SIDEBAR).waitFor({ state: "hidden", timeout: 10_000 });
    await waitUntil(
      async () => !(await readConfig(activePage)).fileManagerVisible,
      "window.fileManagerVisible to become false",
    );

    await openLauncherFromMenu(activePage);
    await typeAndWaitForHighlight(activePage, "sidebar", "Toggle Sidebar");
    await activePage.keyboard.press("Enter");
    await activePage.locator(NAVIGATION_SIDEBAR).waitFor({ state: "attached", timeout: 10_000 });
    await waitUntil(
      async () => (await readConfig(activePage)).fileManagerVisible,
      "window.fileManagerVisible to become true",
    );
  });

  it("inserts a footnote at the cursor through the Insert submenu, opened with the real Ctrl+P from the editor", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const before = await readEditorDocument(activePage);
    const cursor = before.indexOf("\n"); // the end of the first line, `# Lattice Notes`
    assert.ok(cursor > 0, "the fixture document must have a first line");
    await placeCursor(activePage, cursor);

    await pressKey(await windowOfPage(activePage), "ctrl+p");
    await activePage.locator(LAUNCHER_INPUT).waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(
      await activePage.locator(LAUNCHER).count(),
      1,
      "the menu key opens exactly one launcher",
    );

    await typeAndWaitForHighlight(activePage, "insert", "Insert");
    await activePage.keyboard.press("Enter");
    await typeAndWaitForHighlight(activePage, "foot", "Footnote");
    screenshots.set("launcher-insert-footnote.png", await activePage.screenshot());
    await activePage.keyboard.press("Enter");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });

    await waitUntil(
      async () => (await readEditorDocument(activePage)).slice(cursor, cursor + 4) === "[^1]",
      "the footnote marker at the cursor",
    );
    const after = await readEditorDocument(activePage);
    assert.equal(
      after.slice(0, cursor),
      before.slice(0, cursor),
      "the text before the cursor is untouched",
    );

    // Save the edited fixture document so the app can shut down without a
    // native "unsaved changes" prompt the harness cannot answer.
    const indexPath = path.join(
      requireInitialized(fixtureRoot, "fixture"),
      "workspace",
      "index.md",
    );
    await saveDocument(activePage, indexPath);
    const saved = await readFile(indexPath, "utf8");
    assert.equal(
      saved.slice(cursor, cursor + 4),
      "[^1]",
      "the saved document carries the footnote marker",
    );
  });

  it("folds, unfolds and transforms the text with commands that no menu item has (#301)", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const run = async (query: string, label: string): Promise<void> => {
      await openLauncherFromMenu(activePage);
      await typeAndWaitForHighlight(activePage, query, label);
      await activePage.keyboard.press("Enter");
      await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });
    };
    const before = await readEditorDocument(activePage);
    await placeCursor(activePage, 0);
    const folded = activeEditor(activePage).locator(".cm-foldPlaceholder");

    await run("fold all", "Fold all");
    await folded.first().waitFor({ state: "visible", timeout: 10_000 });
    await run("unfold all", "Unfold all");
    await folded.first().waitFor({ state: "detached", timeout: 10_000 });
    assert.equal(await readEditorDocument(activePage), before, "folding changes no text");

    // The command acts on the selection the author left, and the editor has the
    // keyboard again: the undo key takes the change back.
    const word = /[a-z]{4,}/.exec(before.slice(before.indexOf("\n")));
    assert.ok(word !== null, "the fixture document must have a word");
    const start = before.indexOf("\n") + word.index;
    await placeCursor(activePage, start);
    for (const _ of word[0]) {
      await activePage.keyboard.press("Shift+ArrowRight");
    }
    await run("title case", "To title case");
    const titled = `${word[0][0].toUpperCase()}${word[0].slice(1)}`;
    await waitUntil(
      async () =>
        (await readEditorDocument(activePage)).slice(start, start + titled.length) === titled,
      "the selected word in title case",
    );
    await activePage.keyboard.press("Control+z");
    await waitUntil(
      async () => (await readEditorDocument(activePage)) === before,
      "the undo of the transformation",
    );
  });

  it("jumps to a definition in another document through the Search references command", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const formsPath = path.join(
      requireInitialized(fixtureRoot, "fixture"),
      "workspace",
      "foundations",
      "forms.md",
    );
    const formsText = await readFile(formsPath, "utf8");

    await focusOutsideEditor(activePage);
    await openLauncherFromMenu(activePage);
    await typeAndWaitForHighlight(activePage, "references", "Search references");
    await activePage.keyboard.press("Enter");
    await activePage
      .locator(`${LAUNCHER} [data-search-mode="definitions"]`)
      .waitFor({ timeout: 10_000 });
    await activePage.locator(LAUNCHER_INPUT).fill("sec-forms");
    await activePage
      .locator(`${LAUNCHER} [data-launcher-row][data-highlighted][data-reference-key="sec-forms"]`)
      .waitFor({ timeout: 10_000 });
    screenshots.set("launcher-references.png", await activePage.screenshot());
    await activePage.keyboard.press("Enter");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });

    await waitUntil(
      async () => (await readEditorDocument(activePage)) === formsText,
      "the defining document to become active",
    );
    const definitionLine = formsText.slice(0, formsText.indexOf("{#sec-forms}")).split("\n").length;
    await waitUntil(
      async () => (await readCursorLine(activePage)) === definitionLine,
      `the cursor on line ${definitionLine}`,
    );
  });

  it("previews and opens a document block from Ctrl+P", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const targetPath = path.join(
      requireInitialized(fixtureRoot, "fixture"),
      "workspace",
      "foundations",
      "categories.md",
    );
    const targetText = await readFile(targetPath, "utf8");

    await focusOutsideEditor(activePage);
    await openLauncherFromMenu(activePage);
    await typeAndWaitForHighlight(activePage, "Browse document blocks", "Browse document blocks");
    await activePage.keyboard.press("Enter");
    await activePage.locator(`${LAUNCHER} [data-search-mode="browse"]`).waitFor();
    await activePage.locator(LAUNCHER_INPUT).fill("maximal subgroupoid");
    await activePage
      .locator(`${LAUNCHER} [data-launcher-row][data-reference-key="def-core"]`)
      .waitFor();
    const preview = activePage.locator("[data-document-block-preview] [data-reference-excerpt]");
    await preview.locator("p").waitFor();
    const previewText = await preview.textContent();
    assert.ok(previewText !== null);
    assert.match(previewText, /The maximal subgroupoid/);
    screenshots.set("launcher-document-block-preview.png", await activePage.screenshot());

    await activePage.keyboard.press("Enter");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached" });
    await waitUntil(
      async () => (await readEditorDocument(activePage)) === targetText,
      "the selected block's document to become active",
    );
    await waitUntil(
      async () => (await readCursorLine(activePage)) === 1,
      "the cursor on the selected block",
    );
  });

  it("opens the quick-file navigator directly with Ctrl+Shift+P and switches documents", async function () {
    const activePage = requireInitialized(page, "The editor page must be initialized");
    const indexPath = path.join(
      requireInitialized(fixtureRoot, "fixture"),
      "workspace",
      "index.md",
    );
    const indexText = await readFile(indexPath, "utf8");

    await activeEditor(activePage).focus();
    await pressKey(await windowOfPage(activePage), "ctrl+shift+p");
    await activePage.locator(LAUNCHER_INPUT).waitFor({ state: "visible", timeout: 10_000 });
    await activePage
      .locator(`${LAUNCHER} [data-row-kind="file"]`)
      .first()
      .waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(
      await activePage.locator(`${LAUNCHER} [data-row-kind="menu-group"]`).count(),
      0,
      "the quick-file view must not show command-menu groups",
    );

    await activePage.locator(LAUNCHER_INPUT).fill("index");
    await activePage
      .locator(
        `${LAUNCHER} [data-row-kind="file"][data-file-path="${indexPath}"][data-highlighted]`,
      )
      .waitFor({ timeout: 10_000 });
    await activePage.keyboard.press("Enter");
    await activePage.locator(LAUNCHER).waitFor({ state: "detached", timeout: 10_000 });
    await waitUntil(
      async () => (await readEditorDocument(activePage)) === indexText,
      "Ctrl+Shift+P to open index.md",
    );
  });
});
