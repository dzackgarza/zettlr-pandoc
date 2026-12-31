/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        renderPandoc
 * CVM-Role:        View
 * Maintainer:      Bennie Milburn
 * License:         GNU GPL v3
 *
 * Description:     This renderer displays Pandoc spans using
 *                  Decorations and Pandoc Divs using BlockWrappers,
 *                  rendering the attributes defined for the node as
 *                  they would be displayed by pandoc
 *
 * END HEADER
 */

import {
  type EditorSelection,
  type EditorState,
  type Range,
  type RangeSet,
} from "@codemirror/state";
import {
  BlockWrapper,
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { syntaxTree, syntaxTreeAvailable } from "@dzack/pandoc-editor/language";
import { VISUAL_INDENT_EXEMPT_CLASS } from "@dzack/pandoc-editor/plugins/visual-indent";
import {
  placeCursorAt,
  placeCursorFromRenderedPoint,
} from "@dzack/pandoc-editor/renderers/reveal-rendered-source";
import {
  changedTexCommands,
  documentTexCommands,
  texCommandKeys,
  texCommandsAt,
} from "@dzack/pandoc-editor/util/document-tex-commands";
import {
  incrementalNodeDecorations,
  NO_CHANGED_VALUES,
  type NodeDrawing,
  ShownValues,
  type SourceRange,
} from "@dzack/pandoc-editor/util/incremental-node-decorations";
import { MATH_DELIMITERS } from "@dzack/pandoc-editor/util/math-delimiters";
import {
  divIsUnclosed,
  divModelFromNode,
  type PandocDivModel,
} from "@dzack/pandoc-editor/util/pandoc-div-model";
import { parsePandocAttributes } from "@dzack/pandoc-editor/util/parse-pandoc-attributes";
import {
  caretReachChanged,
  previewSuppressionChanged,
  rangeInPreviewSuppression,
} from "@dzack/pandoc-editor/util/range-in-preview-suppression";
import { rangeInSelection } from "@dzack/pandoc-editor/util/range-in-selection";
import { revealingSelection } from "@dzack/pandoc-editor/util/revealing-selection";
import { visitVisibleSyntaxNodes } from "@dzack/pandoc-editor/util/visible-syntax-nodes";
import { reportError } from "source/common/util/error-reporting";
import { mathJaxToElem } from "source/common/util/mathtex-to-html";
import { configField } from "../util/configuration";
import { referenceBadgeAnchor, referenceBadgeAnchorsRemoved } from "./render-reference-definitions";

function createSpanDecorations(view: EditorView): RangeSet<Decoration> {
  const ranges: Range<Decoration>[] = [];

  const includeAdjacent = view.state.field(configField).previewModeShowSyntaxWhenCursorIsAdjacent;

  visitVisibleSyntaxNodes(view, (node) => {
    if (rangeInPreviewSuppression(view.state, node.from, node.to, includeAdjacent)) {
      return;
    }

    if (node.name !== "PandocSpan") {
      return;
    }

    const marks = node.node.getChildren("PandocSpanMark");
    const attrs = node.node.getChild("PandocAttribute");

    // Pandoc spans must have an attribute node
    if (!attrs) {
      return;
    }

    // Something went wrong
    if (marks.length !== 2) {
      return;
    }

    // Only style the text within the marks
    const from = marks[0].to;
    const to = marks[1].from;

    // Do not apply styling to empty spans
    if (from === to) {
      return;
    }

    // An identifier or class list the span does not name is not rendered: an
    // empty `id` is not a valid HTML identifier.
    const attributes = parsePandocAttributes(view.state.sliceDoc(attrs.from, attrs.to));
    const markAttributes: Record<string, string> = { ...attributes.properties };
    if (attributes.id !== undefined) {
      markAttributes.id = attributes.id;
    }
    if (attributes.classes !== undefined) {
      markAttributes.class = attributes.classes.join(" ");
    }

    const deco = Decoration.mark({ attributes: markAttributes });

    ranges.push(deco.range(from, to));
  });

  return Decoration.set(ranges, true);
}

type PandocDivState = "active" | "ancestor" | "inactive";

interface InlineTitlePart {
  kind: "text" | "math";
  value: string;
}

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

/**
 * The math delimiters of a div title. The amsthm filter puts the title into
 * the optional argument of the theorem environment, where TeX reads inline
 * math; a display delimiter there stays text.
 */
const TITLE_MATH_DELIMITERS = MATH_DELIMITERS.filter((pair) => !pair.display);
const DISPLAY_OPENERS = MATH_DELIMITERS.filter((pair) => pair.display).map((pair) => pair.open);

/** Split a div title into its text and its inline math. */
function inlineTitleParts(title: string): InlineTitlePart[] {
  const parts: InlineTitlePart[] = [];
  let textStart = 0;
  let cursor = 0;

  const pushText = (to: number): void => {
    if (to > textStart) {
      parts.push({ kind: "text", value: title.slice(textStart, to) });
    }
  };

  while (cursor < title.length) {
    if (isEscapedAt(title, cursor)) {
      cursor++;
      continue;
    }
    const displayOpen = DISPLAY_OPENERS.find((open) => title.startsWith(open, cursor));
    if (displayOpen !== undefined) {
      cursor += displayOpen.length;
      continue;
    }
    const pair = TITLE_MATH_DELIMITERS.find((candidate) =>
      title.startsWith(candidate.open, cursor),
    );
    if (pair === undefined) {
      cursor++;
      continue;
    }
    const { open, close } = pair;

    let closing = cursor + open.length;
    while (closing < title.length) {
      const matchesClose = title.startsWith(close, closing) && !isEscapedAt(title, closing);
      if (matchesClose && (close !== "$" || title[closing + 1] !== "$")) {
        break;
      }
      closing++;
    }
    if (closing >= title.length) {
      cursor += open.length;
      continue;
    }

    pushText(cursor);
    parts.push({
      kind: "math",
      value: title.slice(cursor + open.length, closing),
    });
    cursor = closing + close.length;
    textStart = cursor;
  }

  pushText(title.length);
  return parts;
}

function appendRenderedTitle(target: HTMLElement, title: string, texDefinitions: string): void {
  for (const part of inlineTitleParts(title)) {
    if (part.kind === "text") {
      target.append(document.createTextNode(part.value));
      continue;
    }
    const math = document.createElement("span");
    math.classList.add("pandoc-div-header-math");
    mathJaxToElem(part.value, math, "inline", texDefinitions);
    target.append(math);
  }
}

class PandocDivHeaderWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly title: string | undefined,
    readonly id: string | undefined,
    /** The document's definitions of the commands in the title, as TeX. */
    readonly texDefinitions: string,
  ) {
    super();
  }

  eq(other: PandocDivHeaderWidget): boolean {
    return (
      other.label === this.label &&
      other.title === this.title &&
      other.id === this.id &&
      other.texDefinitions === this.texDefinitions
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const header = document.createElement("span");
    header.classList.add("pandoc-div-header");

    const label = document.createElement("span");
    label.classList.add("pandoc-div-header-label");
    label.textContent = this.label;
    header.append(label);

    if (this.title !== undefined && this.title.trim() !== "") {
      const title = document.createElement("span");
      title.classList.add("pandoc-div-header-title");
      appendRenderedTitle(title, this.title, this.texDefinitions);
      header.append(title);
    }

    // The header replaces the line that holds the id of the div, so the
    // badges of that id get their room in the header.
    if (this.id !== undefined) {
      header.append(referenceBadgeAnchor(view));
    }

    return header;
  }

  destroy(dom: HTMLElement): void {
    referenceBadgeAnchorsRemoved(dom);
  }
}

