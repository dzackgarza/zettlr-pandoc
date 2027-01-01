/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        MermaidRenderer
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This renderer displays mermaid graphs.
 *
 * END HEADER
 */

import { type EditorState } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import { renderBlockWidgets } from "@dzack/pandoc-editor/renderers/base-renderer";
import clickToEdit from "@dzack/pandoc-editor/renderers/click-to-edit";
import { codeBlockSource } from "@dzack/pandoc-editor/util/code-block-source";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import { type SyntaxNodeRef } from "@lezer/common";
import mermaid, { type MermaidConfig } from "mermaid";
import { configField } from "../util/configuration";

// Define some default options
const DEFAULT_MERMAID_OPTIONS: MermaidConfig = {
  securityLevel: "strict",
  htmlLabels: false,
  theme: "default",
  startOnLoad: false, // Do not immediately scan the document
  suppressErrorRendering: true, // Never render unasked error codes
};

// Always re-initialize mermaid as soon as the darkMode changes
const ipcRenderer = window.ipc;
ipcRenderer.on("config-provider", (event, { command, payload }) => {
  if (command === "update" && payload === "darkMode") {
    const isDarkMode = window.config.get("darkMode") as boolean;
    const theme = isDarkMode ? "dark" : "default";
    mermaid.initialize({ ...DEFAULT_MERMAID_OPTIONS, theme });
  }
});

// Initially, set the dark theme
mermaid.initialize(DEFAULT_MERMAID_OPTIONS);

function onError(err: unknown, container: HTMLElement) {
  container.classList.add("error");
  if (err instanceof Error) {
    reportError(err);
    container.innerText = `${trans("Could not render Graph:")}\n\n${err.message}`;
  } else {
    container.innerText = trans("Could not render Graph.");
  }
}

class MermaidWidget extends WidgetType {
  readonly rowJoin = "row";

  constructor(
    readonly graph: string,
    readonly darkMode: boolean,
  ) {
    super();
  }

  eq(other: MermaidWidget): boolean {
    return other.graph === this.graph && this.darkMode === other.darkMode;
  }

  toDOM(view: EditorView): HTMLElement {
    const elem = document.createElement("span");
    elem.classList.add("mermaid-chart");
    elem.dataset.graph = this.graph;
    elem.dataset.darkTheme = String(this.darkMode);

    this.draw(elem, view);

    elem.addEventListener("mousedown", clickToEdit(view));
    return elem;
  }

  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    if (dom.dataset.graph === this.graph && dom.dataset.darkTheme === String(this.darkMode)) {
      return true; // No update necessary
    }

    this.draw(dom, view);
    return true;
  }

  private draw(elem: HTMLElement, view: EditorView): void {
    elem.innerText = trans("Rendering mermaid graph …");
    mermaid
      .render(`graphDiv${Date.now()}`, this.graph)
      .then((result) => {
        setSanitizedHTML(elem, result.svg, "graphic");
      })
      .catch((err: unknown) => onError(err, elem))
      // The chart has another height than the line that announced it.
      .finally(() => view.requestMeasure());
  }

  ignoreEvent(event: Event): boolean {
    // The rendered chart owns its mouse gesture. Letting CodeMirror process
    // mousedown first can move the document selection, de-render the chart,
    // and make the later click resolve against different DOM geometry.
    return event instanceof MouseEvent;
  }
}

function shouldHandleNode(node: SyntaxNodeRef): boolean {
  // This parser should look for FencedCode with a CodeInfo string of at least 7
  if (node.type.name !== "FencedCode") {
    return false;
  }

  // We've got some code. Ensure we have an info string
  const codeInfo = node.node.getChild("CodeInfo");
  if (codeInfo === null) {
    return false;
  }

  // The span needs to be at least 7 characters (= `mermaid`) long, but may be
  // longer (to account for, e.g., Pandoc fenced attributes)
  if (codeInfo.to - codeInfo.from < 7) {
    return false;
  }

  return true;
}

function createWidget(state: EditorState, node: SyntaxNodeRef): MermaidWidget | undefined {
  // This function is called after the `shouldHandleNode` function, so we can
  // disregard its checks here.
  const codeInfo = node.node.getChild("CodeInfo")!;
  const infoString = state.sliceDoc(codeInfo.from, codeInfo.to);

  // The infostring can either be plain "mermaid" or a Pandoc attribute string
  // that includes the class `.mermaid` (see the Pandoc manual:
  // https://pandoc.org/MANUAL.html#extension-fenced_code_attributes)
  if (infoString !== "mermaid" && !/^{.*\.mermaid.*}$/i.test(infoString)) {
    return undefined;
  }

  const code = codeBlockSource(node.node, state.sliceDoc.bind(state));

  if (code === null) {
    return undefined;
  }

  // NOTE: We have to pass the current value of the darkMode config value to
  // see in what mode the mermaid graph has actually been rendered to re-render
  // the graph if necessary
  return new MermaidWidget(code.source, state.field(configField).darkMode);
}

export const renderMermaid = renderBlockWidgets(["FencedCode"], shouldHandleNode, createWidget, {
  shownBy: () => ["dark-mode"],
  changed: (before, after) =>
    before.field(configField).darkMode !== after.field(configField).darkMode ? ["dark-mode"] : [],
});
