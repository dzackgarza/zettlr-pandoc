/**
 * The line in edit keeps its place on the screen when a line above it changes
 * its height (#270).
 *
 * An author who leaves the source of an equation for a line below it sees the
 * equation drawn in the place of its source and its preview. An equation above
 * can also take another height while the author writes. In both cases the line
 * with the caret stays where it is.
 */

import { strict as assert } from "node:assert";
import { type ChildProcess } from "node:child_process";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type EditorView } from "@codemirror/view";
import { type Browser, type Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  findEditorPage,
  preserveArtifacts,
  shutdown,
} from "./support/electron-app";

const paragraphs = (name: string): string =>
  Array.from({ length: 40 }, (_, n) => `${name} paragraph ${String(n)}.`).join("\n\n");
const EQUATION = "$$\n\\sum_{i=0}^n\na_i\n=\n\\frac{1}{2}\n$$";
const DOCUMENT = `${paragraphs("Early")}\n\n${EQUATION}\n\nThe line in edit.\n\n${paragraphs("Late")}\n`;

type EditorContentElement = HTMLElement & { cmTile?: { root: { view: EditorView } } };

describe("assembled editor: the line in edit keeps its place", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-line-in-edit-e2e-", {
      documentName: "line-in-edit.md",
      documentContents: DOCUMENT,
    });
    fixtureRoot = fixture.root;
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    await page
      .locator(`.cm-content[data-language="markdown"]`)
      .waitFor({ state: "visible", timeout: this.timeout() });
  });

  after(async function () {
    if (page !== undefined) {
      screenshots.set("line-in-edit.png", await page.screenshot());
    }
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-line-in-edit-e2e-latest"),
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

  /** Puts the caret into the equation, in the middle of the page. */
  async function editEquation(activePage: Page): Promise<void> {
    await activePage.evaluate(async (position) => {
      const view = document.querySelector<EditorContentElement>(".cm-content")?.cmTile?.root.view;
      if (view === undefined) throw new Error("No CodeMirror view is mounted");
      view.focus();
      view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
      await new Promise((resolve) => view.requestMeasure({ read: resolve }));
      const { top } = view.coordsAtPos(position) ?? { top: 0 };
      view.scrollDOM.scrollTop += top - view.scrollDOM.clientHeight / 2;
    }, DOCUMENT.indexOf("\\sum"));
    await activePage.waitForFunction(
      () => document.querySelector(".equation-preview mjx-container") !== null,
    );
  }

  /** The place of the line on the screen, when the heights of all lines are known. */
  async function placeOfLine(activePage: Page): Promise<number> {
    return await activePage.evaluate(async () => {
      const view = document.querySelector<EditorContentElement>(".cm-content")?.cmTile?.root.view;
      if (view === undefined) throw new Error("No CodeMirror view is mounted");
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      await new Promise((resolve) => view.requestMeasure({ read: resolve }));
      const line = Array.from(view.contentDOM.querySelectorAll(".cm-line")).find(
        (element) => element.textContent === "The line in edit.",
      );
      if (line === undefined) throw new Error("The line is not in the page");
      return line.getBoundingClientRect().top;
    });
  }

  it("leaves an equation by a click below it, and the line stays under the pointer", async function () {
    assert.ok(page !== undefined, "the assembled editor page must be available");
    await editEquation(page);
    const before = await placeOfLine(page);
    await page.locator(".cm-line", { hasText: "The line in edit." }).click();
    await page.waitForFunction(() => document.querySelector(".equation-preview") === null);
    const after = await placeOfLine(page);
    assert.ok(Math.abs(after - before) <= 1, `the line went from ${before} to ${after}`);
  });

  it("leaves an equation with the arrow key, and the next line stays", async function () {
    assert.ok(page !== undefined, "the assembled editor page must be available");
    await editEquation(page);
    const before = await placeOfLine(page);
    for (let line = 0; line < 7; line++) {
      await page.keyboard.press("ArrowDown");
    }
    await page.waitForFunction(() => document.querySelector(".equation-preview") === null);
    const after = await placeOfLine(page);
    assert.ok(Math.abs(after - before) <= 1, `the line went from ${before} to ${after}`);
  });

  it("keeps the line when an equation above it takes another height", async function () {
    assert.ok(page !== undefined, "the assembled editor page must be available");
    await page.locator(".cm-line", { hasText: "The line in edit." }).click();
    const before = await placeOfLine(page);
    await page.evaluate(() => {
      const content = document.querySelector<EditorContentElement>(".cm-content");
      const equation = content?.querySelector<HTMLElement>(".preview-math");
      if (equation == null) throw new Error("The equation is not in the page");
      equation.style.height = `${String(equation.offsetHeight + 40)}px`;
      content?.cmTile?.root.view.requestMeasure();
    });
    const after = await placeOfLine(page);
    assert.ok(Math.abs(after - before) <= 1, `the line went from ${before} to ${after}`);
  });
});