// The opening lines of the divs that an editor reported as not modeled. Such
// a div stays in that condition while the author writes it, and each
// transaction collects the visible divs again: one report names the div.
const reportedDivs = new WeakMap<EditorView, Set<string>>();

function reportUnmodeledDiv(view: EditorView, from: number, to: number): void {
  const opening = view.state.doc.lineAt(from).text;
  let reported = reportedDivs.get(view);
  if (reported === undefined) {
    reported = new Set();
    reportedDivs.set(view, reported);
  }
  if (reported.has(opening)) {
    return;
  }
  reported.add(opening);
  reportError(
    "Pandoc fenced div at " +
      String(from) +
      ":" +
      String(to) +
      " was recognized by the live parser but could not be modeled by the renderer; " +
      "raw source remains visible.",
  );
}

function collectVisibleDivs(view: EditorView): PandocDivModel[] {
  const divs = new Map<string, PandocDivModel>();

  visitVisibleSyntaxNodes(view, (node) => {
    if (node.name !== "PandocDiv") {
      return;
    }

    const key = `${node.from}:${node.to}`;
    if (!divs.has(key)) {
      const model = divModelFromNode(view.state.doc, node.node);
      if (model !== undefined) {
        divs.set(key, model);
      } else if (
        !divIsUnclosed(node.node) &&
        syntaxTreeAvailable(view.state, view.state.doc.length)
      ) {
        reportUnmodeledDiv(view, node.from, node.to);
      }
    }
  });

  return [...divs.values()];
}

