/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        drawTikz
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The drawing of one piece of TikZ in the text, with its
 *                  buttons and with the message of a figure that failed.
 *
 * END HEADER
 */

import { type EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import showToast from "@common/util/show-toast";
import { placeCursorInRenderedSource } from "@dzack/pandoc-editor/renderers/reveal-rendered-source";
import { rawTikzInput, type TikzSourceBlock } from "@dzack/pandoc-editor/tikz/source-block";
import type { TikzCompileError } from "@dzack/pandoc-editor/tikz/types";
import { cancelDrawing, drawAfterText } from "@dzack/pandoc-editor/util/draw-after-text";
import {
  formatPandocAttributes,
  parsePandocAttributes,
} from "@dzack/pandoc-editor/util/parse-pandoc-attributes";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { sanitizedFragment } from "@dzack/pandoc-editor/util/sanitize-html";
import { tikzCompilerLogHeadline } from "@dzack/tikz-render/compiler-log";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import { documentOf } from "../plugins/editor-document";
import { editorMetadataFacet } from "../plugins/editor-metadata";
import { tikzWidthEm } from "../tikz-display-size";
import { EDIT_IN_VISUAL_TIKZ_EDITOR, editTikzInVisualEditor } from "../tikz-edit-client";
import { showTikzFigure } from "../tikz-render-client";
import { configField } from "../util/configuration";

function figureNodes(html: string): Node[] {
  const fragment = sanitizedFragment(html, "graphic");

  if (fragment.querySelector("svg") === null) {
    throw new Error(
      "render-tikz: the render service reported a successful figure whose markup carries no <svg> element. " +
        `Markup received (${html.length} chars): ${html.slice(0, 200)}. ` +
        "compileFigure in packages/tikz-render/src/internal/compile-figure.ts only answers ok after matching <svg>…</svg> in the " +
        "pandoc output, so either that check or this widget must change.",
    );
  }

  const nodes: Node[] = [];
  for (const child of Array.from(fragment.childNodes)) {
    if (child instanceof HTMLParagraphElement) {
      nodes.push(...Array.from(child.childNodes));
    } else {
      nodes.push(child);
    }
  }
  return nodes;
}

/** The figure without its drawing: the same elements around an empty <svg> of the same size. */
function emptyFigureNodes(html: string): Node[] {
  return figureNodes(html.replace(/(<svg\b[^>]*>).*<\/svg>/su, "$1</svg>"));
}

function normalizeSvgTypography(frame: HTMLElement, texFontSizePt: number): void {
  const svg = frame.querySelector("svg");
  if (!(svg instanceof SVGSVGElement)) {
    return;
  }
  const widthEm = tikzWidthEm(svg, texFontSizePt);
  if (widthEm === null) {
    return;
  }

  frame.style.width = `${widthEm}em`;
  svg.style.width = "100%";
}

/** What a failed figure says: one line in its place, and the rest on request. */
interface FigureFailure {
  headline: string;
  errors: readonly TikzCompileError[];
  log: string;
  /** The text for the clipboard. */
  diagnostics: string;
}

function failureOf(result: Extract<TikzRenderResult, { ok: false }>): FigureFailure {
  const said = (headline: string, log = ""): FigureFailure => ({
    headline,
    errors: [],
    log,
    diagnostics: log === "" ? headline : log,
  });
  switch (result.kind) {
    case "missing-tools":
      return said(
        `TikZ rendering requires tools that were not found: ${result.missing.join(", ")}`,
      );
    case "toolchain-probe-failed":
      return said(`TikZ cannot use ${result.tool}: ${result.cause}`);
    case "compile-error": {
      const { errors, log } = result;
      const cause =
        errors.length > 0
          ? `line ${errors[0].line}: ${errors[0].message}`
          : (tikzCompilerLogHeadline(log) ?? "the compiler returned no output");
      return {
        headline: `TikZ compilation failed, ${cause}`,
        errors,
        log,
        diagnostics:
          log ||
          errors
            .map((error) => `line ${error.line}: ${error.message}\n${error.sourceLine}`)
            .join("\n\n") ||
          `TikZ compilation failed, ${cause}`,
      };
    }
    case "pandoc-error":
      return said("TikZ render failed (pandoc error)", result.log);
    case "render-terminated":
      return said(`TikZ render was killed by ${result.signal} before it finished`, result.log);
    case "render-timeout":
      return said(
        `TikZ render did not finish in ${String(result.timeoutMs / 1000)} s and was stopped`,
        result.log,
      );
  }
}

function populate(
  elem: HTMLElement,
  result: TikzRenderResult,
  editTitle: string,
  editSource: (event: MouseEvent) => void,
  actions: HTMLElement,
  resized: () => void,
): void {
  if (result.ok) {
    const show = (figure: Node[]): void => {
      const frame = document.createElement("div");
      frame.classList.add("tikz-rendered-frame");
      frame.append(...figure, actions);
      normalizeSvgTypography(frame, result.texFontSizePt);
      elem.replaceChildren(frame);
    };
    // The lines around the figure take their place with the text. The drawing
    // itself can hold some hundred glyphs and is a cost of its own, so it
    // follows the text, as an equation does. An earlier drawing stays so long.
    if (elem.querySelector(".tikz-rendered-frame") === null) {
      show(emptyFigureNodes(result.html));
      resized();
    }
    drawAfterText(elem, () => {
      show(figureNodes(result.html));
      resized();
    });

    elem.classList.remove("tikz-pending");
    elem.classList.add("tikz-rendered");
    elem.title = editTitle;
    elem.dataset.tikzSvgPath = result.svgPath;
    elem.dataset.tikzTexFontSizePt = String(result.texFontSizePt);
    return;
  }

  cancelDrawing(elem);
  elem.classList.remove("tikz-pending", "tikz-rendered");
  elem.removeAttribute("title");
  delete elem.dataset.tikzSvgPath;
  delete elem.dataset.tikzTexFontSizePt;
  const failure = failureOf(result);
  const box = document.createElement("div");
  box.classList.add("tikz-error");

  const headline = document.createElement("div");
  headline.append(failure.headline);
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy diagnostics";
  copy.addEventListener("click", () => {
    void navigator.clipboard.writeText(failure.diagnostics).catch((error) => {
      reportError("Could not copy TikZ diagnostics", error);
    });
  });
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = "Edit source";
  edit.addEventListener("click", editSource);
  headline.append(copy, edit);
  box.append(headline);

  if (failure.errors.length > 0 || failure.log !== "") {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Compiler output";
    details.append(summary);
    for (const error of failure.errors) {
      const line = document.createElement("div");
      const source = document.createElement("code");
      source.textContent = error.sourceLine;
      line.append(`line ${error.line}: ${error.message} `, source);
      details.append(line);
    }
    if (failure.log !== "") {
      const log = document.createElement("pre");
      log.classList.add("tikz-compiler-log");
      log.textContent = failure.log;
      details.append(log);
    }
    details.addEventListener("toggle", resized);
    box.append(details);
  }

  box.append(actions);
  elem.replaceChildren(box);
  resized();
}

async function openInputFile(view: EditorView, input: string, docPath: string): Promise<void> {
  const file = await window.ipc.invoke("application", {
    command: "tikz-input-file",
    payload: { docPath, input },
  });
  const { windowId, leafId } = view.state.facet(editorMetadataFacet);
  await changeDocuments(() =>
    window.ipc.invoke("documents-provider", {
      command: "open-file",
      payload: { path: file, windowId, leafId, newTab: true },
    }),
  );
}

/** A piece of the document that TeX draws, and what its buttons act on. */
export interface TikzDrawing {
  source: string;
  kind: TikzSourceBlock["kind"];
  language: TikzSourceBlock["language"];
  definitions: string | undefined;
  /** The length of the piece in the document. */
  length: number;
  /** The diagram that an external editor can replace, from the start of the piece. */
  authored: TikzSourceBlock["authored"];
  /** The place in a LaTeX figure. Undefined for a diagram of its own. */
  inFigure?: {
    /** Whether the piece holds TikZ, and not only images. */
    isTikz: boolean;
  };
}

/**
 * Draws a piece of TikZ with its buttons. Every drawing that stands in the
 * text comes from here. `position` gives the start of the piece in the
 * document while the drawing is there, and `close` ends the interest in it.
 */
export function drawTikz(
  view: EditorView,
  { source, kind, language, definitions, length, authored, inFigure }: TikzDrawing,
  position: () => number,
): { dom: HTMLElement; close: () => void } {
  const elem = document.createElement("div");
  elem.classList.add("tikz-figure", "tikz-pending");
  elem.dataset.tikzLanguage = language;
  elem.dataset.tikzKind = kind;
  elem.textContent = "Rendering TikZ figure…";
  elem.addEventListener("mousemove", (event) => {
    if (elem.querySelector(".tikz-error") !== null) {
      event.stopPropagation();
    }
  });

  const docPath = view.state.field(configField).metadata.path;
  const editTitle = "Click to edit TikZ source";
  const editSource = (event: MouseEvent): void => {
    const from = position();
    placeCursorInRenderedSource(view, event, from, from + length);
  };
  const actions = document.createElement("div");
  actions.className = "tikz-figure-actions";
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "tikz-figure-action";
  refresh.textContent = "↻";
  refresh.title = "Rebuild TikZ figure";
  refresh.setAttribute("aria-label", "Rebuild TikZ figure");
  refresh.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    figure.rebuild();
  });
  const visual = document.createElement("button");
  visual.type = "button";
  visual.className = "tikz-figure-action";
  visual.textContent = "✎";
  visual.setAttribute("aria-label", EDIT_IN_VISUAL_TIKZ_EDITOR);
  if (authored === null) {
    visual.disabled = true;
    visual.title =
      "Visual TikZ Editor opens a diagram whose source is one range of the document. Move this diagram out of the quote or list.";
  } else {
    visual.title = EDIT_IN_VISUAL_TIKZ_EDITOR;
    visual.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const from = position() + authored.from;
      editTikzInVisualEditor(documentOf(view), {
        from,
        to: from + authored.to - authored.from,
        language: authored.language,
        docPath,
      }).catch((error: unknown) => {
        reportError("Could not open Visual TikZ Editor", error);
      });
    });
  }
  actions.append(refresh);
  if (inFigure?.isTikz !== false) {
    actions.append(visual);
  }
  const input = kind === "raw" ? rawTikzInput(source) : null;
  if (input !== null && docPath !== "") {
    const open = document.createElement("button");
    open.type = "button";
    open.className = "tikz-figure-action";
    open.textContent = trans("Open %s", pathBasename(input));
    open.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openInputFile(view, input, docPath).catch((error: unknown) => {
        reportError("Could not open the file of a TikZ figure", error);
        showToast(String(error), "error", 12000);
      });
    });
    actions.append(open);
  }
  if (authored !== null && input === null && docPath !== "") {
    const extract = document.createElement("button");
    extract.type = "button";
    extract.className = "tikz-figure-action";
    extract.textContent = "Extract for reuse";
    extract.onclick = async () => {
      extract.disabled = true;
      const diagramDocument = documentOf(view);
      try {
        // A LaTeX figure keeps what it has around the diagram.
        const diagram = inFigure === undefined ? { from: 0, to: length } : authored;
        const from = position() + diagram.from;
        const original = view.state.sliceDoc(from, from + diagram.to - diagram.from);
        const extracted =
          inFigure !== undefined
            ? original
            : kind === "fence" && language === "tikzcd"
              ? "\\begin{tikzcd}\n" + source + "\n\\end{tikzcd}\n"
              : source;
        const file = await window.ipc.invoke("application", {
          command: "tikz-extract",
          payload: { docPath, source: extracted },
        });
        if (file === null) return;
        // The view can show another document by now; the text of a document
        // that is not shown is then the one that the diagram was taken from.
        const start = elem.isConnected ? position() + diagram.from : from;
        if (diagramDocument.state.sliceDoc(start, start + original.length) !== original)
          throw new Error("The diagram changed while saving " + file);
        const info =
          kind === "fence" && inFigure === undefined
            ? original.split("\n", 1)[0].replace(/^\s*(?:\x60+|~+)\s*/, "")
            : "";
        const attrs = parsePandocAttributes(info);
        attrs.classes = attrs.classes?.filter((c) => c !== "tikz" && c !== "tikzcd");
        const caption = attrs.properties?.caption ?? "";
        if (attrs.properties) delete attrs.properties.caption;
        const metadata = formatPandocAttributes(attrs).trim();
        const target = file
          .split("/")
          .map((s) =>
            encodeURIComponent(s).replace(/[()]/g, (c) => "%" + c.charCodeAt(0).toString(16)),
          )
          .join("/");
        if (inFigure !== undefined && /[{}\n%]/u.test(file))
          throw new Error("A LaTeX figure cannot name the file " + file);
        const insert =
          caption || metadata || /[{}\n%]/u.test(file)
            ? "![" + caption + "](" + target + ")" + (metadata ? "{" + metadata + "}" : "")
            : "\\input{" + file + "}";
        diagramDocument.dispatch({
          changes: { from: start, to: start + original.length, insert },
        });
      } catch (error) {
        reportError("Could not extract TikZ figure", error);
        showToast(String(error), "error", 12000);
      } finally {
        extract.disabled = false;
      }
    };
    actions.append(extract);
  }
  elem.append(actions);
  const figure = showTikzFigure(
    {
      source,
      kind,
      language,
      docPath,
      definitions,
    },
    {
      waiting: () => {
        elem.classList.add("tikz-pending");
      },
      show: (result) => {
        // The figure has another height than what it takes the place of.
        populate(elem, result, editTitle, editSource, actions, () => {
          view.requestMeasure();
        });
      },
    },
  );

  const isControl = ({ target }: Event): boolean =>
    target instanceof Element && target.closest("button, .tikz-error") !== null;
  elem.addEventListener("mousedown", (event) => {
    if (isControl(event)) {
      // The block around the figure shows its source at a press.
      event.stopPropagation();
    } else if (event.button === 0) {
      editSource(event);
    }
  });

  return {
    dom: elem,
    close: () => {
      cancelDrawing(elem);
      figure.close();
    },
  };
}
