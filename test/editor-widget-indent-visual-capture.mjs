// Captures the widget-indent scenes (issue #15) and writes per-scene
// screenshots plus a diagnostics JSON that the editor-widget-indent spec
// asserts against.
//
// Usage: node test/editor-widget-indent-visual-capture.mjs <outputDirectory>
//
// Expects <outputDirectory>/widget-indent-visual-bundle.js (esbuild browser
// bundle of test/editor-widget-indent-visual-entry.ts).
//
// The harness itself throws only on integrity failures — scenes that never
// arm the visual-indent trap or render no math widgets would make the
// diagnostics vacuously green. The overlap judgment lives in the spec so
// red/green is a test outcome, not a capture crash.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { openScene, outputDirectory } from "./visual/scene.mjs";

const scenes = [
  { name: "list-math-light-wide", scene: "list-math", dark: false, width: 1200, height: 800 },
  { name: "list-math-dark-wide", scene: "list-math", dark: true, width: 1200, height: 800 },
  { name: "list-math-light-narrow", scene: "list-math", dark: false, width: 520, height: 900 },
  { name: "list-display-light", scene: "list-display", dark: false, width: 1200, height: 800 },
  { name: "quote-div-light", scene: "quote-div", dark: false, width: 1200, height: 800 },
  { name: "table-mermaid-light", scene: "table-mermaid", dark: false, width: 1200, height: 800 },
];