function activeDivs(
  divs: PandocDivModel[],
  selection: EditorSelection,
  includeAdjacent: boolean,
): Set<PandocDivModel> {
  const active = new Set<PandocDivModel>();
  for (const range of selection.ranges) {
    const touched = divs.filter((div) => {
      return includeAdjacent
        ? range.to >= div.from && range.from <= div.to
        : range.to > div.from && range.from < div.to;
    });
    for (const candidate of touched) {
      const containsDeeperTouchedDiv = touched.some((other) => {
        return (
          other !== candidate &&
          candidate.from <= other.from &&
          candidate.to >= other.to &&
          (candidate.from !== other.from || candidate.to !== other.to)
        );
      });
      if (!containsDeeperTouchedDiv) {
        active.add(candidate);
      }
    }
  }
  return active;
}

function stateForDiv(div: PandocDivModel, active: Set<PandocDivModel>): PandocDivState {
  if (active.has(div)) {
    return "active";
  }

  const containsActiveDiv = [...active].some((activeDiv) => {
    return div.from <= activeDiv.from && div.to >= activeDiv.to;
  });
  return containsActiveDiv ? "ancestor" : "inactive";
}

function presentationAttributes(
  div: PandocDivModel,
  state: PandocDivState,
): Record<string, string> {
  return {
    class: ["pandoc-div", `pandoc-div--${state}`, `pandoc-div--${div.family}`].join(" "),
    "data-pandoc-div-state": state,
    "data-pandoc-div-family": div.family,
    "data-pandoc-div-label": div.label,
    "data-pandoc-div-from": String(div.from),
    "data-pandoc-div-depth": String(Math.min(div.depth, 3)),
  };
}

function contentAttributes(div: PandocDivModel, state: PandocDivState): Record<string, string> {
  const presentation = presentationAttributes(div, state);
  return {
    ...presentation,
    class: [presentation.class, ...div.classes].join(" "),
  };
}

function authoredMetadataAttributes(div: PandocDivModel): Record<string, string> {
  const authoredTitle = div.properties.title;
  const description = [
    div.id === undefined ? undefined : `#${div.id}`,
    ...div.classes.map((className) => `.${className}`),
    authoredTitle,
  ]
    .filter((value) => value !== undefined)
    .join(" ");

  return {
    ...(div.id === undefined ? {} : { "data-pandoc-authored-id": div.id }),
    ...(description === "" ? {} : { title: description }),
  };
}

