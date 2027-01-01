/**
 * The page moves with the keys past every drawn block (#343, #290).
 *
 * A labelled equation environment stopped the page where it was: the layer of
 * the label badges asked for another measure in each round of a measure, and
 * the scroll position waited for the last of these requests. The editor then
 * had drawn the lines of the target and shown the empty space before them. The
 * text does not wait for what is placed on it.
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

const BLOCKS: Array<[name: string, source: string]> = [
  ["a labelled equation", "\\begin{equation}\\label{eq:a}\na^2+b^2=c^2\n\\end{equation}"],
  [
    "a labelled align",
    "\\begin{align}\n  a &= b \\label{eq:b} \\\\\n  c &= d \\label{eq:c}\n\\end{align}",
  ],
  ["a labelled gather", "\\begin{gather}\n  a = b \\label{eq:d}\n\\end{gather}"],
  ["a display formula with an identifier", "$$\na = b\n$$ {#eq:e}"],
  ["a table", "| a | b |\n|---|---|\n| 1 | 2 |"],
  ["a theorem", '::: {.theorem #thm:a title="Title"}\nText of the theorem.\n:::'],
  ["a labelled heading", "## Heading {#sec:a}"],
];

/** Paragraphs fill more than one page before and after each block. */
const paragraphs = (name: string, count: number): string =>
  Array.from({ length: count }, (_, n) => `${name}, paragraph ${String(n)}.`).join("\n\n");
/** Many more lines of the page when the editor is narrow. */
const LONG_PARAGRAPH = "A paragraph that wraps at the width of the editor. ".repeat(24).trim();
/** More than one page, so a page can begin or end inside the card around it. */
const FRONTMATTER = [
  "---",
  ...Array.from({ length: 90 }, (_, n) => `key${String(n)}: value`),
  "---",
].join("\n");
const DOCUMENT = [
  FRONTMATTER,
  ...BLOCKS.map(
    ([name, source], n) => `${paragraphs(`Before ${name}`, n === 0 ? 8 : 40)}\n\n${source}`,
  ),
  paragraphs("End", 60),
  LONG_PARAGRAPH,
  paragraphs("After it", 60),
].join("\n\n");

type EditorContentElement = HTMLElement & { cmTile?: { root: { view: EditorView } } };

interface PageState {
  scrollTop: number;
  /** The height of the page that holds no drawn lines. */
  empty: number;
  caretShown: boolean;
  caret: number;
  /** How far the drawn lines lie from where the editor has them, in pixels. */
  shift: number;
}

