import { type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { renderBlockWidgets } from "@dzack/pandoc-editor/renderers/base-renderer";
import clickToEdit from "@dzack/pandoc-editor/renderers/click-to-edit";
import {
  rawTikzEnvironment,
  rawTikzInput,
  type TikzSourceBlock,
} from "@dzack/pandoc-editor/tikz/source-block";
import {
  changedTexCommands,
  documentTexCommands,
  EVERY_TEX_COMMAND,
  texCommandKeys,
} from "@dzack/pandoc-editor/util/document-tex-commands";
import { latexFigureOf } from "@dzack/pandoc-editor/util/latex-figures";
import { type SyntaxNodeRef } from "@lezer/common";
import { rawTexBlockOf, tikzBlocksForNode } from "../tikz-block";
import { LatexFigureWidget, latexFigureTheme } from "./latex-figure";
import { drawTikz, type TikzDrawing } from "./tikz-drawing";

const closeFigure = new WeakMap<HTMLElement, () => void>();

class TikzWidget extends WidgetType {
  readonly rowJoin = "row";

  constructor(readonly drawing: TikzDrawing) {
    super();
  }

  eq({ drawing: other }: TikzWidget): boolean {
    const { drawing } = this;
    return (
      other.source === drawing.source &&
      other.kind === drawing.kind &&
      other.language === drawing.language &&
      other.definitions === drawing.definitions &&
      other.length === drawing.length &&
      other.authored?.from === drawing.authored?.from &&
      other.authored?.to === drawing.authored?.to
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const block = document.createElement("div");
    block.classList.add("tikz-figure-block");
    const { dom, close } = drawTikz(view, this.drawing, () => view.posAtDOM(block));
    block.append(dom);
    // The block is higher than the figure in it.
    block.addEventListener("mousedown", clickToEdit(view));
    closeFigure.set(block, close);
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

function diagramOf({ from, to, authored, ...block }: TikzSourceBlock): TikzDrawing {
  return {
    ...block,
    definitions: block.definitions,
    length: to - from,
    authored: authored && { ...authored, from: authored.from - from, to: authored.to - from },
  };
}

function createWidget(state: EditorState, node: SyntaxNodeRef): WidgetType | undefined {
  // A block that is a diagram itself is no figure around one.
  const [block] = tikzBlocksForNode(state, node);
  if (block !== undefined && block.from === node.from && block.to === node.to) {
    return new TikzWidget(diagramOf(block));
  }
  return node.type.name === "RawBlock" ? LatexFigureWidget.of(state, node) : undefined;
}

/** The TeX that a node draws, if it draws any. */
function drawnSource(state: EditorState, node: SyntaxNodeRef): string | undefined {
  if (node.type.name === "RawBlock") {
    const { source } = rawTexBlockOf(state, node);
    return rawTikzEnvironment(source) !== null ||
      rawTikzInput(source) !== null ||
      latexFigureOf(source) !== undefined
      ? source
      : undefined;
  }
  return tikzBlocksForNode(state, node)[0]?.source;
}

export const renderTikzFigures = [
  documentTexCommands,
  renderBlockWidgets(["RawBlock", "FencedCode"], shouldHandleNode, createWidget, {
    shownBy: (state, node) => {
      const source = drawnSource(state, node);
      if (source === undefined) {
        return [];
      }
      // The window does not read the file of an input.
      return /\\input(?![A-Za-z@])/u.test(source) ? [EVERY_TEX_COMMAND] : texCommandKeys(source);
    },
    changed: changedTexCommands,
  }),
  latexFigureTheme,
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
