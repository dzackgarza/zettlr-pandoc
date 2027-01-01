/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Widget indent-inheritance red proof (issue #15)
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Locks the widget-geometry contract against the
 *                  visual-indent trap: visual-indent hangs list markers
 *                  outside the text block by applying a negative
 *                  `text-indent` to the `.cm-line`, and `text-indent` is
 *                  inherited — so any widget renderer whose DOM is a block
 *                  container (`inline-block` math widgets included) has its
 *                  first-line content pulled leftward out of its own box,
 *                  overdrawing whatever precedes it on the line.
 *
 *                  The proof drives the real markdown parser, the
 *                  visual-indent plugin, and the math renderer in Chromium
 *                  (esbuild bundle, xvfb Electron) and measures actual
 *                  bounding boxes: a widget's content must never escape the
 *                  widget's own left edge. jsdom cannot prove this — it has
 *                  no layout.
 *
 * END HEADER
 */

import { strict as assert } from "assert";
import { execFile } from "child_process";
import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { promisify } from "util";
import { runProbe } from "./visual/display-probe";

const execFileAsync = promisify(execFile);

interface WidgetDiagnostics {
  equation: string;
  onIndentedLine: boolean;
  lineTextIndent: string | null;
  containerLeft: number | null;
  innerLeft: number | null;
  leftEscape: number | null;
}

interface SceneDiagnostics {
  indentedLineCount: number;
  hangingLines: Array<{ spacesEnd: number; rowStart: number }>;
  widgetCount: number;
  widgets: WidgetDiagnostics[];
  tableCellTexts: string[] | null;
  tableMathContainers: number | null;
  mermaidSvgChildCount: number | null;
  mermaidNodeLabels: string[] | null;
}

const SCENES = [
  "list-math-light-wide",
  "list-math-dark-wide",
  "list-math-light-narrow",
  "list-display-light",
  "quote-div-light",
  "table-mermaid-light",
];

describe("Widget renderers under the visual-indent plugin (issue #15)", function () {
  let outputDirectory: string | undefined;
  const diagnostics = new Map<string, SceneDiagnostics>();
  let indentEdit: { before: string[]; changedLines: number; afterEdit: string[]; larger: string[] };

  before(async function () {
    this.timeout(240000);
    outputDirectory = await mkdtemp(path.join(tmpdir(), "zettlr-widget-indent-"));
    const root = process.cwd();
    await execFileAsync(path.join(root, "node_modules/.bin/esbuild"), [
      path.join(root, "test/editor-widget-indent-visual-entry.ts"),
      "--bundle",
      "--platform=browser",
      "--format=iife",
      // The table editor imports its control icons as .svg files.
      "--loader:.svg=dataurl",
      `--tsconfig=${path.join(root, "tsconfig.json")}`,
      `--outfile=${path.join(outputDirectory, "widget-indent-visual-bundle.js")}`,
    ]);
    await runProbe(path.join(root, "test/editor-widget-indent-visual-capture.mjs"), [
      outputDirectory,
    ]);
    for (const scene of SCENES) {
      const raw = await readFile(path.join(outputDirectory, `${scene}.json`), "utf8");
      diagnostics.set(scene, JSON.parse(raw) as SceneDiagnostics);
    }
    const raw = await readFile(path.join(outputDirectory, "indent-edit.json"), "utf8");
    indentEdit = JSON.parse(raw) as typeof indentEdit;
  });

  after(async function () {
    if (outputDirectory !== undefined) {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });

  it("leaves the indent of the lines alone in an edit, and measures it for another font", function () {
    const { before, changedLines, afterEdit, larger } = indentEdit;
    assert.equal(before.length, 4, "three items and a nested one have an indent");
    assert.equal(before[2], before[0], "an item in a box has the indent of one outside it");
    assert.equal(changedLines, 0);
    assert.deepEqual(afterEdit, before);
    assert.equal(larger.length, before.length);
    for (const [index, indent] of larger.entries()) {
      assert.ok(Number.parseFloat(indent) > Number.parseFloat(before[index]) + 1);
    }
  });

  it("arms the trap: list scenes render math widgets on visually indented lines", function () {
    for (const scene of SCENES.filter((name) => name.startsWith("list-math"))) {
      const observed = diagnostics.get(scene);
      assert.ok(observed !== undefined, `${scene} diagnostics missing`);
      assert.ok(observed.indentedLineCount > 0, `${scene}: no visually indented line`);
      assert.ok(
        observed.widgets.some((widget) => widget.onIndentedLine),
        `${scene}: no math widget on an indented line — the proof is vacuous`,
      );
      // Both nesting depths must be present (issue acceptance criterion).
      const depths = new Set(
        observed.widgets
          .filter((widget) => widget.onIndentedLine)
          .map((widget) => widget.lineTextIndent),
      );
      assert.ok(
        depths.size >= 2,
        `${scene}: expected widgets at more than one nesting depth, saw ${[...depths].join(", ")}`,
      );
    }
  });

  it("keeps every widget's content inside the widget's own box on indented lines", function () {
    for (const scene of SCENES) {
      const observed = diagnostics.get(scene);
      assert.ok(observed !== undefined, `${scene} diagnostics missing`);
      for (const widget of observed.widgets) {
        assert.ok(
          widget.leftEscape !== null,
          `${scene}: widget "${widget.equation}" has no measurable content box`,
        );
        assert.ok(
          widget.leftEscape <= 0.5,
          `${scene}: widget "${widget.equation}" escapes its box ${widget.leftEscape.toFixed(2)}px leftward ` +
            `(line text-indent ${widget.lineTextIndent ?? "none"}) and overdraws the text before it`,
        );
      }
    }
  });

  it("indents a display of several lines in a list item by the width of its spaces", function () {
    const observed = diagnostics.get("list-display-light");
    assert.ok(observed !== undefined, "list-display diagnostics missing");
    assert.equal(observed.widgetCount, 1);
    assert.equal(observed.hangingLines.length, 1);
    for (const { spacesEnd, rowStart } of observed.hangingLines) {
      assert.equal(rowStart, spacesEnd);
    }
  });

  it("renders table-editor cells and mermaid diagrams intact (issue #7 regression)", function () {
    const observed = diagnostics.get("table-mermaid-light");
    assert.ok(observed !== undefined, "table-mermaid diagnostics missing");

    const cells = observed.tableCellTexts;
    assert.ok(cells !== null, "the pipe table must render as a table-editor widget");
    assert.ok(
      cells.includes("Lattice") && cells.includes("Signature"),
      `the table must keep its header cells, saw ${JSON.stringify(cells)}`,
    );
    assert.ok(
      observed.tableMathContainers !== null && observed.tableMathContainers >= 3,
      `table cell math must keep its MathJax containers, saw ${String(observed.tableMathContainers)}`,
    );

    assert.ok(
      observed.mermaidSvgChildCount !== null && observed.mermaidSvgChildCount > 0,
      "the mermaid diagram must render a populated SVG",
    );
    const labels = observed.mermaidNodeLabels ?? [];
    for (const expected of ["Coble", "Halphen", "Enriques"]) {
      assert.ok(
        labels.includes(expected),
        `mermaid must keep node label ${expected}, saw ${JSON.stringify(labels)}`,
      );
    }
  });
});
