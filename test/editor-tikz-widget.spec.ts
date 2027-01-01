import { forceParsing } from "@codemirror/language";
import { setDiagnostics } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { workspaceService } from "@common/modules/workspace-service";
import { initializeMathJax } from "@common/util/mathtex-to-html";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { documentTexCommands } from "@dzack/pandoc-editor/util/document-tex-commands";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import { strict as assert } from "assert";
import { collectTikzCompilerFindings } from "source/app/util/tikz-compiler-findings";
import { activeTikzField } from "source/common/modules/markdown-editor/plugins/active-tikz-block";
import { editorMetadataFacet } from "source/common/modules/markdown-editor/plugins/editor-metadata";
import { renderImages } from "source/common/modules/markdown-editor/renderers/render-images";
import { renderTikzFigures } from "source/common/modules/markdown-editor/renderers/render-tikz";
import { activeTikzBlock } from "source/common/modules/markdown-editor/tikz-block";
import {
  configField,
  type EditorConfiguration,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";
import { openWindowWorkspaceService } from "./window-workspace-service";

const RAW_BLOCK = "\\begin{tikzcd}\nA \\arrow[r] & B\n\\end{tikzcd}";
const FENCE_BODY = "\\documentclass[tikz]{standalone}\\begin{document}x\\end{document}";
const DOC = `Prose before keeps the caret away.\n\n${RAW_BLOCK}\n\n\`\`\`tikz\n${FENCE_BODY}\n\`\`\`\n\nProse after.\n`;

const SVG_OK =
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><g id="abc12345-glyph0"><use xlink:href="#abc12345-glyph0"/></g></svg>';

const FIGURE_HTML = `<p><div style="text-align:center;"><span class="tikzcd">${SVG_OK}</span></div></p>`;

type SeamResponse = TikzRenderResult | ((request: TikzRenderRequest) => TikzRenderResult);

/** The caret is inside the source of the figure, and nothing is selected (#276). */
function assertCaretInSource(view: EditorView): void {
  const { empty, head } = view.state.selection.main;
  const from = DOC.indexOf(RAW_BLOCK);
  assert.ok(empty && head > from && head < from + RAW_BLOCK.length);
}

describe("TikZ editor widgets (issue #14)", function () {
  const views: EditorView[] = [];
  let invocations: Array<{ payload: TikzRenderRequest }> = [];
  let respond: SeamResponse;
  let previousIpc: PropertyDescriptor | undefined;

  const service = openWindowWorkspaceService((registry) => {
    registry.handle("tikz-figures", {
      figure: ({ payload }) => {
        invocations.push({ payload });
        const result = typeof respond === "function" ? respond(payload) : respond;
        return { key: `${payload.docPath}\0${payload.source}`, result, held: true };
      },
      replaced: () => {},
      editing: () => {},
      "editing-ended": () => {},
    });
  });

  before(function () {
    previousIpc = Object.getOwnPropertyDescriptor(window, "ipc");
    Object.defineProperty(window, "ipc", {
      configurable: true,
      writable: true,
      value: {
        invoke: async (channel: string) => {
          if (channel === "image-files") {
            return "1-1"; // The version of the file of an image
          }
          throw new Error(`unexpected IPC call in TikZ widget test: ${channel}`);
        },
        on: () => () => {},
        send: (channel: string, nonce: string) => {
          assert.equal(channel, "workspace-service-port");
          service.givePort(nonce);
        },
      },
    });
    // The client of the window is one for the whole test run, and a spec
    // that ran before can have connected it.
    documentCollaborationIpcDouble.endService();
  });

  after(function () {
    if (previousIpc === undefined) {
      Reflect.deleteProperty(window, "ipc");
    } else {
      Object.defineProperty(window, "ipc", previousIpc);
    }
    // The client asks the bridge of the next spec for a port.
    service.close();
  });

  beforeEach(function () {
    invocations = [];
  });

  afterEach(async function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
    // The next spec starts with a window that has no figure.
    const ended = new Promise<void>((resolve) => {
      const stop = workspaceService.onEnd(() => {
        stop();
        resolve();
      });
    });
    service.end();
    await ended;
  });

  function createEditor(anchor: number = 0, config?: EditorConfiguration): EditorView {
    const state = EditorState.create({
      doc: DOC,
      selection: { anchor },
      extensions: [
        markdownParser(),
        config === undefined ? configField : configField.init(() => config),
        renderTikzFigures,
      ],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(
      forceParsing(view, DOC.length, 5000),
      "the syntax tree must be fully parsed before asserting",
    );
    views.push(view);
    return view;
  }

  async function waitFor(predicate: () => boolean, what: string): Promise<void> {
    for (let round = 0; round < 200; round++) {
      if (predicate()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timed out waiting for ${what}`);
  }

  it("renders the raw block and the tikz fence as figure widgets from the workspace service", async function () {
    respond = {
      ok: true,
      html: `<div style="text-align:center;"><span class="tikzcd">${SVG_OK}</span></div>`,
      svg: SVG_OK,
      svgPath: "/cache/lightbox-abc.svg",
      texFontSizePt: 10,
    };
    const view = createEditor();
    await waitFor(
      () => view.dom.querySelectorAll(".tikz-figure svg").length === 2,
      "both figures to upgrade to SVG",
    );

    const kinds = invocations.map((record) => record.payload.kind).sort();
    assert.deepStrictEqual(kinds, ["fence", "raw"]);
    const raw = invocations.find((record) => record.payload.kind === "raw");
    assert.strictEqual(raw?.payload.source, RAW_BLOCK, "the raw block is sent verbatim");
    const fence = invocations.find((record) => record.payload.kind === "fence");
    assert.strictEqual(
      fence?.payload.source,
      FENCE_BODY,
      "the fence body is sent without its fences",
    );
    assert.ok(
      !(view.dom.textContent ?? "").includes("\\begin{tikzcd}"),
      "the raw source is replaced by the widget",
    );
    const figures = [...view.dom.querySelectorAll<HTMLElement>(".tikz-figure")];
    for (const figure of figures) {
      assert.ok(
        figure.classList.contains("tikz-rendered"),
        "a successful figure exposes the complete click-to-edit surface",
      );
    }
    assert.deepStrictEqual(
      figures.map((figure) => figure.title),
      ["Click to edit TikZ source", "Click to edit TikZ source"],
    );
  });

  it("gives a known figure its place at once and draws it after the text", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/known.svg",
      texFontSizePt: 10,
    };
    createEditor();
    await waitFor(() => document.querySelectorAll(".tikz-figure use").length === 2, "the figures");

    const view = createEditor();
    const frame = view.dom.querySelector<HTMLElement>(".tikz-rendered .tikz-rendered-frame");
    assert.equal(frame?.style.width, "1.1em", "the figure has its width with the text");
    assert.equal(frame.querySelector("svg")?.getAttribute("viewBox"), "0 0 10 10");
    assert.equal(frame.querySelector("use"), null, "the key that shows it does not draw it");
    await waitFor(() => view.dom.querySelectorAll(".tikz-figure use").length === 2, "the drawings");
    assert.equal(view.dom.querySelector<HTMLElement>(".tikz-rendered-frame")?.style.width, "1.1em");
  });

  it("renders a multiline raw tikzpicture inside a Pandoc div as one figure", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/multiline.svg",
      texFontSizePt: 10,
    };
    const raw = [
      "\\begin{tikzpicture}",
      "",
      "\\coordinate (d1) at (0,0);",
      "",
      "\\draw (d1) -- ++(1,1);",
      "",
      "\\end{tikzpicture}",
    ].join("\n");
    const doc = ["::: {.example}", "Before.", "", raw, "", "After.", ":::", ""].join("\n");
    const state = EditorState.create({
      doc,
      selection: { anchor: 0 },
      extensions: [markdownParser(), configField, renderTikzFigures],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(forceParsing(view, doc.length, 5000), "the multiline raw block must fully parse");
    views.push(view);

    await waitFor(
      () => invocations.length === 1 && view.dom.querySelectorAll(".tikz-figure svg").length === 1,
      "the complete raw environment to render as one SVG widget",
    );
    assert.strictEqual(invocations[0].payload.kind, "raw");
    assert.strictEqual(invocations[0].payload.language, "tikz");
    assert.strictEqual(invocations[0].payload.source, raw);
    assert.ok(
      !(view.dom.textContent ?? "").includes("\\begin{tikzpicture}"),
      "the entire raw environment is replaced rather than leaving paragraph fragments behind",
    );

    const editState = EditorState.create({
      doc,
      selection: { anchor: doc.indexOf("\\draw") + 2 },
      extensions: [markdownParser(), configField, documentTexCommands],
    });
    assert.strictEqual(
      activeTikzBlock(editState)?.source,
      raw,
      "live preview resolves the same complete raw block as the inline renderer",
    );
  });

  it("carries the document path from the editor configuration into every render request", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/x.svg",
      texFontSizePt: 10,
    };
    const config = getDefaultConfig();
    config.metadata.path = "/home/author/notes/coble-lattices.md";
    const view = createEditor(0, config);
    await waitFor(
      () => view.dom.querySelectorAll(".tikz-figure svg").length === 2,
      "both figures to upgrade to SVG",
    );

    const docPaths = invocations.map((record) => record.payload.docPath);
    assert.deepStrictEqual(
      docPaths,
      [config.metadata.path, config.metadata.path],
      "both figures are authored in the configured document",
    );
  });

  it("mounts the figure without pandoc paragraph wrapper the HTML writer adds", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/x.svg",
      texFontSizePt: 10,
    };
    const view = createEditor();
    // The place of a figure stands there before its drawing does.
    let other = 0;
    new MutationObserver(() => {
      for (const frame of Array.from(view.dom.querySelectorAll(".tikz-rendered-frame"))) {
        other += frame.querySelector("div > span.tikzcd > svg") === null ? 1 : 0;
      }
    }).observe(view.dom, { childList: true, subtree: true });
    await waitFor(
      () => view.dom.querySelectorAll(".tikz-figure svg").length === 2,
      "both figures to upgrade to SVG",
    );

    for (const figure of Array.from(view.dom.querySelectorAll<HTMLElement>(".tikz-figure"))) {
      assert.strictEqual(
        figure.querySelectorAll("p").length,
        0,
        "no paragraph wrapper survives into the mounted figure",
      );
      assert.ok(
        figure.querySelector("div > span.tikzcd > svg") !== null,
        "the figure's own element hierarchy is mounted intact",
      );
    }
    assert.equal(other, 0, "the place of a figure has the elements of the figure");
  });

  it("preserves the TeX/pdf2svg natural box instead of promoting diagrams to semantic width buckets", async function () {
    const compactSvg =
      '<svg width="72.842pt" height="59.074pt" viewBox="0 0 72.842 59.074"><use href="#g"/></svg>';
    const denseSvg = `<svg width="227.619pt" height="135.986pt" viewBox="0 0 227.619 135.986">${'<use href="#g"/>'.repeat(150)}</svg>`;
    respond = (request) =>
      request.kind === "raw"
        ? {
            ok: true,
            html: `<div>${compactSvg}</div>`,
            svg: compactSvg,
            svgPath: "/cache/compact.svg",
            texFontSizePt: 10,
          }
        : {
            ok: true,
            html: `<div>${denseSvg}</div>`,
            svg: denseSvg,
            svgPath: "/cache/dense.svg",
            texFontSizePt: 10,
          };
    const view = createEditor();
    await waitFor(
      () => view.dom.querySelectorAll(".tikz-figure svg").length === 2,
      "both naturally sized figures",
    );

    const figures = Array.from(view.dom.querySelectorAll<HTMLElement>(".tikz-figure"));
    assert.deepStrictEqual(
      figures.map((figure) => figure.querySelector("svg")?.getAttribute("width")).sort(),
      ["227.619pt", "72.842pt"].sort(),
      "the renderer keeps the physical widths emitted by TeX/pdf2svg",
    );
    const normalizedWidths = figures
      .map((figure) =>
        Number.parseFloat(
          figure.querySelector<HTMLElement>(".tikz-rendered-frame")?.style.width ?? "NaN",
        ),
      )
      .sort((a, b) => a - b);
    assert.ok(Math.abs(normalizedWidths[0] - 8.01262) < 0.001);
    assert.ok(Math.abs(normalizedWidths[1] - 25.03809) < 0.001);
    assert.ok(figures.every((figure) => figure.dataset.tikzTexFontSizePt === "10"));
    assert.ok(
      figures.every(
        (figure) =>
          !Array.from(figure.classList).some((className) => className.startsWith("tikz-size-")),
      ),
      "no content-density class is allowed to enlarge the natural figure box",
    );
    assert.ok(
      figures.every((figure) => figure.querySelector(".tikz-expand-button") === null),
      "inline figures expose no competing fullscreen affordance; expansion belongs to the RHS preview",
    );
  });

  it("refuses a success whose markup carries no figure instead of mounting it", async function () {
    const bogus = "<p>the filter emitted no figure for this block</p>";
    respond = { ok: true, html: bogus, svg: SVG_OK, svgPath: "/cache/x.svg", texFontSizePt: 10 };
    const view = createEditor();
    await waitFor(() => invocations.length === 2, "both figures to have been requested");
    await new Promise((resolve) => setTimeout(resolve, 50));

    for (const figure of Array.from(view.dom.querySelectorAll<HTMLElement>(".tikz-figure"))) {
      assert.ok(
        !(figure.textContent ?? "").includes("the filter emitted no figure"),
        "the non-conforming markup is not mounted",
      );
      assert.strictEqual(
        figure.dataset.tikzSvgPath,
        undefined,
        "no figure means no lightbox target",
      );
      assert.ok(
        figure.classList.contains("tikz-pending"),
        "the widget stays unrendered rather than presenting a figure it did not get",
      );
    }
  });

  it("names the signal when the render was killed, distinct from a pandoc diagnostic", async function () {
    respond = { ok: false, kind: "render-terminated", signal: "SIGKILL", log: "pdflatex ..." };
    const view = createEditor();
    await waitFor(
      () => view.dom.querySelector(".tikz-error") !== null,
      "the terminated-render box",
    );
    const text = view.dom.querySelector<HTMLElement>(".tikz-error")?.textContent ?? "";
    assert.ok(text.includes("SIGKILL"), `the signal that ended the render is shown: ${text}`);
    assert.ok(
      !text.toLowerCase().includes("pandoc error"),
      `a kill is not reported as a pandoc diagnostic: ${text}`,
    );
  });

  it("names the time limit when the render was stopped at it", async function () {
    respond = { ok: false, kind: "render-timeout", timeoutMs: 30000, log: "" };
    const view = createEditor();
    await waitFor(() => view.dom.querySelector(".tikz-error") !== null, "the timeout box");
    const text = view.dom.querySelector<HTMLElement>(".tikz-error")?.textContent ?? "";
    assert.ok(text.includes("30 s"), `the limit that the render passed is shown: ${text}`);
    assert.ok(
      !text.toLowerCase().includes("killed by"),
      `a time limit is not reported as a signal from outside: ${text}`,
    );
  });

  it("surfaces a mapped compile failure in place, never silence", async function () {
    respond = (request) =>
      request.kind === "raw"
        ? {
            ok: false,
            kind: "compile-error",
            errors: [
              {
                line: 2,
                message: "Undefined control sequence.",
                sourceLine: "A \\arrow[r] & B \\nope",
              },
            ],
            log: "",
          }
        : {
            ok: true,
            html: `<div><span>${SVG_OK}</span></div>`,
            svg: SVG_OK,
            svgPath: "/cache/x.svg",
            texFontSizePt: 10,
          };
    const view = createEditor();
    await waitFor(() => view.dom.querySelector(".tikz-error") !== null, "the compile error box");

    const box = view.dom.querySelector<HTMLElement>(".tikz-error");
    const text = box?.textContent ?? "";
    assert.ok(text.includes("Undefined control sequence."), "the LaTeX message is shown");
    assert.ok(text.includes("2"), "the mapped figure-body line is shown");
    assert.ok(text.includes("A \\arrow[r] & B \\nope"), "the verbatim source line is shown");
    const failedFigure = box?.closest<HTMLElement>(".tikz-figure");
    assert.ok(failedFigure !== null && failedFigure !== undefined);
    assert.ok(
      !failedFigure.classList.contains("tikz-rendered"),
      "compile diagnostics do not inherit the successful edit-target surface",
    );
  });

  it("maps a failed TikZ compilation to standalone compiler context for Flowmark", async function () {
    respond = (request) =>
      request.kind === "raw"
        ? {
            ok: false,
            kind: "compile-error",
            errors: [
              {
                line: 2,
                message: "Undefined control sequence.",
                sourceLine: "A \\arrow[r] & B \\nope",
              },
            ],
            log: "! Undefined control sequence.\n",
          }
        : {
            ok: true,
            html: `<div><span>${SVG_OK}</span></div>`,
            svg: SVG_OK,
            svgPath: "/cache/x.svg",
            texFontSizePt: 10,
          };
    const view = createEditor();
    const diagnostics = await collectTikzCompilerFindings(
      view.state.doc.toString(),
      view.state.field(configField).metadata.path,
      async (request) => (typeof respond === "function" ? respond(request) : respond),
    );
    const compile = diagnostics[0];
    assert.ok(compile !== undefined);
    assert.match(compile.message, /Undefined control sequence/u);
    assert.equal(view.state.doc.lineAt(compile.from).number, 4);
  });

  it("surfaces the real compiler log when a compile failure has no mapped source-line diagnostic", async function () {
    const compilerLog = [
      "This is pdfTeX, Version 3.141592653",
      ...Array.from({ length: 60 }, (_, index) => `Package metadata ${index}`),
      "! Package pgf Error: No shape named `missing-node` is known.",
      "See the pgf package documentation for explanation.",
      "l.142 \\draw (missing-node) -- (0,0);",
      "Fatal error occurred, no output PDF file produced!",
    ].join("\n");
    respond = (request) =>
      request.kind === "raw"
        ? { ok: false, kind: "compile-error", errors: [], log: compilerLog }
        : {
            ok: true,
            html: `<div><span>${SVG_OK}</span></div>`,
            svg: SVG_OK,
            svgPath: "/cache/x.svg",
            texFontSizePt: 10,
          };
    const view = createEditor();
    await waitFor(
      () => view.dom.querySelector(".tikz-error") !== null,
      "the compiler-log error box",
    );

    const text = view.dom.querySelector<HTMLElement>(".tikz-error")?.textContent ?? "";
    assert.ok(
      text.includes("No shape named `missing-node` is known."),
      `the actual compiler error is visible: ${text}`,
    );
    assert.ok(
      text.includes("\\draw (missing-node) -- (0,0);"),
      `the compiler-cited source is visible: ${text}`,
    );
    const box = view.dom.querySelector<HTMLElement>(".tikz-error");
    assert.match(
      box?.firstElementChild?.textContent ?? "",
      /No shape named `missing-node` is known/u,
    );
    const output = box?.querySelector("details");
    assert.equal(output?.open, false, "the log does not push the text of the author away");
    assert.ok(output?.textContent?.includes("Package metadata 59"));
    assert.ok(text.includes("Package metadata 0"), "the start of the log is available");
    assert.ok(text.includes("Package metadata 59"), "the end of the log is available");
    assert.ok(
      view.dom.querySelector<HTMLButtonElement>(".tikz-error button")?.textContent ===
        "Copy diagnostics",
      "the complete log has a copy action",
    );
    assert.ok(
      !/no diagnostic|see the render log/i.test(text),
      `the real log must never be replaced by a canned redirect: ${text}`,
    );
  });

  it("keeps compile diagnostics selectable instead of turning clicks into source-edit activation", async function () {
    respond = (request) =>
      request.kind === "raw"
        ? {
            ok: false,
            kind: "compile-error",
            errors: [
              {
                line: 2,
                message: "Undefined control sequence.",
                sourceLine: "A \\arrow[r] & B \\nope",
              },
            ],
            log: "! Undefined control sequence.\nl.2 A \\arrow[r] & B \\nope\n",
          }
        : {
            ok: true,
            html: `<div><span>${SVG_OK}</span></div>`,
            svg: SVG_OK,
            svgPath: "/cache/x.svg",
            texFontSizePt: 10,
          };
    const view = createEditor();
    await waitFor(
      () => view.dom.querySelector(".tikz-error") !== null,
      "the selectable compile error box",
    );

    const box = view.dom.querySelector<HTMLElement>(".tikz-error");
    assert.ok(box !== null);
    const source = box.querySelector("code");
    assert.ok(source !== null);
    const selectionBefore = view.state.selection.main;
    const click = new window.MouseEvent("click", { bubbles: true, cancelable: true });
    const dispatched = source.dispatchEvent(click);

    assert.equal(dispatched, true, "diagnostic clicks are not consumed by edit activation");
    assert.equal(click.defaultPrevented, false);
    assert.equal(view.state.selection.main.from, selectionBefore.from);
    assert.equal(view.state.selection.main.to, selectionBefore.to);
    assert.equal(getComputedStyle(box).userSelect, "text");
    const edit = Array.from(box.querySelectorAll("button")).find(
      (button) => button.textContent === "Edit source",
    );
    assert.ok(edit, "failed figures expose their authored source");
    edit.click();
    assertCaretInSource(view);
  });

  it("keeps the failed figure actions clickable while lint is active", async function () {
    const log = "Undefined control sequence.";
    respond = { ok: false, kind: "compile-error", errors: [], log };
    const view = createEditor();
    const from = DOC.indexOf(RAW_BLOCK);
    view.dispatch(
      setDiagnostics(view.state, [
        { from, to: from + RAW_BLOCK.length, severity: "error", message: log },
      ]),
    );
    await waitFor(() => view.dom.querySelector(".tikz-error") !== null, "the failed figure");
    const box = view.dom.querySelector(".tikz-error")!;
    const clipboard = navigator.clipboard;
    const originalWrite = clipboard.writeText;
    let copied = "";
    clipboard.writeText = async (text) => {
      copied = text;
    };
    try {
      for (const label of ["Copy diagnostics", "Edit source"]) {
        const button = Array.from(box.querySelectorAll("button")).find(
          (item) => item.textContent === label,
        )!;
        button.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 450));
        assert.equal(view.dom.querySelector(".cm-tooltip-lint"), null, label);
        button.click();
      }
      assert.equal(copied, log);
      assertCaretInSource(view);
    } finally {
      clipboard.writeText = originalWrite;
    }
  });

  it("names the missing tools when the toolchain is absent", async function () {
    respond = { ok: false, kind: "missing-tools", missing: ["pdflatex", "pdf2svg"] };
    const view = createEditor();
    await waitFor(() => view.dom.querySelector(".tikz-error") !== null, "the missing-tools box");
    const text = view.dom.querySelector<HTMLElement>(".tikz-error")?.textContent ?? "";
    assert.ok(
      text.includes("pdflatex") && text.includes("pdf2svg"),
      `both tools are named: ${text}`,
    );
  });

  it("names the tool and the cause when the toolchain check itself failed, instead of reporting absence", async function () {
    respond = {
      ok: false,
      kind: "toolchain-probe-failed",
      tool: "pdflatex",
      cause: "pdflatex is on the PATH but not executable",
      code: "EACCES",
    };
    const view = createEditor();
    await waitFor(() => view.dom.querySelector(".tikz-error") !== null, "the failed-probe box");
    const text = view.dom.querySelector<HTMLElement>(".tikz-error")?.textContent;
    if (typeof text !== "string") {
      assert.fail("the failed-probe box has text");
    }
    assert.ok(text.includes("pdflatex"), `the tool whose check failed is named: ${text}`);
    assert.ok(text.includes("not executable"), `the cause that ended the check is shown: ${text}`);
    assert.ok(
      !/not found|install/i.test(text),
      `a check that failed is not presented as an absent tool: ${text}`,
    );
  });

  it("uses edit-first source activation for both tikzcd and ordinary TikZ", async function () {
    respond = {
      ok: true,
      html: `<div><span>${SVG_OK}</span></div>`,
      svg: SVG_OK,
      svgPath: "/cache/edit-first.svg",
      texFontSizePt: 10,
    };
    const view = createEditor();
    await waitFor(
      () => view.dom.querySelectorAll(".tikz-figure svg").length === 2,
      "figures to upgrade",
    );

    const figures = view.dom.querySelectorAll<HTMLElement>(".tikz-figure svg");
    const caretIsIn = (from: number, to: number): boolean => {
      const { empty, head } = view.state.selection.main;
      return empty && head > from && head < to;
    };
    figures[0]?.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
    const rawFrom = DOC.indexOf(RAW_BLOCK);
    assert.ok(
      caretIsIn(rawFrom, rawFrom + RAW_BLOCK.length),
      "a click on a tikzcd figure puts a caret into its source",
    );
    figures[1]?.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
    const fenceFrom = DOC.indexOf("```tikz");
    const fenceTo = DOC.indexOf("```", fenceFrom + "```tikz".length) + 3;
    assert.ok(
      caretIsIn(fenceFrom, fenceTo),
      "a click on ordinary TikZ puts a caret into its source",
    );
    assert.ok(
      (view.dom.textContent ?? "").includes(FENCE_BODY),
      "the click reveals the source of ordinary TikZ for editing",
    );
  });

  it("reveals raw source while the selection is inside the block", function () {
    respond = {
      ok: true,
      html: `<div><span>${SVG_OK}</span></div>`,
      svg: SVG_OK,
      svgPath: "/cache/x.svg",
      texFontSizePt: 10,
    };
    const view = createEditor(DOC.indexOf("tikzcd}") + 2);
    assert.ok(
      (view.dom.textContent ?? "").includes("\\begin{tikzcd}"),
      "the raw source shows for editing",
    );
  });

  it("derives the live-preview source from the same raw/fence recognition as the inline renderer", function () {
    respond = {
      ok: true,
      html: `<div><span>${SVG_OK}</span></div>`,
      svg: SVG_OK,
      svgPath: "/cache/x.svg",
      texFontSizePt: 10,
    };

    const rawView = createEditor(DOC.indexOf("arrow[r]") + 3);
    const raw = activeTikzBlock(rawView.state);
    assert.deepStrictEqual(
      raw === null ? null : { kind: raw.kind, language: raw.language, source: raw.source },
      { kind: "raw", language: "tikzcd", source: RAW_BLOCK },
      "nested Markdown syntax inside a raw TikZ paragraph still resolves to the whole figure source",
    );

    const selectedRawState = EditorState.create({
      doc: DOC,
      selection: {
        anchor: DOC.indexOf(RAW_BLOCK),
        head: DOC.indexOf(RAW_BLOCK) + RAW_BLOCK.length,
      },
      extensions: [markdownParser(), configField, documentTexCommands],
    });
    assert.strictEqual(
      activeTikzBlock(selectedRawState)?.source,
      RAW_BLOCK,
      "selecting the whole rendered source range still counts as editing that TikZ block for the sidecar",
    );

    const standaloneFenceView = createEditor(DOC.indexOf(FENCE_BODY) + 5);
    assert.strictEqual(
      activeTikzBlock(standaloneFenceView.state),
      null,
      "a fenced full LaTeX document keeps its own preamble and is not misrepresented as an owned-template live preview",
    );

    const snippet = "\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}";
    const snippetDoc = `before\n\n\`\`\`tikz\n${snippet}\n\`\`\`\nafter\n`;
    const snippetState = EditorState.create({
      doc: snippetDoc,
      selection: { anchor: snippetDoc.indexOf("draw") + 2 },
      extensions: [markdownParser(), configField, documentTexCommands],
    });
    const fence = activeTikzBlock(snippetState);
    assert.deepStrictEqual(
      fence === null ? null : { kind: fence.kind, language: fence.language, source: fence.source },
      { kind: "fence", language: "tikz", source: snippet },
      "a snippet fence resolves to the body without its Markdown fences and remains template-owned",
    );

    const tikzCdBody = 'A \\arrow[r, "f"] & B';
    const tikzCdDoc = `before\n\n\`\`\`tikzcd\n${tikzCdBody}\n\`\`\`\nafter\n`;
    const tikzCdState = EditorState.create({
      doc: tikzCdDoc,
      selection: { anchor: tikzCdDoc.indexOf("arrow") + 2 },
      extensions: [markdownParser(), configField, documentTexCommands],
    });
    const tikzCdFence = activeTikzBlock(tikzCdState);
    assert.deepStrictEqual(
      tikzCdFence === null
        ? null
        : { kind: tikzCdFence.kind, language: tikzCdFence.language, source: tikzCdFence.source },
      { kind: "fence", language: "tikzcd", source: tikzCdBody },
      "a tikzcd fence is a first-class template-owned figure rather than only a highlighted code block",
    );

    const proseView = createEditor(2);
    assert.strictEqual(
      activeTikzBlock(proseView.state),
      null,
      "ordinary prose does not open a TikZ live preview",
    );
  });

  it("shows a figure at once in the next editor that has it", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/x.svg",
      texFontSizePt: 10,
    };
    const first = createEditor();
    await waitFor(
      () => first.dom.querySelectorAll(".tikz-figure svg").length === 2,
      "both figures of the first view",
    );
    const second = createEditor();
    assert.equal(second.dom.querySelectorAll(".tikz-figure svg").length, 2);
  });

  it("shows the new figure after an input file changed, and leaves the cursor", async function () {
    const doc = "Keep cursor here.\n\n\\input{diagram.tikz}\n";
    const figure = (version: string): TikzRenderResult => {
      const svg = SVG_OK.replace("<svg ", `<svg data-version="${version}" `);
      return {
        ok: true,
        html: FIGURE_HTML.replace(SVG_OK, svg),
        svg,
        svgPath: "/cache/x.svg",
        texFontSizePt: 10,
      };
    };
    respond = { ok: false, kind: "compile-error", errors: [], log: "bad label" };
    const state = EditorState.create({
      doc,
      extensions: [markdownParser(), configField, renderTikzFigures],
    });
    const view = new EditorView({ state, parent: document.body });
    views.push(view);
    assert.ok(forceParsing(view, doc.length, 5000));
    await waitFor(() => view.dom.querySelector(".tikz-error") !== null, "the failure");

    for (const version of ["fixed", "replaced"]) {
      respond = figure(version);
      service.registry.broadcast("tikz-figures-invalidated", ["\0\\input{diagram.tikz}"]);
      await waitFor(
        () => view.dom.querySelector(`svg[data-version="${version}"]`) !== null,
        `the figure ${version}`,
      );
    }
    assert.equal(view.state.selection.main.head, 0);
    assert.equal(view.state.doc.toString(), doc);
  });

  it("renders a centered TikZ input as one figure", async function () {
    const source = "\\begin{center}\n\\input{figures/universal-family.tikz}\n\\end{center}";
    const doc = "Introduction.\n\n" + source;
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/family.svg",
      texFontSizePt: 10,
    };
    const state = EditorState.create({
      doc,
      extensions: [markdownParser(), configField, renderTikzFigures],
    });
    const view = new EditorView({ state, parent: document.body });
    views.push(view);
    assert.ok(forceParsing(view, doc.length, 5000));
    await waitFor(
      () => view.dom.querySelectorAll(".tikz-figure svg").length === 1,
      "the centered figure",
    );
    assert.deepEqual(
      invocations.map((call) => call.payload.source),
      [source],
    );
  });

  it("draws every picture of a LaTeX figure with its caption and label", async function () {
    await initializeMathJax({});
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/figure.svg",
      texFontSizePt: 10,
    };
    const scaled = "\\scalebox{0.5}{" + RAW_BLOCK + "}";
    const figure = [
      "\\begin{figure}[H]",
      "\\centering",
      "\\begin{subfigure}{0.4\\textwidth}",
      RAW_BLOCK,
      "\\caption{First \\emph{map}}",
      "\\end{subfigure}",
      scaled,
      "\\includegraphics[width=3cm]{plot.png}",
      "\\caption{Two \\textbf{maps}}",
      "\\label{fig:maps}",
      "\\end{figure}",
    ].join("\n");
    const doc = `Before.\n\n${figure}\n\nAfter.\n`;
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [markdownParser(), configField, renderTikzFigures],
      }),
      parent: document.body,
    });
    views.push(view);
    assert.ok(forceParsing(view, doc.length, 5000));
    await waitFor(
      () => view.dom.querySelectorAll(".latex-figure .tikz-figure svg").length === 2,
      "both pictures of the figure",
    );
    assert.deepEqual(
      invocations.map(({ payload }) => [payload.kind, payload.source]),
      [
        ["raw", RAW_BLOCK],
        // A box around the picture goes into a picture of its own.
        ["fence", `\\begin{tikzpicture}\\pgftext{${scaled}}\\end{tikzpicture}`],
      ],
    );
    assert.deepEqual(
      [...view.dom.querySelectorAll(".latex-figure-caption")].map(({ textContent }) => textContent),
      ["First map", "Two maps fig:maps"],
    );
    const image = view.dom.querySelector<HTMLImageElement>(".latex-figure img");
    assert.ok(image !== null);
    assert.equal(image.style.width, "3cm");
    await waitFor(() => image.src.includes("plot.png"), "the image of the figure");

    // A press on a button of a picture is for the button only.
    const rebuild = view.dom.querySelector(".latex-figure .tikz-figure-action");
    assert.ok(rebuild !== null);
    rebuild.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    assert.equal(view.state.selection.main.head, 0);
    assert.ok(rebuild.isConnected, "the figure stays drawn");

    // A press on a part puts the caret in the source of that part.
    image.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    const { empty, head } = view.state.selection.main;
    const from = doc.indexOf("\\includegraphics");
    assert.ok(empty && head > from && head < doc.indexOf("\\caption{Two"));
    assert.equal(view.dom.querySelector(".latex-figure"), null);
    // The preview beside the text follows the picture with the caret.
    const inSecond = doc.indexOf(scaled) + 20;
    view.dispatch({ selection: { anchor: inSecond } });
    const active = activeTikzBlock(view.state);
    assert.ok(active !== null);
    assert.equal(doc.slice(active.sourceFrom, active.sourceTo), scaled);
    assert.ok(active.authored !== null);
    assert.equal(doc.slice(active.authored.from, active.authored.to), RAW_BLOCK);
  });

  it("does not draw the pictures of a figure again after a change elsewhere", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/figure.svg",
      texFontSizePt: 10,
    };
    const doc = `Before.\n\n\\begin{figure}\n${RAW_BLOCK}\n\\caption{Old}\n\\end{figure}\n\nAfter.\n`;
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [markdownParser(), configField, renderTikzFigures],
      }),
      parent: document.body,
    });
    views.push(view);
    assert.ok(forceParsing(view, doc.length, 5000));
    await waitFor(() => view.dom.querySelector(".tikz-rendered") !== null, "the picture");
    const drawn = view.dom.querySelector(".latex-figure-block");
    view.dispatch({ changes: { from: 3, insert: "letters" } });
    assert.equal(view.dom.querySelector(".latex-figure-block"), drawn);
    const old = view.state.doc.toString().indexOf("Old");
    view.dispatch({ changes: { from: old, to: old + 3, insert: "New" } });
    assert.equal(view.dom.querySelector(".latex-figure-caption")?.textContent, "New");
    assert.ok(
      view.dom.querySelector(".tikz-rendered") !== null,
      "the known picture is there at once",
    );
    assert.equal(invocations.length, 1);
  });

  it("gives a figure the commands of the document, and draws it again when they change", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/a.svg",
      texFontSizePt: 10,
    };
    const doc = `\\newcommand{\\base}{A}\n\n\\newcommand{\\other}{C}\n\n\\begin{tikzcd}\n\\base & B\n\\end{tikzcd}\n\nEnd.\n`;
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [markdownParser(), configField, renderTikzFigures],
      }),
      parent: document.body,
    });
    views.push(view);
    assert.ok(forceParsing(view, doc.length, 5000));
    await waitFor(() => view.dom.querySelector(".tikz-rendered") !== null, "the figure");
    const definitions = (): Array<string | undefined> =>
      invocations.map(({ payload }) => payload.definitions);
    assert.deepEqual(definitions(), ["\\newcommand{\\base}{A}"]);
    const change = (old: string, insert: string): void => {
      const from = doc.indexOf(old);
      view.dispatch({ changes: { from, to: from + old.length, insert } });
      assert.ok(forceParsing(view, view.state.doc.length, 5000));
    };
    change("{C}", "{D}");
    change("{A}", "{E}");
    await waitFor(() => invocations.length > 1, "the figure with the new command");
    assert.deepEqual(definitions(), ["\\newcommand{\\base}{A}", "\\newcommand{\\base}{E}"]);
  });

  it("opens the file that a figure inputs", async function () {
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/a.svg",
      texFontSizePt: 10,
    };
    const config = getDefaultConfig();
    config.metadata.path = "/work/talk/main.md";
    const opened: string[] = [];
    Object.defineProperty(window, "ipc", {
      configurable: true,
      value: {
        ...window.ipc,
        invoke: async (
          channel: string,
          { command, payload }: { command: string; payload: { input?: string; path?: string } },
        ) => {
          if (channel === "application" && command === "tikz-input-file") {
            return `/work/talk/${payload.input}`;
          }
          assert.equal(`${channel} ${command}`, "documents-provider open-file");
          opened.push(payload.path ?? "");
        },
      },
    });
    const doc = "Prose.\n\n\\input{figures/fan.tikz}\n\nEnd.\n";
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [
          markdownParser(),
          configField.init(() => config),
          editorMetadataFacet.of({ windowId: "window", leafId: "leaf" }),
          renderTikzFigures,
        ],
      }),
      parent: document.body,
    });
    views.push(view);
    assert.ok(forceParsing(view, doc.length, 5000));
    const button = (): HTMLButtonElement | undefined =>
      Array.from(view.dom.querySelectorAll("button")).find(
        (b) => b.textContent === "Open fan.tikz",
      );
    await waitFor(() => button() !== undefined, "the action of the figure");
    button()?.click();
    await waitFor(() => opened.length > 0, "the file");
    assert.deepEqual(opened, ["/work/talk/figures/fan.tikz"]);
  });

  it("extracts a labeled diagram and keeps its caption and ID at the occurrence", async function () {
    const config = getDefaultConfig();
    config.metadata.path = "/work/chapter.md";
    const doc = 'Introduction.\n\n~~~{#fig:square .tikzcd caption="The square."}\nA & B\n~~~\n';
    let saved = "";
    respond = {
      ok: true,
      html: FIGURE_HTML,
      svg: SVG_OK,
      svgPath: "/cache/square.svg",
      texFontSizePt: 10,
    };
    Object.defineProperty(window, "ipc", {
      configurable: true,
      value: {
        ...window.ipc,
        invoke: async (_channel: string, msg: { command: string; payload: { source: string } }) => {
          assert.equal(msg.command, "tikz-extract");
          saved = msg.payload.source;
          return "figures/the square.tikz";
        },
      },
    });
    const state = EditorState.create({
      doc,
      extensions: [
        markdownParser(),
        configField.init(() => config),
        renderTikzFigures,
        renderImages,
      ],
    });
    const view = new EditorView({ state, parent: document.body });
    views.push(view);
    await waitFor(() => view.dom.querySelector(".tikz-rendered") !== null, "the inline diagram");
    const button = Array.from(view.dom.querySelectorAll("button")).find(
      (b) => b.textContent === "Extract for reuse",
    );
    assert.ok(button);
    button.click();
    await waitFor(
      () => view.state.doc.toString().includes("figures/the%20square.tikz"),
      "the extracted occurrence",
    );
    assert.equal(saved, "\\begin{tikzcd}\nA & B\n\\end{tikzcd}\n");
    assert.equal(
      view.state.doc.toString(),
      "Introduction.\n\n![The square.](figures/the%20square.tikz){#fig:square}\n",
    );
    await waitFor(
      () => Boolean(view.dom.querySelector('figure.image-preview img[src^="data:image/svg+xml"]')),
      "the captioned shared image",
    );
    assert.equal(
      view.dom.querySelector("figure.image-preview figcaption")?.textContent,
      "The square.",
    );
    assert.equal(
      view.dom.querySelector<HTMLImageElement>("figure.image-preview img")?.style.width,
      "1.1em",
      "a captioned figure has the size of the same figure inline",
    );
  });

  it("renders a standalone \\input with a .tikz or .tikzcd extension as a raw figure widget", async function () {
    respond = {
      ok: true,
      html: `<div style="text-align:center;"><span class="tikzpic">${SVG_OK}</span></div>`,
      svg: SVG_OK,
      svgPath: "/cache/sterk.svg",
      texFontSizePt: 10,
    };
    const inputDoc =
      "Prose before.\n\n\\input{tikz/sterk-cusp-diagram.tikz}\n\n\\input{figures/comm-square.tikzcd}\n\n\\input{chapters/intro.tex}\n\nProse after.\n";
    const state = EditorState.create({
      doc: inputDoc,
      selection: { anchor: 0 },
      extensions: [markdownParser(), configField, renderTikzFigures],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(
      forceParsing(view, inputDoc.length, 5000),
      "the syntax tree must be fully parsed before asserting",
    );
    views.push(view);

    await waitFor(
      () => invocations.length === 2,
      "both .tikz and .tikzcd inputs to issue render requests",
    );

    assert.strictEqual(
      invocations.length,
      2,
      "only the .tikz and .tikzcd inputs trigger requests, ignoring .tex",
    );
    const tikzInv = invocations.find((inv) =>
      inv.payload.source.includes("sterk-cusp-diagram.tikz"),
    );
    assert.ok(tikzInv !== undefined);
    assert.strictEqual(tikzInv.payload.kind, "raw");
    assert.strictEqual(tikzInv.payload.language, "tikz");
    assert.strictEqual(tikzInv.payload.source, "\\input{tikz/sterk-cusp-diagram.tikz}");

    const tikzcdInv = invocations.find((inv) => inv.payload.source.includes("comm-square.tikzcd"));
    assert.ok(tikzcdInv !== undefined);
    assert.strictEqual(tikzcdInv.payload.kind, "raw");
    assert.strictEqual(tikzcdInv.payload.language, "tikzcd");
    assert.strictEqual(tikzcdInv.payload.source, "\\input{figures/comm-square.tikzcd}");

    const tikzBlock = activeTikzBlock(
      EditorState.create({
        doc: inputDoc,
        selection: { anchor: inputDoc.indexOf("sterk-cusp-diagram") },
        extensions: [markdownParser(), configField, documentTexCommands],
      }),
    );
    assert.deepStrictEqual(
      tikzBlock === null
        ? null
        : { kind: tikzBlock.kind, language: tikzBlock.language, source: tikzBlock.source },
      {
        kind: "raw",
        language: "tikz",
        source: "\\input{tikz/sterk-cusp-diagram.tikz}",
      },
    );

    const nonTikzBlock = activeTikzBlock(
      EditorState.create({
        doc: inputDoc,
        selection: { anchor: inputDoc.indexOf("chapters/intro.tex") },
        extensions: [markdownParser(), configField, documentTexCommands],
      }),
    );
    assert.strictEqual(nonTikzBlock, null, "ordinary .tex \\input is not treated as a TikZ block");
  });

  it("keeps the identity of the block with the caret while the document changes around it", function () {
    const caret = DOC.indexOf("arrow[r]") + 3;
    const start = EditorState.create({
      doc: DOC,
      selection: { anchor: caret },
      extensions: [markdownParser(), configField, activeTikzField],
    });
    const blockOf = (state: EditorState) => state.field(activeTikzField).active?.block;
    const first = blockOf(start);
    assert.ok(first !== undefined);

    const above = start.update({ changes: { from: 0, insert: "A new paragraph.\n\n" } }).state;
    assert.strictEqual(blockOf(above), first, "an edit above the block moves it only");
    const inside = above.update({
      changes: { from: above.selection.main.head, insert: "x" },
    }).state;
    assert.strictEqual(blockOf(inside), first, "an edit in the block changes its source only");

    const left = inside.update({ selection: { anchor: 0 } }).state;
    assert.strictEqual(blockOf(left), undefined);
    const edited = left.update({ changes: { from: 0, insert: "One more.\n\n" } }).state;
    const anchor = edited.doc.toString().indexOf(RAW_BLOCK.slice(0, 14)) + 3;
    const back = edited.update({ selection: { anchor } }).state;
    assert.strictEqual(blockOf(back), first, "the caret came back to the same block");
  });
});