describe("assembled editor: the page moves past drawn blocks", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const consoleMessages: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-drawn-blocks-e2e-", {
      documentName: "drawn-blocks.md",
      documentContents: DOCUMENT,
    });
    fixtureRoot = fixture.root;
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    page.on("console", (message) => consoleMessages.push(message.text()));
    await page
      .locator(`.cm-content[data-language="markdown"]`)
      .waitFor({ state: "visible", timeout: this.timeout() });
    await page.locator(".reference-count-badge").first().waitFor({ state: "attached" });
  });

  after(async function () {
    if (page !== undefined) {
      screenshots.set("drawn-blocks.png", await page.screenshot());
    }
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-drawn-blocks-e2e-latest"),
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

  /** Puts the caret before the block and the block in the middle of the page. */
  async function showBlock(activePage: Page, position: number): Promise<void> {
    await activePage.evaluate(async (position) => {
      const view = document.querySelector<EditorContentElement>(".cm-content")?.cmTile?.root.view;
      if (view === undefined) throw new Error("No CodeMirror view is mounted");
      view.focus();
      view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
      await new Promise((resolve) => view.requestMeasure({ read: resolve }));
      const { top } = view.coordsAtPos(position) ?? { top: 0 };
      view.scrollDOM.scrollTop += top - view.scrollDOM.clientHeight / 2;
    }, position);
    await pageState(activePage);
  }

  async function pageState(activePage: Page): Promise<PageState> {
    return await activePage.evaluate(async () => {
      const view = document.querySelector<EditorContentElement>(".cm-content")?.cmTile?.root.view;
      if (view === undefined) throw new Error("No CodeMirror view is mounted");
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      // The editor measures in a frame callback that may come after this one.
      // What the browser shows is there when the frame is over.
      await new Promise((resolve) => setTimeout(resolve));
      const { scrollDOM, contentDOM, state } = view;
      const top = scrollDOM.getBoundingClientRect().top;
      const bottom = top + scrollDOM.clientHeight;
      let empty = 0;
      for (const gap of contentDOM.querySelectorAll(".cm-gap")) {
        const place = gap.getBoundingClientRect();
        empty += Math.max(0, Math.min(bottom, place.bottom) - Math.max(top, place.top));
      }
      const shifts = [...contentDOM.querySelectorAll(".cm-line")].map((line) => {
        const block = view.lineBlockAt(view.posAtDOM(line));
        // A line with a box or a widget beside it is the last of its blocks.
        const text = Array.isArray(block.type) ? (block.type.at(-1) ?? block) : block;
        return Math.round(text.top + view.documentTop - line.getBoundingClientRect().top);
      });
      const caret = state.selection.main.head;
      const place = view.coordsAtPos(caret);
      return {
        scrollTop: scrollDOM.scrollTop,
        empty,
        caretShown: place !== null && place.bottom > top && place.top < bottom,
        caret,
        shift: Math.max(...shifts.map(Math.abs)),
      };
    });
  }

  // CodeMirror drew the gap for the lines above the page in the box of the
  // card. The box added its space to a gap that had it already, so the text lay
  // lower than the editor had it, and a strip of the page was empty.
  it("has the lines at their place when the page begins or ends inside the card", async function () {
    assert.ok(page !== undefined, "the assembled editor page must be available");
    for (const line of [1, 30, 60, 92, 120, 200]) {
      await showBlock(page, DOCUMENT.split("\n").slice(0, line).join("\n").length);
      const found = await pageState(page);
      assert.equal(found.empty, 0, `a part of the page has no text; ${JSON.stringify(found)}`);
      assert.equal(found.shift, 0, `the lines lie beside their place; ${JSON.stringify(found)}`);
    }
  });

  // The pane beside the text opens when the caret enters a figure. The text then
  // wraps at half the width. Vim never hides the cursor when a window gets
  // another size; here the line of the caret stayed, and the caret left the page.
  it("has the caret in the page when the text wraps at another width after a key", async function () {
    assert.ok(page !== undefined, "the assembled editor page must be available");
    const end = DOCUMENT.indexOf(LONG_PARAGRAPH) + LONG_PARAGRAPH.length;
    await page.evaluate((anchor) => {
      const view = document.querySelector<EditorContentElement>(".cm-content")?.cmTile?.root.view;
      if (view === undefined) throw new Error("No CodeMirror view is mounted");
      view.focus();
      view.dispatch({ selection: { anchor }, scrollIntoView: true });
    }, end - 1);
    await pageState(page);
    await page.keyboard.press("ArrowRight");
    for (const width of ["45%", ""]) {
      await page.evaluate((width) => {
        const editor = document.querySelector<HTMLElement>(".cm-editor");
        if (editor === null) throw new Error("No editor is mounted");
        editor.style.width = width;
      }, width);
      const found = await pageState(page);
      assert.equal(found.caret, end);
      assert.ok(found.caretShown, `the caret is not in the page; ${JSON.stringify(found)}`);
      assert.equal(found.empty, 0, `a part of the page has no text; ${JSON.stringify(found)}`);
      assert.equal(found.shift, 0, `the lines lie beside their place; ${JSON.stringify(found)}`);
    }
  });

  for (const [name, source] of BLOCKS) {
    it(`moves past ${name}`, async function () {
      assert.ok(page !== undefined, "the assembled editor page must be available");
      consoleMessages.length = 0;
      const position = DOCUMENT.indexOf(source) - 1;
      const moves: Array<
        [keys: string[], check: (before: PageState, after: PageState) => boolean]
      > = [
        [["PageDown"], (before, after) => after.scrollTop > before.scrollTop],
        [["PageUp"], (before, after) => after.scrollTop < before.scrollTop || after.caret === 0],
        [new Array<string>(40).fill("ArrowDown"), (before, after) => after.caret > before.caret],
        [["Control+End"], (_, after) => after.caret === DOCUMENT.length],
        [["Control+Home"], (_, after) => after.caret === 0],
      ];
      for (const [keys, moved] of moves) {
        await showBlock(page, position);
        const before = await pageState(page);
        for (const key of keys) {
          await page.keyboard.press(key);
        }
        const after = await pageState(page);
        const found = `${keys[0] ?? ""}: ${JSON.stringify({ before, after })}`;
        assert.ok(moved(before, after), `the page did not move; ${found}`);
        assert.ok(after.caretShown, `the caret is not in the page; ${found}`);
        assert.equal(after.empty, 0, `a part of the page has no text; ${found}`);
        assert.equal(after.shift, 0, `the lines lie beside their place; ${found}`);
      }
      assert.deepEqual(
        consoleMessages.filter((text) => text.includes("Measure loop")),
        [],
        "the measure must come to rest",
      );
    });
  }
});