function wrapperRank(div: PandocDivModel): number {
  // CodeMirror nests lower-ranked wrappers inside higher-ranked wrappers.
  return Math.max(1, 90 - div.depth);
}

function addFenceWrappers(
  ranges: Range<BlockWrapper>[],
  div: PandocDivModel,
  state: PandocDivState,
): void {
  const openWrapper = BlockWrapper.create({
    tagName: "pandoc-div-open-wrapper",
    attributes: {
      ...presentationAttributes(div, state),
      ...authoredMetadataAttributes(div),
      ...(state === "inactive"
        ? { role: "button", tabindex: "0", "aria-label": `Edit ${div.label} fenced div` }
        : {}),
    },
    rank: wrapperRank(div),
  });
  const closeWrapper = BlockWrapper.create({
    tagName: "pandoc-div-close-wrapper",
    attributes: presentationAttributes(div, state),
    rank: wrapperRank(div),
  });
  ranges.push(openWrapper.range(div.openFrom, div.openTo));
  ranges.push(closeWrapper.range(div.closeFrom, div.closeTo));
}

/**
 * The headers of the divs whose nodes touch a range. A div has a header while
 * it is inactive, and it is inactive exactly while no selection range touches
 * it: a touched div is active itself or holds the active div.
 */
function divHeaderDecorations(state: EditorState, from: number, to: number): NodeDrawing {
  const ranges: Range<Decoration>[] = [];
  const shownValues: Range<ShownValues>[] = [];
  const includeAdjacent = state.field(configField).previewModeShowSyntaxWhenCursorIsAdjacent;
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.name !== "PandocDiv") {
        return;
      }
      const div = divModelFromNode(state.doc, node.node);
      if (div === undefined) {
        if (!divIsUnclosed(node.node) && syntaxTreeAvailable(state, state.doc.length)) {
          reportError(
            "Pandoc fenced div at " +
              String(node.from) +
              ":" +
              String(node.to) +
              " was recognized by the live parser but could not be modeled by the renderer; " +
              "raw source remains visible.",
          );
        }
        return;
      }
      if (!rangeInSelection(revealingSelection(state), div.from, div.to, includeAdjacent)) {
        const { title } = div.properties;
        if (title !== undefined) {
          shownValues.push(
            new ShownValues(texCommandKeys(title)).range(div.openFrom, div.contentFrom),
          );
        }
        ranges.push(
          Decoration.replace({
            widget: new PandocDivHeaderWidget(
              div.label,
              title,
              div.id,
              title === undefined ? "" : texCommandsAt(state, div.from).usedBy(title),
            ),
            block: true,
          }).range(div.openFrom, div.contentFrom),
        );
      }
    },
  });
  return { decorations: ranges, shownValues };
}

/**
 * The header of a div depends on a selection anywhere in the div, so the reach
 * of a selection range is the start of each div that the range touches.
 */
function divHeaderReach(state: EditorState, ranges: readonly SourceRange[]): SourceRange[] {
  const starts: SourceRange[] = [];
  const tree = syntaxTree(state);
  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(node) {
        if (node.name === "PandocDiv") {
          starts.push({ from: node.from, to: node.from });
        }
      },
    });
  }
  return starts;
}

const pandocDivHeaderField = incrementalNodeDecorations({
  decorate: divHeaderDecorations,
  changedValues: (before, after) => new Set(changedTexCommands(before, after)),
  // The start of each div that the old or the new selection touches.
  changedReach: (transaction) => {
    const selected = revealingSelection(transaction.startState);
    const selects = revealingSelection(transaction.state);
    if (!transaction.docChanged && selected === selects && !caretReachChanged(transaction)) {
      return [];
    }
    const changes = transaction.changes;
    return [
      ...divHeaderReach(transaction.startState, selected.ranges).map((start) => ({
        from: changes.mapPos(start.from, -1),
        to: changes.mapPos(start.to, 1),
      })),
      ...divHeaderReach(transaction.state, selects.ranges),
    ];
  },
});

