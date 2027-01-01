/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Raw TeX renderer
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Draws the raw TeX blocks that a reader of the document sees
 *                  as text: a LaTeX list as a list, and a block of command
 *                  definitions as one line that names them. A block with
 *                  anything else stays source.
 *
 * END HEADER
 */

import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { requireEditorHost } from "../host";
import {
  changedTexCommands,
  documentTexCommands,
  texCommandKeys,
  texCommandsAt,
} from "../util/document-tex-commands";
import { type LatexInline, type LatexList, latexListOf } from "../util/latex-lists";
import { rawBlockSourceFromNode } from "../util/raw-latex-block";
import { onlyTexDefinitions } from "../util/tex-commands";
import { renderBlockWidgets } from "./base-renderer";
import clickToEdit from "./click-to-edit";
import { drawEquation } from "./draw-equation";

function sourceOf(state: EditorState, node: SyntaxNodeRef): string {
  return rawBlockSourceFromNode(node.node, (from, to) => state.sliceDoc(from, to));
}

/** Puts a text of LaTeX into an element of the page. */
export function drawInlines(
  parent: HTMLElement,
  inlines: readonly LatexInline[],
  view: EditorView,
  definitions: string,
): void {
  for (const inline of inlines) {
    switch (inline.kind) {
      case "text":
        parent.append(inline.text);
        break;
      case "math": {
        const math = document.createElement("span");
        drawEquation(view, math, requireEditorHost(view.state).math, {
          source: inline.source,
          mode: inline.display ? "display" : "inline",
          definitions,
        });
        parent.append(math);
        break;
      }
      case "style": {
        const element = document.createElement(inline.element);
        drawInlines(element, inline.content, view, definitions);
        parent.append(element);
        break;
      }
      case "line":
        parent.append(document.createElement("br"));
        break;
      case "paragraph": {
        const gap = document.createElement("span");
        gap.className = "raw-tex-paragraph";
        parent.append(gap);
        break;
      }
      case "list":
        parent.append(drawList(inline, view, definitions));
        break;
    }
  }
}

function drawList(list: LatexList, view: EditorView, definitions: string): HTMLElement {
  if (list.environment === "description") {
    const element = document.createElement("dl");
    for (const { label = [], content } of list.items) {
      const term = document.createElement("dt");
      drawInlines(term, label, view, definitions);
      const description = document.createElement("dd");
      drawInlines(description, content, view, definitions);
      element.append(term, description);
    }
    return element;
  }
  const element = document.createElement(list.environment === "itemize" ? "ul" : "ol");
  let number = 0;
  for (const { label, content } of list.items) {
    const item = document.createElement("li");
    if (label !== undefined) {
      // As in LaTeX, an item with its own label does not count.
      item.className = "raw-tex-own-label";
      const mark = document.createElement("span");
      drawInlines(mark, label, view, definitions);
      item.append(mark, " ");
    } else {
      number++;
      if (element instanceof HTMLOListElement) {
        item.value = number;
      }
      if (list.labelOf !== undefined) {
        item.style.listStyleType = JSON.stringify(`${list.labelOf(number)} `);
      }
    }
    drawInlines(item, content, view, definitions);
    element.append(item);
  }
  return element;
}

class LatexListWidget extends WidgetType {
  readonly rowJoin = "row";

  constructor(
    readonly source: string,
    readonly list: LatexList,
    /** The document's definitions of the commands in the list, as TeX. */
    readonly definitions: string,
  ) {
    super();
  }

  eq(other: LatexListWidget): boolean {
    return other.source === this.source && other.definitions === this.definitions;
  }

  toDOM(view: EditorView): HTMLElement {
    const element = document.createElement("div");
    element.className = "raw-tex-list";
    element.append(drawList(this.list, view, this.definitions));
    element.addEventListener("mousedown", clickToEdit(view));
    return element;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class DefinitionsWidget extends WidgetType {
  readonly rowJoin = "row";

  constructor(readonly names: string) {
    super();
  }

  eq(other: DefinitionsWidget): boolean {
    return other.names === this.names;
  }

  toDOM(view: EditorView): HTMLElement {
    const element = document.createElement("div");
    element.className = "raw-tex-definitions";
    const label = requireEditorHost(view.state).ui.translate("TeX definitions:");
    element.textContent = `${label} ${this.names}`;
    element.addEventListener("mousedown", clickToEdit(view));
    return element;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function createWidget(state: EditorState, node: SyntaxNodeRef): WidgetType | undefined {
  const source = sourceOf(state, node);
  const list = latexListOf(source);
  if (list !== undefined) {
    return new LatexListWidget(source, list, texCommandsAt(state, node.from).usedBy(source));
  }
  // One line of source is as short as the line that names its commands.
  if (!source.trim().includes("\n")) {
    return undefined;
  }
  const definitions = onlyTexDefinitions(source);
  return definitions === undefined
    ? undefined
    : new DefinitionsWidget(definitions.map(({ name }) => `\\${name}`).join("  "));
}

export const renderRawTex = [
  documentTexCommands,
  renderBlockWidgets(["RawBlock"], () => true, createWidget, {
    shownBy: (state, node) => {
      const source = sourceOf(state, node);
      return latexListOf(source) === undefined ? [] : texCommandKeys(source);
    },
    changed: changedTexCommands,
  }),
  EditorView.baseTheme({
    ".raw-tex-list": {
      whiteSpace: "normal",
    },
    ".raw-tex-list :is(ul, ol, dl)": {
      margin: "0",
      paddingLeft: "2em",
    },
    ".raw-tex-list dt": {
      fontWeight: "bold",
      marginLeft: "-2em",
    },
    ".raw-tex-list dd": {
      margin: "0",
    },
    ".raw-tex-own-label": {
      listStyleType: "none",
    },
    ".raw-tex-paragraph": {
      display: "block",
      height: "0.6em",
    },
    // The names of the commands, as faint as the marks of the source.
    ".raw-tex-definitions": {
      opacity: "0.6",
      fontFamily: "monospace",
      fontSize: "0.85em",
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "pre",
    },
  }),
];
