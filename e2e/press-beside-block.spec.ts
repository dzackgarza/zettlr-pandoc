/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        A press at the edge of a drawn block
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A drawn block has empty room around what it shows, such as
 *                  the room around a table for its handles. A press there puts
 *                  the caret into the block, as a press beside the block does.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { EditorView } from "@codemirror/view";
import type { Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  findEditorPage,
  preserveArtifacts,
  REPO_ROOT,
  type RunningApp,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-press-beside-block-e2e-latest");

const PICTURE = "\\begin{tikzpicture}\n\\draw (0,0) -- (2,1);\n\\end{tikzpicture}";

const BLOCKS: Record<string, string> = {
  table: "| first | b |\n|-------|---|\n| 1     | last |",
  tikz: PICTURE,
  "latex-figure": `\\begin{figure}\n${PICTURE}\n\\caption{A line}\n\\end{figure}`,
  image: "![A caption](picture.png){#fig:a}",
  equation: "$$\n\\int_0^1 f(x)\\,dx = 1\n$$",
  align: "\\begin{align}\n  a &= b \\\\\n  c &= d\n\\end{align}",
};

const DOCUMENT = Object.entries(BLOCKS)
  .map(([name, block]) => `Before the ${name}.\n\n${block}\n\nAfter the ${name}.`)
  .concat(Array.from({ length: 60 }, (_, line) => `Line ${line} of the end.`))
  .join("\n\n");

type EditorContentElement = HTMLElement & { cmTile?: { root: { view: EditorView } } };

/**
 * Shows a block with the caret far from it, and answers the area of its widget
 * once its drawing has its final height.
 */
async function showBlock(
  page: Page,
  from: number,
): Promise<{ left: number; top: number; bottom: number; width: number }> {
  return await page.evaluate(async (from) => {
    const view = document.querySelector<EditorContentElement>(".cm-content")?.cmTile?.root.view;
    if (view === undefined) throw new Error("No CodeMirror view is mounted");
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    let last = "";
    for (;;) {
      view.scrollDOM.scrollTop = view.lineBlockAt(from).top - 60;
      await new Promise((resolve) => setTimeout(resolve, 300));
      const widget = [...view.contentDOM.querySelectorAll("[contenteditable=false]")].find(
        (element) => view.posAtDOM(element) === from,
      );
      if (widget !== undefined && widget.querySelector(".tikz-pending") === null) {
        const { left, top, bottom, width } = widget.getBoundingClientRect();
        const place = JSON.stringify([left, top, bottom, width]);
        if (place === last) {
          return { left, top, bottom, width };
        }
        last = place;
      }
    }
  }, from);
}

async function caret(page: Page): Promise<number> {
  return await page.evaluate(() => {
    const view = document.querySelector<EditorContentElement>(".cm-content")?.cmTile?.root.view;
    if (view === undefined) throw new Error("No CodeMirror view is mounted");
    return view.state.selection.main.head;
  });
}

describe("assembled editor: a press at the edge of a drawn block", function () {
  this.timeout(240_000);

  let app: RunningApp | undefined;
  let fixtureRoot: string | undefined;
  let page: Page | undefined;
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-press-beside-block-e2e-", {
      documentName: "blocks.md",
      documentContents: DOCUMENT,
    });
    fixtureRoot = fixture.root;
    await copyFile(
      path.join(REPO_ROOT, "resources/icons/png/64x64.png"),
      path.join(path.dirname(fixture.documentPath), "picture.png"),
    );
    app = await attach(fixture.configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, 60_000);
    await page.locator(".cm-content").waitFor({ state: "visible", timeout: 60_000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
  });

  after(async function () {
    let output = "";
    if (app !== undefined) {
      await shutdown(app.browser, app.appProcess);
      output = app.getOutput();
    }
    await preserveArtifacts(ARTIFACT_DIRECTORY, fixtureRoot, output, rendererEvents, screenshots);
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    assertCleanExit(output);
  });

  for (const [name, block] of Object.entries(BLOCKS)) {
    it(`puts the caret into the block: ${name}`, async function () {
      const editor = requireInitialized(page, "editor page");
      const from = DOCUMENT.indexOf(`\n${block}\n`) + 1;
      for (const edge of ["upper", "lower"]) {
        const { left, top, bottom, width } = await showBlock(editor, from);
        screenshots.set(`${name}-${edge}.png`, await editor.screenshot());
        await editor.mouse.click(left + width / 4, edge === "upper" ? top + 2 : bottom - 2);
        const head = await caret(editor);
        assert.ok(
          head >= from && head <= from + block.length,
          `a press at the ${edge} edge put the caret at ${head}, not into ${from} to ${from + block.length}`,
        );
      }
    });
  }

  it("puts the caret into the first cell above a table and into the last cell below it", async function () {
    const editor = requireInitialized(page, "editor page");
    for (const [cell, edge] of [
      ["first", "top"],
      ["last", "bottom"],
    ] as const) {
      const room = await showBlock(editor, DOCUMENT.indexOf("| first"));
      const y = room[edge] + (edge === "top" ? 4 : -4);
      await editor.mouse.click(room.left + room.width / 2, y);
      const head = await caret(editor);
      const from = DOCUMENT.indexOf(cell);
      assert.ok(head >= from && head <= from + cell.length, `the caret (${head}) is in "${cell}"`);
    }
  });
});