function createDivDecorations(view: EditorView): RangeSet<BlockWrapper> {
  const ranges: Range<BlockWrapper>[] = [];
  const includeAdjacent = view.state.field(configField).previewModeShowSyntaxWhenCursorIsAdjacent;
  const divs = collectVisibleDivs(view);
  const active = activeDivs(divs, revealingSelection(view.state), includeAdjacent);

  for (const div of divs) {
    const state = stateForDiv(div, active);

    if (state === "active") {
      const attributes = presentationAttributes(div, state);
      attributes.class = `${attributes.class} ${VISUAL_INDENT_EXEMPT_CLASS}`;
      const wrapper = BlockWrapper.create({
        tagName: "pandoc-div-active-wrapper",
        attributes,
        rank: wrapperRank(div),
      });
      ranges.push(wrapper.range(div.openFrom, div.closeTo));
      continue;
    }

    addFenceWrappers(ranges, div, state);
    if (div.contentFrom < div.contentTo) {
      const attributes = contentAttributes(div, state);
      attributes.class = `${attributes.class} ${VISUAL_INDENT_EXEMPT_CLASS}`;
      const wrapper = BlockWrapper.create({
        tagName: state === "ancestor" ? "pandoc-div-ancestor-wrapper" : "pandoc-div-wrapper",
        attributes,
        rank: wrapperRank(div),
      });
      ranges.push(wrapper.range(div.contentFrom, div.contentTo));
    }
  }

  return BlockWrapper.set(ranges, true);
}

/**
 * Handles activating an inactive div's source from its rendered open-fence
 * label. Shared by the mousedown and keydown plugin event handlers.
 */
function revealDivSource(event: MouseEvent | KeyboardEvent, view: EditorView): boolean {
  const { target } = event;
  if (!(target instanceof Element)) {
    return false;
  }

  const label = target.closest('pandoc-div-open-wrapper[data-pandoc-div-state="inactive"]');
  const from = label?.getAttribute("data-pandoc-div-from");
  if (from !== null && from !== undefined) {
    const anchor = Number(from);
    if (event instanceof MouseEvent) {
      placeCursorAt(view, event, anchor);
      return true;
    }
    event.preventDefault();
    event.stopPropagation();
    view.dispatch({ selection: { anchor }, scrollIntoView: true });
    view.focus();
    return true;
  }

  if (!(event instanceof MouseEvent)) {
    return false;
  }

  // Replacement widgets (math, citations, images, diagrams...) own their
  // activation and exact source range. Do not turn their click into a generic
  // div-body click.
  if (target.closest("[data-preview-source-length]") !== null) {
    return false;
  }

  const panel = target.closest<HTMLElement>('pandoc-div-wrapper[data-pandoc-div-state="inactive"]');
  if (panel === null) {
    return false;
  }
  const panelFrom = Number(panel.dataset.pandocDivFrom);
  const panelModel = collectVisibleDivs(view).find((div) => div.from === panelFrom);
  if (panelModel === undefined) {
    return false;
  }
  return placeCursorFromRenderedPoint(view, event, panelModel.contentFrom, panelModel.contentTo);
}

