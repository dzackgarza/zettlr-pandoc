import { type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import showToast from "@common/util/show-toast";
import { renderBlockWidgets } from "@dzack/pandoc-editor/renderers/base-renderer";
import { placeCursorInRenderedSource } from "@dzack/pandoc-editor/renderers/reveal-rendered-source";
import {
  rawTikzInput,
  type TikzSourceBlock,
  tikzBlockHasContiguousSource,
} from "@dzack/pandoc-editor/tikz/source-block";
import type { TikzCompileError } from "@dzack/pandoc-editor/tikz/types";
import {
  changedTexCommands,
  documentTexCommands,
  EVERY_TEX_COMMAND,
  texCommandKeys,
} from "@dzack/pandoc-editor/util/document-tex-commands";
import { cancelDrawing, drawAfterText } from "@dzack/pandoc-editor/util/draw-after-text";
import {
  formatPandocAttributes,
  parsePandocAttributes,
} from "@dzack/pandoc-editor/util/parse-pandoc-attributes";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { sanitizedFragment } from "@dzack/pandoc-editor/util/sanitize-html";
import { tikzCompilerLogHeadline } from "@dzack/tikz-render/compiler-log";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import { type SyntaxNodeRef } from "@lezer/common";
import { documentOf } from "../plugins/editor-document";
import { editorMetadataFacet } from "../plugins/editor-metadata";
import { tikzBlockForNode } from "../tikz-block";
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

/** The figure without its drawing: a box of the same size. */
function emptyFigureNodes(html: string): Node[] {
  const opening = /<svg\b[^>]*>/u.exec(html);
  return figureNodes(opening === null ? html : `${opening[0]}</svg>`);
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

const closeFigure = new WeakMap<HTMLElement, () => void>();

class TikzWidget extends WidgetType {
  readonly rowJoin = "row";

  constructor(
    readonly source: string,
    readonly kind: TikzSourceBlock["kind"],
    readonly language: TikzSourceBlock["language"],
    readonly blockLength: number,
    readonly authored: { offset: number; length: number } | null,
    readonly definitions: string | undefined,
  ) {
    super();
  }

  eq(other: TikzWidget): boolean {
    return (
      other.source === this.source &&
      other.kind === this.kind &&
      other.language === this.language &&
      other.definitions === this.definitions &&
      other.blockLength === this.blockLength &&
      other.authored?.offset === this.authored?.offset &&
      other.authored?.length === this.authored?.length
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const elem = document.createElement("div");
    elem.classList.add("tikz-figure", "tikz-pending");
    elem.dataset.tikzLanguage = this.language;
    elem.dataset.tikzKind = this.kind;
    elem.textContent = "Rendering TikZ figure…";
    const block = document.createElement("div");
    block.addEventListener("mousemove", (event) => {
      if (elem.querySelector(".tikz-error") !== null) {
        event.stopPropagation();
      }
    });

    const docPath = view.state.field(configField).metadata.path;
    const editTitle = "Click to edit TikZ source";
    const editSource = (event: MouseEvent): void => {
      const from = view.posAtDOM(block);
      placeCursorInRenderedSource(view, event, from, from + this.blockLength);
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
    const authored = this.authored;
    if (authored === null) {
      visual.disabled = true;
      visual.title =
        "Visual TikZ Editor opens a diagram whose source is one range of the document. Move this diagram out of the quote or list.";
    } else {
      visual.title = EDIT_IN_VISUAL_TIKZ_EDITOR;
      visual.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const from = view.posAtDOM(block) + authored.offset;
        editTikzInVisualEditor(documentOf(view), {
          from,
          to: from + authored.length,
          language: this.language,
          docPath,
        }).catch((error: unknown) => {
          reportError("Could not open Visual TikZ Editor", error);
        });
      });
    }
    actions.append(refresh, visual);
    const input = this.kind === "raw" ? rawTikzInput(this.source) : null;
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
          const from = view.posAtDOM(block);
          const original = view.state.sliceDoc(from, from + this.blockLength);
          const source =
            this.kind === "fence" && this.language === "tikzcd"
              ? "\\begin{tikzcd}\n" + this.source + "\n\\end{tikzcd}\n"
              : this.source;
          const file = await window.ipc.invoke("application", {
            command: "tikz-extract",
            payload: { docPath, source },
          });
          if (file === null) return;
          // The view can show another document by now; the text of a document
          // that is not shown is then the one that the diagram was taken from.
          const start = block.isConnected ? view.posAtDOM(block) : from;
          if (diagramDocument.state.sliceDoc(start, start + original.length) !== original)
            throw new Error("The diagram changed while saving " + file);
          const info =
            this.kind === "fence"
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
        source: this.source,
        kind: this.kind,
        language: this.language,
        docPath,
        definitions: this.definitions,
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
    closeFigure.set(block, () => {
      cancelDrawing(elem);
      figure.close();
    });

    const isControl = ({ target }: Event): boolean =>
      target instanceof Element && target.closest("button, .tikz-error") !== null;
    elem.addEventListener("mousedown", (event) => {
      if (event.button === 0 && !isControl(event)) {
        editSource(event);
      }
    });

    block.classList.add("tikz-figure-block");
    block.append(elem);
    return block;
  }

  destroy(dom: HTMLElement): void {
    closeFigure.get(dom)?.();
    closeFigure.delete(dom);
  }

  updateDOM(_dom: HTMLElement, _view: EditorView): boolean {
    return false;
  }

  ignoreEvent(_event: Event): boolean {
    return true;
  }
}

function shouldHandleNode(node: SyntaxNodeRef): boolean {
  return node.type.name === "RawBlock" || node.type.name === "FencedCode";
}

function createWidget(state: EditorState, node: SyntaxNodeRef): TikzWidget | undefined {
  const block = tikzBlockForNode(state, node);
  return block === undefined
    ? undefined
    : new TikzWidget(
        block.source,
        block.kind,
        block.language,
        block.to - block.from,
        tikzBlockHasContiguousSource(block)
          ? { offset: block.sourceFrom - block.from, length: block.sourceTo - block.sourceFrom }
          : null,
        block.definitions,
      );
}

export const renderTikzFigures = [
  documentTexCommands,
  renderBlockWidgets(["RawBlock", "FencedCode"], shouldHandleNode, createWidget, {
    shownBy: (state, node) => {
      const block = tikzBlockForNode(state, node);
      if (block === undefined) {
        return [];
      }
      return rawTikzInput(block.source) === null
        ? texCommandKeys(block.source)
        : [EVERY_TEX_COMMAND];
    },
    changed: changedTexCommands,
  }),
  EditorView.baseTheme({
    ".tikz-figure-block": {
      padding: "0.35em 0",
    },
    ".tikz-figure-actions": {
      position: "absolute",
      bottom: "100%",
      right: "0",
      width: "max-content",
      display: "flex",
      gap: "0.3em",
      opacity: "0.42",
      transition: "opacity 120ms ease",
    },
    ".tikz-figure-block:hover .tikz-figure-actions, .tikz-figure-actions:focus-within": {
      opacity: "1",
    },
    ".tikz-figure-action": {
      border: "1px solid currentColor",
      borderRadius: "0.3em",
      background: "Canvas",
      color: "inherit",
      cursor: "pointer",
      font: "inherit",
      padding: "0.15em 0.45em",
    },
    ".tikz-figure": {
      display: "block",
      position: "relative",
      textAlign: "center",
      padding: "0.8em 0 0.4em",
      cursor: "default",
    },
    ".tikz-figure.tikz-rendered": {
      boxSizing: "border-box",
      padding: "1.8em 0 0.4em",
      borderRadius: "0.35em",
      boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 13%, transparent)",
      backgroundColor: "color-mix(in srgb, currentColor 1.8%, transparent)",
      cursor: "text",
      transition: "box-shadow 100ms ease, background-color 100ms ease",
    },
    ".tikz-figure.tikz-rendered:hover": {
      boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 24%, transparent)",
      backgroundColor: "color-mix(in srgb, currentColor 3.2%, transparent)",
    },
    ".tikz-rendered-frame": {
      position: "relative",
      display: "inline-block",
      maxWidth: "min(96%, 68rem)",
      verticalAlign: "top",
    },
    ".tikz-rendered-frame svg": {
      display: "block",
      maxWidth: "100%",
      width: "auto",
      height: "auto",
      margin: "0 auto",
      maxHeight: "34rem",
    },
    "&dark .tikz-rendered-frame svg": {
      filter: "invert(0.85) hue-rotate(180deg)",
    },
    ".tikz-pending": {
      opacity: "0.6",
      fontStyle: "italic",
    },
    ".tikz-error": {
      position: "relative",
      display: "inline-block",
      textAlign: "left",
      border: "1px solid #c0392b",
      borderRadius: "4px",
      padding: "0.4em 0.8em",
      color: "#c0392b",
      cursor: "text",
      userSelect: "text",
      WebkitUserSelect: "text",
    },
    ".tikz-error *": {
      userSelect: "text",
      WebkitUserSelect: "text",
    },
    ".tikz-error button": {
      marginLeft: "0.8em",
      cursor: "pointer",
    },
    ".tikz-error summary": {
      cursor: "pointer",
    },
    ".tikz-compiler-log": {
      maxHeight: "18rem",
      maxWidth: "min(80vw, 64rem)",
      overflow: "auto",
      whiteSpace: "pre-wrap",
    },
  }),
];
