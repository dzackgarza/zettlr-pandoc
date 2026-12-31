import { type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { reportError } from "@common/util/error-reporting";
import showToast from "@common/util/show-toast";
import { renderBlockWidgets } from "@dzack/pandoc-editor/renderers/base-renderer";
import {
  type TikzSourceBlock,
  tikzBlockHasContiguousSource,
} from "@dzack/pandoc-editor/tikz/source-block";
import { rawTikzInput } from "@dzack/pandoc-editor/tikz/tikz-source-blocks";
import {
  formatPandocAttributes,
  parsePandocAttributes,
} from "@dzack/pandoc-editor/util/parse-pandoc-attributes";
import { sanitizedFragment } from "@dzack/pandoc-editor/util/sanitize-html";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import { type SyntaxNodeRef } from "@lezer/common";
import { tikzBlockForNode } from "../tikz-block";
import { tikzWidthEm } from "../tikz-display-size";
import { EDIT_IN_VISUAL_TIKZ_EDITOR, editTikzInVisualEditor } from "../tikz-edit-client";
import { createTikzPreview } from "../tikz-render-client";
import { configField } from "../util/configuration";

export { __resetTikzRenderMemoForTests } from "../tikz-render-client";

function figureNodes(html: string): Node[] {
  const fragment = sanitizedFragment(html, "graphic");

  if (fragment.querySelector("svg") === null) {
    throw new Error(
      "render-tikz: the render service reported a successful figure whose markup carries no <svg> element. " +
        `Markup received (${html.length} chars): ${html.slice(0, 200)}. ` +
        "renderTikz in packages/tikz-render/src/tikz-render.ts only returns ok after matching <svg>…</svg> in the " +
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

function normalizeSvgTypography(
  frame: HTMLElement,
  svgMarkup: string,
  texFontSizePt: number,
): void {
  const svg = frame.querySelector("svg");
  if (!(svg instanceof SVGSVGElement)) {
    return;
  }
  const widthEm = tikzWidthEm(svgMarkup, texFontSizePt);
  if (widthEm === null) {
    return;
  }

  frame.style.width = `${widthEm}em`;
  svg.style.width = "100%";
}

function populate(
  elem: HTMLElement,
  result: TikzRenderResult,
  editTitle: string,
  editSource: () => void,
  actions: HTMLElement,
): void {
  if (result.ok) {
    const figure = figureNodes(result.html);
    const frame = document.createElement("div");
    frame.classList.add("tikz-rendered-frame");
    frame.append(...figure, actions);
    normalizeSvgTypography(frame, result.svg, result.texFontSizePt);

    elem.classList.remove("tikz-pending");
    elem.classList.add("tikz-rendered");
    elem.title = editTitle;
    elem.replaceChildren(frame);
    elem.dataset.tikzSvgPath = result.svgPath;
    elem.dataset.tikzTexFontSizePt = String(result.texFontSizePt);
    return;
  }

  elem.classList.remove("tikz-pending", "tikz-rendered");
  elem.removeAttribute("title");
  delete elem.dataset.tikzSvgPath;
  delete elem.dataset.tikzTexFontSizePt;
  const box = document.createElement("div");
  box.classList.add("tikz-error");
  const title = document.createElement("strong");
  box.appendChild(title);
  let diagnosticText = "";
  let summary: string;

  switch (result.kind) {
    case "missing-tools":
      summary = `TikZ rendering requires tools that were not found: ${result.missing.join(", ")}`;
      break;
    case "toolchain-probe-failed":
      summary = `TikZ cannot use ${result.tool}: ${result.cause}`;
      break;
    case "compile-error": {
      summary = "TikZ compilation failed";
      for (const error of result.errors) {
        const line = document.createElement("div");
        const where = document.createElement("span");
        where.textContent = `line ${error.line}: ${error.message} `;
        const source = document.createElement("code");
        source.textContent = error.sourceLine;
        line.appendChild(where);
        line.appendChild(source);
        box.appendChild(line);
      }
      diagnosticText =
        result.log ||
        result.errors
          .map((error) => `line ${error.line}: ${error.message}\n${error.sourceLine}`)
          .join("\n\n");
      if (result.log !== "") {
        const log = document.createElement("pre");
        log.classList.add("tikz-compiler-log");
        log.textContent = result.log;
        box.appendChild(log);
      } else if (result.errors.length === 0) {
        const note = document.createElement("div");
        note.textContent = "The compiler returned no output.";
        box.appendChild(note);
      }
      break;
    }
    case "pandoc-error": {
      summary = "TikZ render failed (pandoc error)";
      diagnosticText = result.log;
      const log = document.createElement("pre");
      log.textContent = result.log;
      box.appendChild(log);
      break;
    }
    case "render-terminated": {
      summary = `TikZ render was killed by ${result.signal} before it finished`;
      diagnosticText = result.log;
      const log = document.createElement("pre");
      log.textContent = result.log;
      box.appendChild(log);
      break;
    }
    case "render-timeout": {
      summary = `TikZ render did not finish in ${String(result.timeoutMs / 1000)} s and was stopped`;
      diagnosticText = result.log;
      const log = document.createElement("pre");
      log.textContent = result.log;
      box.appendChild(log);
      break;
    }
    default: {
      const unhandled: never = result;
      throw new Error(
        `render-tikz: unhandled TikzRenderResult case ${JSON.stringify(unhandled)}. ` +
          "The union lives in packages/tikz-render/src/tikz-render.ts; every case it declares must be presented here.",
      );
    }
  }
  title.textContent = summary;

  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy diagnostics";
  copy.addEventListener("click", () => {
    void navigator.clipboard
      .writeText(diagnosticText === "" ? summary : diagnosticText)
      .catch((error) => {
        reportError("Could not copy TikZ diagnostics", error);
      });
  });
  box.insertBefore(copy, title);
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = "Edit source";
  edit.addEventListener("click", editSource);
  box.insertBefore(edit, title);

  box.append(actions);
  elem.replaceChildren(box);
}

const closePreview = new WeakMap<HTMLElement, () => void>();

class TikzWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly kind: TikzSourceBlock["kind"],
    readonly language: TikzSourceBlock["language"],
    readonly blockLength: number,
    readonly authored: { offset: number; length: number } | null,
  ) {
    super();
  }

  eq(other: TikzWidget): boolean {
    return (
      other.source === this.source &&
      other.kind === this.kind &&
      other.language === this.language &&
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
    const editSource = (): void => {
      const from = view.posAtDOM(block);
      view.focus();
      view.dispatch({ selection: { anchor: from, head: from + this.blockLength } });
    };
    let renderVersion = 0;
    const preview = createTikzPreview(() => render("use"));
    closePreview.set(block, () => {
      renderVersion++;
      preview.dispose();
    });
    const render = (cachePolicy: "use" | "refresh"): void => {
      const version = ++renderVersion;
      elem.classList.add("tikz-pending");
      preview
        .render({
          source: this.source,
          kind: this.kind,
          language: this.language,
          docPath,
          cachePolicy,
        })
        .then(
          (result) => {
            if (version !== renderVersion) {
              return;
            }
            populate(elem, result, editTitle, editSource, actions);
          },
          (err: unknown) => {
            if (version !== renderVersion) {
              return;
            }
            reportError("TikZ inline render IPC failed", err);
            populate(
              elem,
              {
                ok: false,
                kind: "pandoc-error",
                log: err instanceof Error ? err.message : String(err),
              },
              editTitle,
              editSource,
              actions,
            );
          },
        );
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
      render("refresh");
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
        editTikzInVisualEditor(view, {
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
    if (authored !== null && rawTikzInput(this.source) === null && docPath !== "") {
      const extract = document.createElement("button");
      extract.type = "button";
      extract.className = "tikz-figure-action";
      extract.textContent = "Extract for reuse";
      extract.onclick = async () => {
        extract.disabled = true;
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
          if (!block.isConnected)
            throw new Error("The diagram changed while the file was being saved: " + file);
          const start = view.posAtDOM(block);
          if (view.state.sliceDoc(start, start + original.length) !== original)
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
          view.dispatch({ changes: { from: start, to: start + original.length, insert } });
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
    render("use");

    const isControl = ({ target }: Event): boolean =>
      target instanceof Element && target.closest("button, .tikz-error") !== null;
    elem.addEventListener("mousedown", (event) => {
      if (event.button === 0 && !isControl(event)) {
        event.preventDefault();
      }
    });
    elem.addEventListener("click", (event) => {
      if (isControl(event)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      editSource();
    });

    block.classList.add("tikz-figure-block");
    block.append(elem);
    return block;
  }

  destroy(dom: HTMLElement): void {
    closePreview.get(dom)?.();
    closePreview.delete(dom);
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
      );
}

export const renderTikzFigures = [
  renderBlockWidgets(["RawBlock", "FencedCode"], shouldHandleNode, createWidget),
  EditorView.baseTheme({
    ".tikz-figure-block": {
      display: "block",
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
      display: "block",
      marginBottom: "0.4em",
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
