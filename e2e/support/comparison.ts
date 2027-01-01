import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { EditorView } from "@codemirror/view";
import type { Browser, JSHandle, Locator, Page } from "playwright";
import cases from "../../packages/pandoc-editor/comparison/cases.json";
import {
  type ComparisonCase,
  type ComparisonResult,
  type ComparisonStep,
  type ComparisonTarget,
  comparisonSet,
} from "../../packages/pandoc-editor/comparison/schema";
import type { ConfigJsonValue } from "../../source/app/service-providers/config/config-validation";
import type { ConfigPath } from "../../source/app/service-providers/config/get-config-template";
import { hoverText } from "./editor-hover";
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
} from "./electron-app";
import { leafIds, openInLeaf } from "./panes";

type EditorContentElement = HTMLElement & { cmTile?: { root: { view: EditorView } } };
type Journey =
  ComparisonCase["contract"]["file"] | (typeof OWN_JOURNEYS)[keyof typeof OWN_JOURNEYS];
type SettingValue = ConfigJsonValue;

const TEXTS_DIRECTORY = path.join(REPO_ROOT, "packages/pandoc-editor/comparison/texts");
const PENDING_FIGURE = ".tikz-pending";
const MENU = ".application-menu";
const REFERENCE_SEARCH = ".reference-search-view";
const DIALOG_CANCEL = '[role="dialog"] button:text-is("Cancel")';
const READABILITY_ON = '[data-statusbar-item="readability"][aria-pressed="true"]';
const UNFOLD_ALL_KEY = "Control+Alt+BracketRight";
const MODE_MENU_ITEMS: Record<string, string> = {
  "ControlOrMeta+Alt+t": "menu.toggle_typewriter_mode",
  "ControlOrMeta+j": "menu.toggle_distraction_free",
};
const OWN_JOURNEYS = {
  tables: "tables",
  menu: "menu",
  tikz: "diagrams",
  mermaid: "diagrams",
} as const;
const ACTION_TIMEOUT_MS = 3000;
const RESULT_TIMEOUT_MS = 20_000;
const FIGURE_TIMEOUT_MS = 60_000;
const NO_MENU_WAIT_MS = 300;

async function editorView(page: Page): Promise<JSHandle<EditorView>> {
  return await page.evaluateHandle(() => {
    const view = [
      ...document.querySelectorAll<EditorContentElement>(".main-editor-wrapper .cm-content"),
    ].find((element) => element.checkVisibility())?.cmTile?.root.view;
    if (view === undefined) {
      throw new Error("The window shows no editor");
    }
    return view;
  });
}

async function readSource(page: Page): Promise<string> {
  return await (await editorView(page)).evaluate((view) => view.state.doc.toString());
}

async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function placeCaret(page: Page, line: number, column: number): Promise<void> {
  await (await editorView(page)).evaluate(
    (view, place) => {
      view.dispatch({
        selection: { anchor: view.state.doc.line(place.line).from + place.column - 1 },
        scrollIntoView: true,
      });
      view.focus();
    },
    { line, column },
  );
  await nextFrames(page);
}

function locate(page: Page, target: ComparisonTarget): Locator {
  if ("role" in target) {
    return page.getByRole(target.role, { name: target.name, exact: true });
  }
  if ("text" in target) {
    return page.locator(".cm-content .cm-line", { hasText: target.text });
  }
  return page.locator(target.css);
}

async function hoverTarget(page: Page, target: ComparisonTarget): Promise<void> {
  if ("text" in target) {
    await hoverText(page, target.text);
  } else {
    await locate(page, target).filter({ visible: true }).first().hover();
  }
}

/**
 * The first hover scrolls to the target, and the lines that come into view load
 * their images. An image that loads moves the lines below it, so the pointer goes
 * to the target again after the images have their size.
 */
async function pointAt(page: Page, target: ComparisonTarget): Promise<void> {
  await hoverTarget(page, target);
  const loading = await page
    .locator(".cm-content img")
    .evaluateAll((images: HTMLImageElement[]) => images.filter((image) => !image.complete).length);
  if (loading > 0) {
    await page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLImageElement>(".cm-content img")].every(
        (image) => image.complete,
      ),
    );
    await nextFrames(page);
    await hoverTarget(page, target);
  }
}

async function pressMouse(page: Page, button: "left" | "right"): Promise<void> {
  await page.mouse.down({ button });
  await page.mouse.up({ button });
}

