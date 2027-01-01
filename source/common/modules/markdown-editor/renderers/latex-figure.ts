/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LatexFigureWidget
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The drawing of a LaTeX `figure` in the text: its TikZ
 *                  pictures, each drawn as it is outside of a figure, its
 *                  images, captions, labels and subfigures. A click on a part
 *                  opens the source at that part.
 *
 * END HEADER
 */

import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { imageSourceUri } from "@common/util/image-source-uri";
import { type EditorHost, requireEditorHost } from "@dzack/pandoc-editor/host";
import clickToEdit from "@dzack/pandoc-editor/renderers/click-to-edit";
import { drawInlines } from "@dzack/pandoc-editor/renderers/render-raw-tex";
import { placeCursorInRenderedSource } from "@dzack/pandoc-editor/renderers/reveal-rendered-source";
import {
  documentRange,
  drawingBlock,
  type RawTexBlock,
} from "@dzack/pandoc-editor/tikz/source-block";
import { texCommandsAt } from "@dzack/pandoc-editor/util/document-tex-commands";
import {
  drawingsIn,
  type LatexDrawing,
  type LatexFigurePart,
  type LatexImage,
  latexFigureOf,
} from "@dzack/pandoc-editor/util/latex-figures";
import { pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { SyntaxNodeRef } from "@lezer/common";
import { rawTexBlockOf } from "../tikz-block";
import { configField } from "../util/configuration";
import { showImageFile } from "../util/image-files";
import { img404 } from "./render-images";
import { drawTikz, type TikzDrawing } from "./tikz-drawing";

interface PlacedDrawing {
  drawing: TikzDrawing;
  /** The start of the piece from the start of the figure. */
  offset: number;
}

const closeDrawings = new WeakMap<HTMLElement, Array<() => void>>();

export class LatexFigureWidget extends WidgetType {
  readonly rowJoin = "row";

  private constructor(
    /** The text of the document that the figure is. */
    readonly text: string,
    /** The figure as a document of its own. */
    readonly block: RawTexBlock,
    readonly parts: readonly LatexFigurePart[],
    readonly drawings: ReadonlyMap<LatexDrawing, PlacedDrawing>,
    /** The document's definitions of the commands in the captions, as TeX. */
    readonly definitions: string,
  ) {
    super();
  }

  /** The widget of a raw TeX block, if the block is a figure with a picture. */
  static of(state: EditorState, node: SyntaxNodeRef): LatexFigureWidget | undefined {
    const inDocument = rawTexBlockOf(state, node);
    const parts = latexFigureOf(inDocument.source);
    if (parts === undefined) {
      return undefined;
    }
    const block: RawTexBlock = {
      from: 0,
      to: node.to - node.from,
      source: inDocument.source,
      sourceLineRanges: inDocument.sourceLineRanges.map(({ from, to }) => ({
        from: from - node.from,
        to: to - node.from,
      })),
    };
    const commands = texCommandsAt(state, node.from);
    const drawings = new Map<LatexDrawing, PlacedDrawing>();
    for (const part of drawingsIn(parts)) {
      const piece = drawingBlock(block, part, commands);
      const { from, to, source, kind, language, definitions, authored } = piece;
      drawings.set(part, {
        offset: from,
        drawing: {
          source,
          kind,
          language,
          definitions,
          length: to - from,
          authored: authored && {
            ...authored,
            from: authored.from - from,
            to: authored.to - from,
          },
          inFigure: { isTikz: part.isTikz },
        },
      });
    }
    return new LatexFigureWidget(
      state.sliceDoc(node.from, node.to),
      block,
      parts,
      drawings,
      commands.usedBy(block.source),
    );
  }

  eq(other: LatexFigureWidget): boolean {
    if (other.text !== this.text || other.definitions !== this.definitions) {
      return false;
    }
    // The same text has the same pieces.
    const others = other.drawings.values();
    return Array.from(this.drawings.values()).every(
      ({ drawing }) => others.next().value?.drawing.definitions === drawing.definitions,
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const element = document.createElement("div");
    element.className = "latex-figure-block";
    const figure = document.createElement("div");
    figure.className = "latex-figure";
    const closes: Array<() => void> = [];
    this.drawParts(view, element, figure, this.parts, requireEditorHost(view.state), closes);
    element.append(figure);
    element.addEventListener("mousedown", clickToEdit(view));
    closeDrawings.set(element, closes);
    return element;
  }

  destroy(dom: HTMLElement): void {
    for (const close of closeDrawings.get(dom) ?? []) {
      close();
    }
    closeDrawings.delete(dom);
  }

  ignoreEvent(): boolean {
    return true;
  }

  private drawParts(
    view: EditorView,
    widget: HTMLElement,
    parent: HTMLElement,
    parts: readonly LatexFigurePart[],
    host: EditorHost,
    closes: Array<() => void>,
  ): void {
    for (const part of parts) {
      switch (part.kind) {
        case "drawing": {
          const placed = this.drawings.get(part);
          if (placed === undefined) {
            throw new Error("A drawing of a LaTeX figure has no TikZ source.");
          }
          const { drawing, offset } = placed;
          const { dom, close } = drawTikz(view, drawing, () => view.posAtDOM(widget) + offset);
          closes.push(close);
          parent.append(dom);
          break;
        }
        case "image":
          parent.append(this.opensAt(view, widget, drawImage(view, part, closes), part));
          break;
        case "caption":
        case "text": {
          const text = document.createElement("div");
          text.className = part.kind === "caption" ? "latex-figure-caption" : "latex-figure-text";
          drawInlines(text, part.content, host, this.definitions);
          parent.append(this.opensAt(view, widget, text, part));
          break;
        }
        case "label": {
          const label = document.createElement("span");
          label.className = "reference-definition-badge";
          label.textContent = part.name;
          this.opensAt(view, widget, label, part);
          const caption = parent.lastElementChild;
          if (caption?.classList.contains("latex-figure-caption") === true) {
            caption.append(" ", label);
          } else {
            const line = document.createElement("div");
            line.className = "latex-figure-caption";
            line.append(label);
            parent.append(line);
          }
          break;
        }
        case "group": {
          const group = document.createElement("div");
          group.className = "latex-figure latex-figure-group";
          group.style.width = part.width ?? "";
          this.drawParts(view, widget, group, part.parts, host, closes);
          parent.append(group);
          break;
        }
        case "row": {
          const row = document.createElement("div");
          row.className = "latex-figure-row";
          parent.append(row);
          break;
        }
      }
    }
  }

  /** A press on the part shows the source with the caret in the part. */
  private opensAt(
    view: EditorView,
    widget: HTMLElement,
    dom: HTMLElement,
    part: LatexFigurePart,
  ): HTMLElement {
    dom.addEventListener("mousedown", (event) => {
      if (event.button === 0) {
        const { from, to } = documentRange(this.block, part);
        const start = view.posAtDOM(widget);
        placeCursorInRenderedSource(view, event, start + from, start + to);
      }
    });
    return dom;
  }
}

function drawImage(view: EditorView, image: LatexImage, closes: Array<() => void>): HTMLElement {
  const img = document.createElement("img");
  img.className = "latex-figure-image";
  img.alt = image.file;
  img.title = image.file;
  img.style.width = image.width ?? "";
  img.style.height = image.height ?? "";
  img.classList.toggle("keeps-ratio", image.keepsRatio);
  img.addEventListener("load", () => {
    if (img.src !== img404) {
      img.alt = image.file;
      img.title = image.file;
      if (image.scale !== undefined) {
        img.style.width = `${img.naturalWidth * image.scale}px`;
      }
    }
    view.requestMeasure();
  });
  const notFound = (): void => {
    img.title = trans("Image not found: %s", image.file);
    img.alt = img.title;
    img.src = img404;
  };
  img.addEventListener("error", notFound);
  const folder = pathDirname(view.state.field(configField).metadata.path);
  closes.push(
    showImageFile(imageSourceUri(image.file, folder), (source) => {
      if (source === undefined) {
        notFound();
      } else {
        img.src = source;
      }
    }),
  );
  return img;
}

export const latexFigureTheme = EditorView.baseTheme({
  ".latex-figure-block": {
    padding: "0.35em 0",
    whiteSpace: "normal",
  },
  ".latex-figure": {
    boxSizing: "border-box",
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-evenly",
    alignItems: "flex-end",
    textAlign: "center",
    cursor: "text",
  },
  ".latex-figure-block > .latex-figure": {
    position: "relative",
    padding: "1.8em 2% 0.6em",
    borderRadius: "0.35em",
    boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 13%, transparent)",
    backgroundColor: "color-mix(in srgb, currentColor 1.8%, transparent)",
  },
  ".latex-figure-block > .latex-figure:hover": {
    boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 24%, transparent)",
    backgroundColor: "color-mix(in srgb, currentColor 3.2%, transparent)",
  },
  ".latex-figure-group": {
    maxWidth: "100%",
  },
  ".latex-figure-row": {
    flexBasis: "100%",
  },
  ".latex-figure .tikz-figure": {
    position: "static",
    anchorName: "--latex-figure-picture",
    anchorScope: "--latex-figure-picture",
    minWidth: "0",
    maxWidth: "100%",
  },
  // The frame is around the whole figure.
  ".latex-figure .tikz-figure.tikz-rendered, .latex-figure .tikz-figure.tikz-rendered:hover": {
    padding: "0.4em 0",
    boxShadow: "none",
    backgroundColor: "transparent",
  },
  ".latex-figure .tikz-rendered-frame": {
    position: "static",
    maxWidth: "100%",
  },
  // The buttons of one picture would cover the picture beside it. They can be
  // wider than their picture: they stand over its middle, inside of the frame.
  ".latex-figure .tikz-figure-actions": {
    positionAnchor: "--latex-figure-picture",
    inset: "auto 0 anchor(top) 0",
    justifySelf: "anchor-center",
    opacity: "0",
    zIndex: "1",
  },
  ".latex-figure .tikz-figure:hover .tikz-figure-actions, .latex-figure .tikz-figure-actions:focus-within":
    {
      opacity: "1",
    },
  ".latex-figure-image": {
    maxWidth: "100%",
    margin: "0.4em 0",
  },
  ".latex-figure-image.keeps-ratio": {
    objectFit: "contain",
  },
  ".latex-figure-caption, .latex-figure-text": {
    flexBasis: "100%",
    minWidth: "0",
    padding: "0.3em 0",
  },
  ".latex-figure-caption": {
    fontSize: "0.9em",
  },
});
