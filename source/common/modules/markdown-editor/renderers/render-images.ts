import { type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { imageSourceUri, isDataUrl } from "@common/util/image-source-uri";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { renderInlineWidgets } from "@dzack/pandoc-editor/renderers/base-renderer";
import clickToEdit from "@dzack/pandoc-editor/renderers/click-to-edit";
import {
  type ParsedPandocAttributes,
  parsePandocAttributes,
} from "@dzack/pandoc-editor/util/parse-pandoc-attributes";
import { pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { sanitizedFragment } from "@dzack/pandoc-editor/util/sanitize-html";
import { type SyntaxNode, type SyntaxNodeRef } from "@lezer/common";
import { linkImageMenu } from "../context-menu/link-image-menu";
import { tikzWidthEm } from "../tikz-display-size";
import { showTikzFigure } from "../tikz-render-client";
import { configField } from "../util/configuration";
import { showImageFile } from "../util/image-files";

const ipcRenderer = window.ipc;

export const img404 =
  "data:image/png;base64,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";

const IMAGE_HEIGHT_CACHE = new Map<string, number>();

function resolveImageUrl(filePath: string, imageUrl: string): string {
  return imageSourceUri(imageUrl, pathDirname(filePath));
}

function normalizeSize(size?: string): string | undefined {
  if (
    size === undefined ||
    !/[\d\.]+(?:cm|mm|in|px|pt|pc|em|ex|ch|rem|vw|vh|vmin|vmax|%)/i.test(size)
  ) {
    return undefined;
  }

  return size.toLowerCase();
}

function imageNodeAt(view: EditorView, dom: HTMLElement): SyntaxNode {
  let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(view.posAtDOM(dom), 1);
  while (node !== null && node.name !== "Image") {
    node = node.parent;
  }
  if (node === null) {
    throw new Error("An image widget does not replace an Image node.");
  }
  return node;
}

function originalUrlOf(img: HTMLImageElement): string {
  const url = img.dataset.originalUrl;
  if (url === undefined) {
    throw new Error("An image widget has no original URL.");
  }
  return url;
}

/** The image that a widget shows, and the end of showing it. */
const shownImages = new WeakMap<HTMLElement, { uri: string; close: () => void }>();

function showImage(figure: HTMLElement, img: HTMLImageElement, uri: string): void {
  const shown = shownImages.get(figure);
  if (shown?.uri === uri) {
    return;
  }
  shown?.close();
  const close = showImageFile(uri, (source) => {
    if (source === undefined) {
      img.dispatchEvent(new Event("error"));
    } else {
      img.src = source;
    }
  });
  shownImages.set(figure, { uri, close });
}

class ImageWidget extends WidgetType {
  constructor(
    readonly imageTitle: string,
    readonly imageUrl: string,
    readonly resolvedImageUrl: string,
    readonly altText: string,
    readonly data: ParsedPandocAttributes,
  ) {
    super();
  }

  eq(other: ImageWidget) {
    return (
      this.imageTitle === other.imageTitle &&
      this.imageUrl === other.imageUrl &&
      this.resolvedImageUrl === other.resolvedImageUrl &&
      this.altText === other.altText
    );
  }

  destroy(dom: HTMLElement): void {
    shownImages.get(dom)?.close();
    shownImages.delete(dom);
  }

  get estimatedHeight(): number {
    return IMAGE_HEIGHT_CACHE.get(this.resolvedImageUrl) ?? super.estimatedHeight;
  }

  toDOM(view: EditorView): HTMLElement {
    const figure = document.createElement("figure");
    figure.classList.add("image-preview");

    const { imagePreviewHeight, imagePreviewWidth } = view.state.field(configField);
    const defaultWidth = !Number.isNaN(imagePreviewWidth) ? `${imagePreviewWidth}%` : "100%";
    const defaultHeight = !Number.isNaN(imagePreviewHeight) ? `${imagePreviewHeight}vh` : "100vh";

    const normWidth = normalizeSize(this.data.properties?.width);
    const normHeight = normalizeSize(this.data.properties?.height);
    const maxWidth = normWidth !== undefined ? `min(${normWidth}, ${defaultWidth})` : defaultWidth;
    const maxHeight =
      normHeight !== undefined ? `min(${normHeight}, ${defaultHeight})` : defaultHeight;

    figure.style.maxWidth = maxWidth;
    figure.style.maxHeight = maxHeight;

    figure.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      linkImageMenu(view, imageNodeAt(view, figure), { x: event.clientX, y: event.clientY });
    });

    const img = document.createElement("img");
    img.style.maxWidth = maxWidth;
    img.style.maxHeight = maxHeight;
    img.alt = this.altText;
    img.title = this.imageTitle;

    img.dataset.originalUrl = this.imageUrl;
    img.dataset.title = this.imageTitle;

    img.addEventListener("mousedown", clickToEdit(view));

    img.onerror = () => {
      img.src = img404;
      caption.textContent = trans("Image not found: %s", originalUrlOf(img));
      caption.contentEditable = "false";
    };

    img.onload = () => {
      // The file can come after an image that was not found.
      if (img.src !== img404 && caption.contentEditable === "false") {
        caption.textContent = img.dataset.title!.replace(/\\"/g, '"');
        caption.contentEditable = "true";
      }
      img.title = `${img.dataset.title!.replace(/\\"/g, '"')} (${img.naturalWidth}x${img.naturalHeight}px)`;
      size.textContent = `${img.naturalWidth}×${img.naturalHeight}`;

      if (isDataUrl(originalUrlOf(img)) && figure.contains(openExternally)) {
        figure.removeChild(openExternally);
      } else if (!figure.contains(openExternally)) {
        figure.appendChild(openExternally);
      }

      view.requestMeasure({
        key: figure,
        read: () => figure.getBoundingClientRect(),
        write: ({ width, height }) => {
          const display = width >= 256 && height >= 128 ? "" : "none";
          size.style.display = display;
          caption.style.display = display;
          openExternally.style.display = display;
          const uri = shownImages.get(figure)?.uri;
          if (uri !== undefined) {
            IMAGE_HEIGHT_CACHE.set(uri, height);
          }
        },
      });
    };

    const caption = document.createElement("figcaption");
    caption.textContent = this.imageTitle.replace(/\\"/g, '"');
    caption.contentEditable = "true";

    const updateCaptionFunction = function (event: KeyboardEvent | FocusEvent): void {
      if (event instanceof KeyboardEvent && event.key !== "Enter") {
        return;
      }

      const { from, to } = imageNodeAt(view, figure);

      event.preventDefault();
      event.stopPropagation();
      const captionText = caption.textContent;
      if (captionText === null) {
        throw new Error("An image caption has no text content.");
      }
      const newCaption = captionText.replace(/"/g, '\\"');
      const newImageTag = `![${newCaption}](${originalUrlOf(img)} "${newCaption}")`;
      caption.removeEventListener("keydown", updateCaptionFunction);
      caption.removeEventListener("focusout", updateCaptionFunction);
      view.dispatch({ changes: { from, to, insert: newImageTag } });
    };

    caption.addEventListener("keydown", updateCaptionFunction);
    caption.addEventListener("focusout", updateCaptionFunction);

    const openExternally = document.createElement("span");
    openExternally.classList.add("open-externally-button");
    openExternally.setAttribute("title", trans("Open image externally"));
    openExternally.onclick = function (event) {
      event.stopPropagation();
      const url = resolveImageUrl(view.state.field(configField).metadata.path, originalUrlOf(img));

      if (window.config.get("files.images.openWith") === "zettlr") {
        const unencoded = decodeURIComponent(url).substring(12);
        const leadingSlash = unencoded.startsWith("/") && process.platform === "win32";
        const realPath = leadingSlash ? unencoded.substring(1) : unencoded;
        changeDocuments(() =>
          ipcRenderer.invoke("documents-provider", {
            command: "open-file",
            payload: { path: realPath },
          }),
        ).catch((e) => reportError(e));
      } else {
        window.location.assign(url);
      }
    };

    const openIcon = document.createElement("cds-icon");
    openIcon.setAttribute("shape", "pop-out");
    openExternally.appendChild(openIcon);

    const size = document.createElement("span");
    size.classList.add("image-size-info");

    figure.appendChild(img);
    figure.appendChild(caption);
    figure.appendChild(size);

    showImage(figure, img, this.resolvedImageUrl);

    return figure;
  }

  updateDOM(dom: HTMLElement): boolean {
    try {
      const img = dom.querySelector("img")! as HTMLImageElement;
      img.dataset.originalUrl = this.imageUrl;

      if (img.dataset.title !== this.imageTitle) {
        img.dataset.title = this.imageTitle;
        const caption = dom.querySelector("figcaption")! as HTMLElement;
        caption.textContent = this.imageTitle.replace(/\\"/g, '"');
      }

      showImage(dom, img, this.resolvedImageUrl);

      return true;
    } catch (err) {
      return false;
    }
  }

  ignoreEvent(event: Event): boolean {
    return true;
  }
}

function shouldHandleNode(node: SyntaxNodeRef): boolean {
  return node.type.name === "Image";
}

class TikzImageWidget extends WidgetType {
  private readonly closeFigure = new WeakMap<HTMLElement, () => void>();

  destroy(dom: HTMLElement): void {
    this.closeFigure.get(dom)?.();
    this.closeFigure.delete(dom);
  }

  constructor(
    readonly target: string,
    readonly caption: string,
    readonly attributes: ParsedPandocAttributes,
  ) {
    super();
  }

  toDOM(view: EditorView): HTMLElement {
    const figure = document.createElement("figure");
    figure.className = "image-preview";
    if (this.attributes.id) figure.id = this.attributes.id;
    const img = document.createElement("img");
    img.alt = this.caption;
    img.style.maxWidth = "100%";
    if (this.attributes.properties?.width)
      img.style.width = normalizeSize(this.attributes.properties.width) ?? "";
    const caption = document.createElement("figcaption");
    caption.textContent = this.caption;
    figure.append(img, caption);
    figure.addEventListener("mousedown", clickToEdit(view));
    const file = this.target.replace(/(?:%[0-9a-f]{2})+/giu, (part) => decodeURIComponent(part));
    const { close } = showTikzFigure(
      {
        docPath: view.state.field(configField).metadata.path,
        source: "\\input{" + file + "}",
        language: file.endsWith(".tikzcd") ? "tikzcd" : "tikz",
        kind: "raw",
      },
      {
        waiting: () => {},
        show: (result) => {
          if (result.ok) {
            img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(result.svg);
            // The size is in the opening tag. The rest of the figure is not read.
            const opening = /<svg\b[^>]*>/u.exec(result.svg)?.[0] ?? "";
            const svg = sanitizedFragment(`${opening}</svg>`, "graphic").querySelector("svg");
            if (svg !== null) {
              const { width, height } = svg.viewBox.baseVal;
              // The browser decodes the image later. Its place has its size.
              img.style.aspectRatio = height > 0 ? `${width} / ${height}` : "";
              if (this.attributes.properties?.width === undefined) {
                const widthEm = tikzWidthEm(svg, result.texFontSizePt);
                img.style.width = widthEm === null ? "" : `${widthEm}em`;
              }
            }
            figure.replaceChildren(img, caption);
          } else {
            const failure = "log" in result ? result.log : result.kind;
            figure.replaceChildren(document.createTextNode(`Error: ${failure}`), caption);
          }
        },
      },
    );
    this.closeFigure.set(figure, close);
    return figure;
  }
}

function createWidget(state: EditorState, node: SyntaxNodeRef): WidgetType | undefined {
  const marks = node.node.getChildren("LinkMark");
  const titleNode = node.node.getChild("LinkTitle");
  const urlNode = node.node.getChild("URL");

  if (urlNode === null || marks.length < 2) {
    return undefined;
  }

  if (state.sliceDoc(node.from, node.to).includes("\n")) {
    return undefined;
  }

  const alt = state.sliceDoc(marks[0].to, marks[1].from);
  const title = titleNode === null ? alt : state.sliceDoc(titleNode.from, titleNode.to);
  const url = state.sliceDoc(urlNode.from, urlNode.to);

  let data: ParsedPandocAttributes = {};
  const nextSibling = node.node.nextSibling;
  if (nextSibling !== null && nextSibling.name === "PandocAttribute") {
    data = parsePandocAttributes(state.sliceDoc(nextSibling.from, nextSibling.to));
  }

  const target = url.replace(/^<(.+)>$/u, "$1");
  if (/\.(tikz|tikzcd)$/u.test(target) && !/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(target)) {
    return new TikzImageWidget(target, alt, data);
  }
  const resolvedImageSrc = resolveImageUrl(state.field(configField).metadata.path, url);
  return new ImageWidget(title, url, resolvedImageSrc, alt, data);
}

export const renderImages = [
  EditorView.baseTheme({
    "figure.image-preview": {
      position: "relative",
      display: "inline-block",
      textAlign: "center",
      cursor: "default",
      overflow: "hidden",
      "& img": {
        display: "block",
        position: "relative",
        maxWidth: "100%",
      },
      "& :not(img)": { opacity: "0" },
      "&:hover :not(img), &:focus-within :not(img)": { opacity: "1" },
      "& .image-size-info, & figcaption, & .open-externally-button": {
        position: "absolute",
        transition: "0.2s opacity ease",
        backgroundColor: "rgba(0, 0, 0, .7)",
        color: "white",
        fontSize: "12px",
        borderRadius: "6px",
        padding: "10px",
      },
      "& .image-size-info": {
        top: "10px",
        left: "10px",
      },
      "& .open-externally-button": {
        top: "10px",
        right: "10px",
        cursor: "pointer",
      },
      "& figcaption": {
        bottom: "10px",
        left: "10px",
        right: "10px",
        cursor: "text",
        caretColor: "rgb(255, 255, 255)",
        "&::selection": {
          color: "black",
          backgroundColor: "rgba(255, 255, 255, 0.8) !important",
        },
      },
    },
  }),
  renderInlineWidgets(["Image"], shouldHandleNode, createWidget),
];