async function chooseItem(page: Page, item: string): Promise<void> {
  const entry = page
    .locator(`${MENU} .menu-item:has(.label:text-is(${JSON.stringify(item)}))`)
    .last();
  await entry.hover();
  if (!(await entry.evaluate((element) => element.classList.contains("submenu")))) {
    await entry.click({ noWaitAfter: true });
  }
}

async function pressKey(page: Page, key: string): Promise<void> {
  const item = MODE_MENU_ITEMS[key];
  if (item === undefined) {
    await page.keyboard.press(key);
    return;
  }
  await page.evaluate((payload) => {
    window.ipc.send("menu-provider", { command: "click-menu-item", payload });
  }, item);
}

/** Chooses Copy as HTML, whose HTML is in the clipboard when Pandoc has written it. */
async function copyAsHtml(page: Page, item: string): Promise<void> {
  await page.evaluate(async () => {
    await navigator.clipboard.writeText("");
  });
  await chooseItem(page, item);
  const deadline = Date.now() + 20_000;
  // The source is in the clipboard at once, and the HTML follows.
  const hasHtml = async (): Promise<boolean> =>
    await page.evaluate(async () =>
      (await navigator.clipboard.read()).some(({ types }) => types.includes("text/html")),
    );
  while (!(await hasHtml())) {
    assert.ok(Date.now() < deadline, "the clipboard got the HTML");
    await delay(100);
  }
}

async function perform(page: Page, step: ComparisonStep): Promise<void> {
  switch (step.do) {
    case "caret":
      await placeCaret(page, step.line, step.column);
      break;
    case "hover":
      await pointAt(page, step.target);
      break;
    case "click":
      await pointAt(page, step.target);
      await pressMouse(page, "left");
      break;
    case "context-menu":
      await pointAt(page, step.target);
      await pressMouse(page, "right");
      break;
    case "mod-click":
    case "shift-click": {
      const modifier = step.do === "mod-click" ? "ControlOrMeta" : "Shift";
      await pointAt(page, step.target);
      await page.keyboard.down(modifier);
      await pressMouse(page, "left");
      await page.keyboard.up(modifier);
      break;
    }
    case "key":
      await pressKey(page, step.key);
      break;
    case "type":
      await page.waitForFunction(
        () => document.activeElement?.matches("[contenteditable=true], input, textarea") === true,
      );
      await page.keyboard.type(step.text);
      break;
    case "choose":
      await (step.item === "Copy as HTML" ? copyAsHtml : chooseItem)(page, step.item);
      break;
  }
}

async function setOption(page: Page, key: string, value: SettingValue): Promise<SettingValue> {
  const change = await page.evaluate(
    async ([name, next]) => ({
      previous: window.config.get(name as ConfigPath),
      refusal: await window.config.submit(name, JSON.parse(next) as SettingValue),
    }),
    [key, JSON.stringify(value)],
  );
  assert.equal(change.refusal, null, `the application takes ${key}`);
  return change.previous;
}

async function expectState<Value>(
  name: string,
  read: () => Promise<Value>,
  expected: Value,
  timeoutMs = RESULT_TIMEOUT_MS,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let seen = await read();
  while (!isDeepStrictEqual(seen, expected) && Date.now() < deadline) {
    await delay(50);
    seen = await read();
  }
  assert.deepEqual(seen, expected, `${name}: ${JSON.stringify(seen)}`);
}

async function targetsWithVisibility(
  page: Page,
  targets: ComparisonTarget[],
  visible: boolean,
): Promise<ComparisonTarget[]> {
  const shown = await Promise.all(
    targets.map(
      async (target) => (await locate(page, target).filter({ visible: true }).count()) > 0,
    ),
  );
  return targets.filter((_target, index) => shown[index] === visible);
}