async function openSpec(view, spec) {
  const background = spec.dark ? "#2b2b2c" : "#ffffff";
  const foreground = spec.dark ? "#e5e7eb" : "#222222";
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; min-height: 100%; background: ${background}; color: ${foreground}; }
    body { padding: 28px; box-sizing: border-box; }
    #editor { max-width: 920px; margin: 0 auto; }
    .cm-editor { min-height: 620px; }
    .cm-scroller { padding: 18px 22px 60px; overflow-x: hidden; }
    .cm-content { overflow-wrap: anywhere; }
  </style></head><body data-scene="${spec.scene}" data-dark="${spec.dark}">
    <main id="editor"></main>
    <script>
      // render-mermaid registers a config-provider listener and reads the
      // dark-mode flag at module evaluation; provision the preload seams the
      // renderer windows provide.
      window.ipc = { on: () => () => {}, invoke: async () => undefined, send: () => {} }
      window.config = { get: key => key === 'darkMode' ? ${spec.dark} : undefined, set: () => {} }
    </script>
    <script src="./widget-indent-visual-bundle.js"></script>
  </body></html>`;
  await view.setSize(spec.width, spec.height);
  await view.open(`${spec.name}.html`, html);
  await view.page.evaluate(() => window.captureReady);
}

async function capture(view, spec) {
  await openSpec(view, spec);
  // A formula shows its source until it is typeset, after the text.
  await view.page.waitForFunction(() => document.querySelector(".preview-math-source") === null);

  const diagnostics = await view.page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll(".cm-line"));
    const indentedLineCount = lines.filter((line) =>
      getComputedStyle(line).textIndent.startsWith("-"),
    ).length;
    const widgets = Array.from(document.querySelectorAll(".preview-math")).map((host) => {
      const container = host.querySelector("mjx-container");
      const inner = container === null ? null : container.querySelector("mjx-math");
      const line = host.closest(".cm-line");
      const containerRect = container === null ? null : container.getBoundingClientRect();
      const innerRect = inner === null ? null : inner.getBoundingClientRect();
      return {
        equation: host.dataset.equation,
        onIndentedLine: line !== null && getComputedStyle(line).textIndent.startsWith("-"),
        lineTextIndent: line === null ? null : getComputedStyle(line).textIndent,
        containerLeft: containerRect === null ? null : containerRect.left,
        innerLeft: innerRect === null ? null : innerRect.left,
        leftEscape:
          containerRect !== null && innerRect !== null
            ? Math.max(0, containerRect.left - innerRect.left)
            : null,
      };
    });
    // Of each line that starts with spaces: where the spaces end, and where
    // the rows after the first one start.
    const hangingLines = lines
      .filter((line) => /^ +/.test(line.textContent))
      .map((line) => {
        const spaces = document.createRange();
        const text = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode();
        spaces.setStart(text, 0);
        spaces.setEnd(text, /^ +/.exec(text.data)[0].length);
        const left = line.getBoundingClientRect().left;
        return {
          spacesEnd: Math.round(spaces.getBoundingClientRect().right - left),
          rowStart: Math.round(Number.parseFloat(getComputedStyle(line).paddingLeft)),
        };
      });
    const table = document.querySelector(".cm-content table");
    const mermaidSvg = document.querySelector(".cm-content svg");
    return {
      indentedLineCount,
      hangingLines,
      widgetCount: widgets.length,
      widgets,
      tableCellTexts:
        table === null
          ? null
          : Array.from(table.querySelectorAll("th, td")).map((cell) => cell.textContent.trim()),
      tableMathContainers: table === null ? null : table.querySelectorAll("mjx-container").length,
      mermaidSvgChildCount: mermaidSvg === null ? null : mermaidSvg.childElementCount,
      // htmlLabels is false in the app's mermaid config, so labels are SVG
      // text nodes.
      mermaidNodeLabels:
        mermaidSvg === null
          ? null
          : Array.from(mermaidSvg.querySelectorAll("text")).map((label) =>
              label.textContent.trim(),
            ),
    };
  });
  console.log(spec.name, JSON.stringify(diagnostics));
  if (spec.scene === "table-mermaid") {
    if (diagnostics.tableCellTexts === null || diagnostics.mermaidSvgChildCount === null) {
      throw new Error(`${spec.name}: table or mermaid SVG missing — nothing under test`);
    }
  } else if (diagnostics.widgetCount === 0) {
    throw new Error(`${spec.name}: no math widget rendered — nothing under test`);
  }
  if (spec.scene === "list-math") {
    // Only list lines arm the indent trap in this harness: the fork hides
    // blockquote marks, so quote lines measure a zero indent. The quote-div
    // scene is the regression surface for the escape removals instead.
    if (diagnostics.indentedLineCount === 0) {
      throw new Error(`${spec.name}: no line carries a visual indent — the trap is not armed`);
    }
    if (!diagnostics.widgets.some((widget) => widget.onIndentedLine)) {
      throw new Error(`${spec.name}: no math widget sits on an indented line — nothing under test`);
    }
  }
  await writeFile(
    path.join(outputDirectory, `${spec.name}.json`),
    JSON.stringify(diagnostics, null, 2),
  );
  await view.capture(spec.name);
}

/**
 * The indents of the lines, before and after an edit that leaves another short
 * line in the window, and after the author makes the text larger.
 */
async function captureIndentEdit(view) {
  const spec = { name: "indent-edit", scene: "indent-edit", dark: false, width: 900, height: 800 };
  await openSpec(view, spec);
  const diagnostics = await view.page.evaluate(async () => {
    const settled = async () => {
      for (let frame = 0; frame < 6; frame++) await new Promise(requestAnimationFrame);
    };
    const indents = () =>
      Array.from(document.querySelectorAll(".cm-line"), (line) => line.style.paddingLeft).filter(
        (padding) => padding !== "",
      );
    await settled();
    const before = indents();
    let changedLines = 0;
    const observer = new MutationObserver((records) => {
      changedLines += records.filter(({ target }) => target.matches(".cm-line")).length;
    });
    observer.observe(window.editor.contentDOM, { attributeFilter: ["style"], subtree: true });
    window.editor.dispatch({ changes: { from: 0, to: "iiii\n\n".length } });
    await settled();
    const afterEdit = indents();
    observer.disconnect();
    document.querySelector("#editor").style.fontSize = "32px";
    await settled();
    await settled();
    return { before, changedLines, afterEdit, larger: indents() };
  });
  await writeFile(
    path.join(outputDirectory, `${spec.name}.json`),
    JSON.stringify(diagnostics, null, 2),
  );
}

const view = await openScene({
  width: 1200,
  height: 800,
  args: ["--ozone-platform=x11", "--disable-gpu"],
});
for (const spec of scenes) {
  await capture(view, spec);
}
await captureIndentEdit(view);
await view.close();