const pandocDivSpanPlugin = ViewPlugin.fromClass(
  class {
    spanDecorations: DecorationSet;
    divWrappers: RangeSet<BlockWrapper>;

    constructor(view: EditorView) {
      this.spanDecorations = createSpanDecorations(view);
      this.divWrappers = createDivDecorations(view);
    }

    update(update: ViewUpdate) {
      // The syntax-tree comparison matters when the initial parse misses the
      // synchronous time slice: the parser finishes asynchronously and applies
      // its tree in a transaction that changes neither doc, viewport, nor
      // selection. Without recomputing there, divs that were not yet parsed at
      // construction would stay unwrapped until the next interaction.
      if (
        update.docChanged ||
        update.viewportChanged ||
        previewSuppressionChanged(update) ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      ) {
        this.spanDecorations = createSpanDecorations(update.view);
        this.divWrappers = createDivDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.spanDecorations,
    provide: (plugin) =>
      EditorView.blockWrappers.of((view) => {
        return view.plugin(plugin)?.divWrappers ?? BlockWrapper.set([]);
      }),
    eventHandlers: {
      mousedown: (event, view) => {
        if (!revealDivSource(event, view)) {
          return false;
        }
        return true;
      },
      keydown: (event, view) => {
        if (event.key !== "Enter" && event.key !== " ") {
          return false;
        }

        if (!revealDivSource(event, view)) {
          return false;
        }
        return true;
      },
    },
  },
);

// Accent variables per semantic family, applied identically to the content
// wrapper and the open-fence wrapper. Kept as one generated map so the family
// list cannot drift between element types.
const SEMANTIC_FAMILY_ACCENTS = Object.fromEntries(
  ["result", "definition", "explanation", "task", "warning", "proof", "float"].map((family) => [
    `pandoc-div-wrapper.pandoc-div--${family}, pandoc-div-open-wrapper.pandoc-div--${family}`,
    { "--pandoc-div-accent": `var(--zettlr-editor-pandoc-div-${family})` },
  ]),
);

export const renderPandoc = [
  documentTexCommands,
  pandocDivHeaderField,
  pandocDivSpanPlugin,
  EditorView.baseTheme({
    // This must be set to `display: block` so that the
    // attributes are applied correctly. We use `!important`
    // here so that any styling defined by the div does not
    // apply.
    "pandoc-div-wrapper, pandoc-div-ancestor-wrapper, pandoc-div-active-wrapper": {
      display: "block !important",
      flex: "initial !important",
      height: "initial !important",
      width: "initial !important",
      maxWidth: "100%",
      minWidth: "0",
      boxSizing: "border-box",
      whiteSpace: "pre-wrap !important",
      overflowWrap: "anywhere !important",
    },
    "pandoc-div-wrapper": {
      "--pandoc-div-accent": "var(--zettlr-editor-pandoc-div-generic)",
      "--pandoc-div-surface": "color-mix(in srgb, var(--pandoc-div-accent) 7%, transparent)",
      position: "relative",
      margin: "0",
      padding: "0 0.8em 0 0.9em",
      borderLeft: "3px solid var(--pandoc-div-accent)",
      borderRadius: "0 0.35em 0.35em 0",
      backgroundColor: "var(--pandoc-div-surface)",
    },
    ...SEMANTIC_FAMILY_ACCENTS,
    "pandoc-div-wrapper.pandoc-div--proof": {
      borderLeftStyle: "dotted",
    },
    // A float holds content rather than prose, so it reads as a container:
    // the same neutral tone as a generic div, with a dashed edge and its own
    // badge (Figure, Table, Listing) to tell the two apart.
    "pandoc-div-wrapper.pandoc-div--float": {
      borderLeftStyle: "dashed",
    },
    // The visual-indent line decorations are reverted through the
    // VISUAL_INDENT_EXEMPT_CLASS contract owned by the visual-indent plugin.
    "pandoc-div-wrapper .cm-line, pandoc-div-ancestor-wrapper .cm-line, pandoc-div-active-wrapper .cm-line":
      {
        whiteSpace: "pre-wrap !important",
        overflowWrap: "anywhere !important",
      },
    "pandoc-div-open-wrapper, pandoc-div-close-wrapper": {
      display: "block",
    },
    'pandoc-div-open-wrapper[data-pandoc-div-state="inactive"]': {
      position: "relative",
      cursor: "text",
      userSelect: "none",
    },
    'pandoc-div-open-wrapper[data-pandoc-div-state="inactive"] > .cm-line, pandoc-div-close-wrapper[data-pandoc-div-state="inactive"] > .cm-line, pandoc-div-open-wrapper[data-pandoc-div-state="ancestor"] > .cm-line, pandoc-div-close-wrapper[data-pandoc-div-state="ancestor"] > .cm-line':
      {
        visibility: "hidden",
      },
    // The header is one run of text: the label, the title and the room of
    // the reference badges wrap as words do, so a long title is whole in a
    // narrow editor.
    ".pandoc-div-header": {
      display: "block",
      maxWidth: "100%",
      minHeight: "1.55em",
      lineHeight: "1.55",
      pointerEvents: "none",
      visibility: "visible",
      whiteSpace: "normal",
      overflowWrap: "anywhere",
    },
    ".pandoc-div-header-label": {
      display: "inline-flex",
      alignItems: "center",
      // 1.55 times the default editor font size, in the unit of the label.
      height: "2.15em",
      marginRight: "0.5em",
      padding: "0 0.55em",
      boxSizing: "border-box",
      verticalAlign: "middle",
      whiteSpace: "nowrap",
      border: "1px solid color-mix(in srgb, var(--pandoc-div-accent) 35%, transparent)",
      borderRadius: "999px",
      color: "var(--pandoc-div-accent)",
      backgroundColor: "color-mix(in srgb, var(--pandoc-div-accent) 8%, transparent)",
      fontSize: "0.72rem",
      fontWeight: "600",
      letterSpacing: "0.035em",
      lineHeight: "inherit",
      textTransform: "uppercase",
    },
    ".pandoc-div-header-title": {
      color: "inherit",
      fontSize: "0.9em",
      fontWeight: "550",
      textTransform: "none",
      verticalAlign: "middle",
    },
    ".pandoc-div-header-math mjx-container": {
      margin: "0 !important",
      fontSize: "1em !important",
    },
    "pandoc-div-open-wrapper": { "--pandoc-div-accent": "var(--zettlr-editor-pandoc-div-generic)" },
    "pandoc-div-open-wrapper.pandoc-div--generic .pandoc-div-header-label": {
      fontFamily: "var(--zettlr-editor-code-font)",
      fontWeight: "500",
      letterSpacing: "normal",
      textTransform: "none",
    },
    'pandoc-div-open-wrapper[data-pandoc-div-state="inactive"]:focus-visible .pandoc-div-header-label':
      {
        outline: "2px solid var(--pandoc-div-accent)",
        outlineOffset: "2px",
      },
    "pandoc-div-ancestor-wrapper": {
      marginLeft: "0.25em",
      paddingLeft: "0.7em",
      borderLeft: "1px solid color-mix(in srgb, currentColor 22%, transparent)",
    },
    'pandoc-div-wrapper[data-pandoc-div-depth="1"], pandoc-div-wrapper[data-pandoc-div-depth="2"], pandoc-div-wrapper[data-pandoc-div-depth="3"]':
      {
        borderLeftWidth: "2px",
        backgroundColor: "transparent",
      },
    'pandoc-div-open-wrapper[data-pandoc-div-depth="1"] .pandoc-div-header-label, pandoc-div-open-wrapper[data-pandoc-div-depth="2"] .pandoc-div-header-label, pandoc-div-open-wrapper[data-pandoc-div-depth="3"] .pandoc-div-header-label':
      {
        fontSize: "0.68rem",
        fontWeight: "550",
      },
    "pandoc-div-active-wrapper": {
      margin: "0",
      paddingLeft: "0.65em",
      borderLeft: "2px solid color-mix(in srgb, currentColor 28%, transparent)",
      backgroundColor: "color-mix(in srgb, currentColor 2.5%, transparent)",
    },
    // The classes `.mark`, `.underline`, and
    // `.smallcaps` are used by pandoc spans
    ".mark .cm-pandoc-span": {
      backgroundColor: "var(--zettlr-editor-highlight-color)",
    },
    ".underline .cm-pandoc-span": {
      textDecoration: "underline",
    },
    ".smallcaps .cm-pandoc-span": {
      fontVariantCaps: "small-caps",
    },
  }),
];