async function expectResult(
  page: Page,
  expected: ComparisonResult,
  workspace: string,
  addressLog: string,
): Promise<void> {
  const { shows, hides, tooltip, menu, notice, source, opened, clipboard } = expected;
  if (shows !== undefined) {
    await expectState("not shown", () => targetsWithVisibility(page, shows, false), []);
  }
  if (hides !== undefined) {
    await expectState("not hidden", () => targetsWithVisibility(page, hides, true), []);
  }
  if (tooltip !== undefined) {
    await page
      .locator(".cm-tooltip", { hasText: tooltip })
      .filter({ visible: true })
      .first()
      .waitFor();
  }
  if (menu !== undefined) {
    if (menu.length === 0) {
      await page.waitForTimeout(NO_MENU_WAIT_MS);
    }
    const labels = page.locator(MENU).last().locator(".menu-item:not(.separator) .label");
    await expectState("menu", () => labels.allInnerTexts(), menu);
  }
  if (notice !== undefined) {
    await page
      .locator("#zettlr-toast-container .zettlr-toast", { hasText: notice })
      .first()
      .waitFor();
  }
  if (source !== undefined) {
    await expectState("source", () => readSource(page), source);
  }
  if (opened !== undefined) {
    const target = URL.canParse(opened) ? opened : path.join(workspace, opened);
    const tab = page.locator('[role="tab"].active');
    await expectState(
      "opened",
      async () =>
        (await readFile(addressLog, "utf8")).trimEnd() || (await tab.getAttribute("data-path")),
      target,
    );
  }
  if (clipboard !== undefined) {
    const read = () => page.evaluate(() => navigator.clipboard.readText());
    await expectState("clipboard", read, clipboard);
  }
}

async function closeDocument(page: Page, leafId: string, documentPath: string): Promise<void> {
  await page.evaluate(
    async ([leaf, pathInPage]) => {
      const windowId = new URLSearchParams(location.search).get("window_id");
      if (windowId === null) {
        throw new Error("The main window carries no window_id");
      }
      await window.ipc.invoke("documents-provider", {
        command: "close-file",
        payload: { windowId, leafId: leaf, path: pathInPage, edits: [] },
      });
    },
    [leafId, documentPath],
  );
}

async function restoreText(page: Page, text: string): Promise<void> {
  await placeCaret(page, 1, 1);
  await (await editorView(page)).evaluate((view, original) => {
    const current = view.state.doc.toString();
    const shorter = Math.min(current.length, original.length);
    let from = 0;
    while (from < shorter && current[from] === original[from]) {
      from++;
    }
    let kept = 0;
    while (kept < shorter - from && current.at(-1 - kept) === original.at(-1 - kept)) {
      kept++;
    }
    if (current !== original) {
      const insert = original.slice(from, original.length - kept);
      view.dispatch({ changes: { from, to: current.length - kept, insert } });
    }
  }, text);
  await page.keyboard.press(UNFOLD_ALL_KEY);
  await nextFrames(page);
}

async function unsavedTabs(page: Page): Promise<number> {
  const session = await page.context().newCDPSession(page);
  const { result } = await session.send("Runtime.evaluate", {
    expression: "document.querySelectorAll('[role=\"tab\"].modified').length",
    returnByValue: true,
  });
  await session.detach();
  return result.value;
}

function hasOwnJourney(family: string): family is keyof typeof OWN_JOURNEYS {
  return family in OWN_JOURNEYS;
}

function journeyOf(entry: ComparisonCase): Journey {
  const [family] = entry.id.split(".");
  return hasOwnJourney(family) ? OWN_JOURNEYS[family] : entry.contract.file;
}

