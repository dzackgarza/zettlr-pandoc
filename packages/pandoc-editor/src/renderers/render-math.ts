/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        MathRenderer
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This renderer displays math equations.
 *
 * END HEADER
 */

import { type EditorState, Facet, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import {
  type RowJoin,
  type RowJoinedWidget,
  renderBlockWidgets,
} from "@dzack/pandoc-editor/renderers/base-renderer";
import clickToEdit from "@dzack/pandoc-editor/renderers/click-to-edit";
import {
  cancelTypesetting,
  drawEquation,
  type Equation,
  typesetThenDraw,
} from "@dzack/pandoc-editor/renderers/draw-equation";
import { typesetAhead } from "@dzack/pandoc-editor/renderers/typeset-ahead";
import {
  changedTexCommands,
  documentTexCommands,
  texCommandKeys,
  texCommandsAt,
} from "@dzack/pandoc-editor/util/document-tex-commands";
import { stripMathDelimiters } from "@dzack/pandoc-editor/util/math-delimiters";
import { rangeInPreviewSuppression } from "@dzack/pandoc-editor/util/range-in-preview-suppression";
import { revealingSelection } from "@dzack/pandoc-editor/util/revealing-selection";
import { type SyntaxNode, type SyntaxNodeRef } from "@lezer/common";
import { pandocLatexMathEnvironmentAtStart } from "@lezer/markdown";
import { requireEditorHost } from "../host";
import { previewConfiguration } from "../util/configuration";

/** Shows the context menu of a drawn equation, whose source starts at the position. */
export type EquationMenu = (
  view: EditorView,
  equation: string,
  coordinates: { x: number; y: number },
  position: number,
) => void;

export const equationMenus = Facet.define<EquationMenu>();

/** The heights in the page of the display equations that were drawn. */
const drawnHeights = new Map<string, number>();

/** The height of a line of a display equation that was never drawn. */
const ESTIMATED_LINE_HEIGHT = 40;

class MathWidget extends WidgetType implements RowJoinedWidget {
  constructor(
    readonly equation: string,
    readonly displayMode: boolean,
    /** The document's definitions of the commands in the equation, as TeX. */
    readonly definitions: string,
  ) {
    super();
  }

  /** A display equation fills its row, so no character is joined to it. */
  get rowJoin(): RowJoin {
    return this.displayMode ? "row" : "box";
  }

  eq(other: MathWidget): boolean {
    return (
      other.equation === this.equation &&
      other.displayMode === this.displayMode &&
      other.definitions === this.definitions
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const elem = document.createElement("span");
    elem.classList.add("preview-math");
    this.draw(elem, view);
    elem.addEventListener("mousedown", clickToEdit(view));
    elem.addEventListener("contextmenu", (event) => {
      for (const showMenu of view.state.facet(equationMenus)) {
        event.preventDefault();
        showMenu(view, this.equation, { x: event.clientX, y: event.clientY }, view.posAtDOM(elem));
      }
    });
    return elem;
  }

  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    if (
      dom.dataset.equation === this.equation &&
      dom.dataset.definitions === this.definitions &&
      dom.dataset.mathMode === (this.displayMode ? "display" : "inline")
    ) {
      return true; // No need to update
    }

    this.draw(dom, view);
    return true;
  }

  get estimatedHeight(): number {
    if (!this.displayMode) {
      return -1;
    }
    return (
      drawnHeights.get(this.equation) ?? this.equation.split("\n").length * ESTIMATED_LINE_HEIGHT
    );
  }

  get shown(): Equation {
    return {
      source: this.equation,
      mode: this.displayMode ? "display" : "inline",
      definitions: this.definitions,
    };
  }

  private draw(dom: HTMLElement, view: EditorView): void {
    const { math } = requireEditorHost(view.state);
    const equation = this.shown;
    dom.dataset.equation = this.equation;
    dom.dataset.definitions = this.definitions;
    dom.dataset.mathMode = equation.mode;
    if (this.displayMode) {
      drawEquation(view, dom, math, equation, this.estimatedHeight, (height) => {
        drawnHeights.set(this.equation, height);
      });
    } else {
      drawEquation(view, dom, math, equation);
    }
  }

  destroy(dom: HTMLElement): void {
    cancelTypesetting(dom);
  }

  ignoreEvent(_event: Event): boolean {
    return true; // By default ignore all events
  }
}

function shouldHandleNode(node: SyntaxNodeRef): boolean {
  // Pandoc keeps LaTeX math environments such as align/equation as
  // RawInline(tex). The syntax node stays RawInline; createWidget checks the
  // exact Pandoc math-environment subset before rendering it with MathJax.
  if (node.type.name === "RawInline") {
    return true;
  }

  // This parser should look for InlineCode and FencedCode and then immediately
  // check its first CodeMark child to ensure its contents only include $ or $$.
  if (!["InlineCode", "FencedCode"].includes(node.type.name)) {
    return false;
  }

  // We've got some code. Let's now make sure that we have a CodeMark and it's
  // either 2 long (if FencedCode) or 1-2 (if InlineCode)
  const firstChild = node.node.firstChild; // Accessing node.node will force-calc the tree here
  if (firstChild === null || firstChild.type.name !== "CodeMark") {
    return false;
  }

  const markSpan = firstChild.to - firstChild.from;

  if (markSpan !== 2 && node.type.name === "FencedCode") {
    return false;
  }

  return true; // There's reason to assume we are indeed dealing with a math equation
}

/**
 * The text of a node as Pandoc reads it, without the marks of a quote around
 * it: these stand at each line of an equation in a quote.
 */
function textWithoutQuoteMarks(state: EditorState, { from, to }: SyntaxNodeRef): string {
  let text = "";
  let read = from;
  syntaxTree(state).iterate({
    from,
    to,
    enter: ({ name, from: markFrom, to: markTo }) => {
      if (name === "QuoteMark" && markFrom >= read && markTo <= to) {
        text += state.sliceDoc(read, markFrom);
        read = state.sliceDoc(markTo, markTo + 1) === " " ? markTo + 1 : markTo;
      }
    },
  });
  return text + state.sliceDoc(read, to);
}

/** The equation of a node, or null for code that is no math. */
function equationOf(
  state: EditorState,
  node: SyntaxNodeRef,
): { equation: string; display: boolean } | null {
  const nodeText = textWithoutQuoteMarks(state, node);

  if (node.type.name === "RawInline") {
    const environment = pandocLatexMathEnvironmentAtStart(nodeText);
    if (environment === null || environment.end !== nodeText.length) {
      return null;
    }
    return { equation: nodeText, display: environment.display };
  }

  // Recognizes $…$, $$…$$, \(…\) and \[…\]; returns null for regular code.
  return stripMathDelimiters(nodeText);
}

function createWidget(state: EditorState, node: SyntaxNodeRef): MathWidget | undefined {
  const includeAdjacent = previewConfiguration(state).previewModeShowSyntaxWhenCursorIsAdjacent;

  // Don't render if the selection is within the node
  if (rangeInPreviewSuppression(state, node.from, node.to, includeAdjacent)) {
    return undefined;
  }

  const math = equationOf(state, node);
  return math === null
    ? undefined
    : new MathWidget(
        math.equation,
        math.display,
        texCommandsAt(state, node.from).usedBy(math.equation),
      );
}

/**
 * The drawing of a display equation below its source, while the author edits
 * the source. It draws after the text of the key, so that no key waits for
 * MathJax; until then the drawing before it stays.
 */
class EquationPreview extends WidgetType {
  constructor(
    readonly equation: string,
    /** The document's definitions of the commands in the equation, as TeX. */
    readonly definitions: string,
  ) {
    super();
  }

  eq(other: EquationPreview): boolean {
    return other.equation === this.equation && other.definitions === this.definitions;
  }

  toDOM(view: EditorView): HTMLElement {
    const elem = document.createElement("div");
    elem.classList.add("equation-preview");
    // A press on the drawing leaves the caret and the focus in the source.
    elem.addEventListener("mousedown", (event) => event.preventDefault());
    this.updateDOM(elem, view);
    return elem;
  }

  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    // A later key has its own drawing, which replaces this one.
    const { math } = requireEditorHost(view.state);
    const { equation: source, definitions } = this;
    typesetThenDraw(dom, math, { source, mode: "display", definitions }, () => {
      math.render(source, dom, "display", definitions);
      view.requestMeasure();
    });
    return true;
  }

  destroy(dom: HTMLElement): void {
    cancelTypesetting(dom);
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** The display equation around or beside the position whose source shows. */
function editedDisplayEquation(
  state: EditorState,
  position: number,
): { node: SyntaxNode; equation: string } | null {
  const includeAdjacent = previewConfiguration(state).previewModeShowSyntaxWhenCursorIsAdjacent;
  for (const side of [-1, 1] as const) {
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, side);
    for (; node !== null; node = node.parent) {
      const math = shouldHandleNode(node) ? equationOf(state, node) : null;
      if (math?.display === true) {
        if (rangeInPreviewSuppression(state, node.from, node.to, includeAdjacent)) {
          return { node, equation: math.equation };
        }
        break;
      }
    }
  }
  return null;
}

/** A selection that leaves the equation is about more than the equation. */
function equationPreviews(state: EditorState): DecorationSet {
  const previews = new Map<number, Range<Decoration>>();
  for (const range of revealingSelection(state).ranges) {
    const edited = editedDisplayEquation(state, range.head);
    if (edited === null || range.from < edited.node.from || range.to > edited.node.to) {
      continue;
    }
    const { equation, node } = edited;
    const definitions = texCommandsAt(state, node.from).usedBy(equation);
    previews.set(
      node.from,
      Decoration.widget({
        widget: new EquationPreview(equation, definitions),
        block: true,
        side: 1,
      }).range(state.doc.lineAt(node.to).to),
    );
  }
  return Decoration.set([...previews.values()], true);
}

const equationPreviewField = StateField.define<DecorationSet>({
  create: equationPreviews,
  update: (_previews, transaction) => equationPreviews(transaction.state),
  provide: (field) => EditorView.decorations.from(field),
});

export const renderMath = [
  documentTexCommands,
  renderBlockWidgets(["InlineCode", "FencedCode", "RawInline"], shouldHandleNode, createWidget, {
    shownBy: (state, node) => {
      const math = equationOf(state, node);
      return math === null ? [] : texCommandKeys(math.equation);
    },
    changed: changedTexCommands,
  }),
  equationPreviewField,
  typesetAhead((widget) => (widget instanceof MathWidget ? widget.shown : null)),
  EditorView.baseTheme({
    ".preview-math-source": {
      color: "var(--zettlr-editor-code-color)",
    },
    ".preview-math-source[data-math-mode=display]": {
      display: "inline-block",
      width: "100%",
      overflow: "hidden",
      textAlign: "center",
      whiteSpace: "pre",
    },
    // The margins of the equation belong to the drawing. CodeMirror does not
    // see a margin that reaches out of a widget, and takes all lines below for
    // higher than they are.
    ".equation-preview": {
      display: "flow-root",
    },
    // MathJax CommonHTML overrides
    "mjx-container": {
      fontSize: "1.1em", // reduce font-size of math a bit
      display: "inline-block", // needed for display math to behave properly
      userSelect: "none", // Disable user text selection
    },
    'mjx-container[display="true"]': {
      width: "100%", // display math should be centered
    },
  }),
];