export function describeComparison(journey: Journey): void {
  const journeyCases = comparisonSet
    .parse(cases)
    .filter((entry) => journeyOf(entry) === journey && entry.access === "edit");
  const artifactDirectory = path.join(tmpdir(), `zettlr-comparison-${journey}-e2e-latest`);

  describe(`comparison ${journey}`, function () {
    process.env.PLAYWRIGHT_SKIP_NAVIGATION_CHECK = "1";
    let appProcess: ChildProcess | undefined;
    let browser: Browser | undefined;
    let editorPage: Page | undefined;
    let fixtureRoot = "";
    let workspace = "";
    let addressLog = "";
    let leafId = "";
    let openText = journeyCases[0].text;
    let changedOptions: [string, SettingValue][] = [];
    let pressedModeKeys: string[] = [];
    let openedDocument: string | undefined;
    let getOutput: () => string = () => "";
    const rendererEvents: string[] = [];
    const screenshots = new Map<string, Buffer>();

    before(async function () {
      const fixture = await createWorkspaceFixture(`zettlr-comparison-${journey}-`, {
        workspaceSource: TEXTS_DIRECTORY,
        activeDocument: openText,
        config: { editor: { autoSave: "immediately" } },
      });
      fixtureRoot = fixture.root;
      workspace = path.dirname(fixture.documentPath);
      addressLog = path.join(fixtureRoot, "opened-addresses");
      const bin = path.join(fixtureRoot, "bin");
      const xdgOpen = path.join(bin, "xdg-open");
      await mkdir(bin);
      await writeFile(xdgOpen, `#!/bin/sh\nprintf '%s\\n' "$1" >> "${addressLog}"\n`, "utf8");
      await chmod(xdgOpen, 0o755);
      await writeFile(addressLog, "", "utf8");

      const app = await attach(fixture.configDirectory, rendererEvents, {
        environment: { PATH: `${bin}:${process.env.PATH}` },
      });
      appProcess = app.appProcess;
      browser = app.browser;
      getOutput = app.getOutput;
      editorPage = await findEditorPage(app.browser, this.timeout());
      editorPage.setDefaultTimeout(ACTION_TIMEOUT_MS);
      await editorPage.evaluate(() => document.fonts.ready.then(() => undefined));
      [leafId] = await leafIds(editorPage);
    });

    after(async function () {
      const page = requireInitialized(editorPage, "The editor page must be initialized");
      await expectState("unsaved documents", () => unsavedTabs(page), 0);
      await shutdown(browser, appProcess);
      await preserveArtifacts(
        artifactDirectory,
        fixtureRoot,
        getOutput(),
        rendererEvents,
        screenshots,
      );
      await rm(fixtureRoot, { recursive: true, force: true });
      console.log(`E2E artifacts: ${artifactDirectory}`);
      assertCleanExit(getOutput());
    });

    async function readText(name: string): Promise<string> {
      return await readFile(path.join(TEXTS_DIRECTORY, name), "utf8");
    }

    async function leaveCase(page: Page): Promise<void> {
      await writeFile(addressLog, "", "utf8");
      await page.mouse.move(0, 0);
      // Escape closes one level of a menu, the innermost submenu first.
      for (let level = (await page.locator(MENU).count()) - 1; level >= 0; level--) {
        await page.keyboard.press("Escape");
        await page.locator(MENU).nth(level).waitFor({ state: "detached" });
      }
      if ((await page.locator(REFERENCE_SEARCH).count()) > 0) {
        await page.keyboard.press("Escape");
        await page.locator(REFERENCE_SEARCH).waitFor({ state: "detached" });
      }
      for (const cancel of await page.locator(DIALOG_CANCEL).all()) {
        await cancel.click();
        await cancel.waitFor({ state: "detached" });
      }
      if (openedDocument !== undefined) {
        await closeDocument(page, leafId, openedDocument);
        await openInLeaf(page, leafId, path.join(workspace, openText));
        openedDocument = undefined;
      }
      await restoreText(page, await readText(openText));
      for (const key of pressedModeKeys) {
        await pressKey(page, key);
      }
      pressedModeKeys = [];
      for (const button of await page.locator(READABILITY_ON).all()) {
        await button.click();
      }
      for (const [key, value] of changedOptions) {
        await setOption(page, key, value);
      }
      if (changedOptions.length > 0) {
        await page.waitForTimeout(150);
      }
      changedOptions = [];
    }

    async function enterCase(page: Page, entry: ComparisonCase): Promise<void> {
      if (entry.text !== openText) {
        await openInLeaf(page, leafId, path.join(workspace, entry.text));
        openText = entry.text;
      }
      const text = await readText(entry.text);
      await expectState("text", () => readSource(page), text);
      const options: [string, SettingValue][] = Object.entries(entry.settings ?? {});
      if (entry.mode === "raw") {
        options.push(["display.renderingMode", "raw"]);
      }
      for (const [key, value] of options) {
        changedOptions.push([key, await setOption(page, key, value)]);
      }
      if (options.length > 0) {
        await page.waitForTimeout(150);
      }
      await placeCaret(page, 1, 1);
      await expectState(
        "figures that compile",
        () => page.locator(PENDING_FIGURE).count(),
        0,
        FIGURE_TIMEOUT_MS,
      );
    }

    for (const entry of journeyCases) {
      it(entry.id, async function () {
        const page = requireInitialized(editorPage, "The editor page must be initialized");
        await leaveCase(page);
        await enterCase(page, entry);
        if (entry.expect.opened !== undefined && !URL.canParse(entry.expect.opened)) {
          openedDocument = path.join(workspace, entry.expect.opened);
        }
        for (const step of entry.steps) {
          await perform(page, step);
          if (step.do === "key" && step.key in MODE_MENU_ITEMS) {
            pressedModeKeys.push(step.key);
          }
          if (step !== entry.steps.at(-1)) {
            await nextFrames(page);
          }
        }
        await expectResult(page, entry.expect, workspace, addressLog);
      });
    }
  });
}
