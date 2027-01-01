/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        renderYamlFrontmatter
 * CVM-Role:        View
 * License:         GNU GPL v3
 *
 * Description:     Draws a YAML metadata block as a Properties card. The card
 *                  is drawn around the lines of the document: its opening
 *                  line shows the title, the number of properties and the
 *                  state of the YAML. The author types in the YAML as in any
 *                  other line, with the caret, the undo history and the keys
 *                  of the document. The title folds the card as the arrow in
 *                  the gutter does.
 *
 * END HEADER
 */

import { type EditorState, type Range } from "@codemirror/state";
import { BlockWrapper, Decoration, EditorView, WidgetType } from "@codemirror/view";
import {
  foldable,
  foldEffect,
  foldedRanges,
  syntaxTree,
  unfoldEffect,
} from "@dzack/pandoc-editor/language";
import {
  incrementalNodeDecorations,
  NO_CHANGED_VALUES,
  type NodeDrawing,
  type SourceRange,
} from "@dzack/pandoc-editor/util/incremental-node-decorations";
import {
  previewSuppressionChangedRanges,
  rangeInPreviewSuppression,
} from "@dzack/pandoc-editor/util/range-in-preview-suppression";
import YAML from "yaml";
import { configField } from "../util/configuration";

interface YamlSummary {
  valid: boolean;
  propertyCount: number | null;
}

function summarizeYaml(source: string): YamlSummary {
  const document = YAML.parseDocument(source, { prettyErrors: false });
  if (document.errors.length > 0) {
    return { valid: false, propertyCount: null };
  }

  const value: unknown = document.toJS({ maxAliasCount: 100 });
  if (value !== null && !Array.isArray(value) && typeof value === "object") {
    return { valid: true, propertyCount: Object.keys(value).length };
  }
  return { valid: true, propertyCount: null };
}

/** The folded range that begins in the opening line of a card. */
function foldOfCard(state: EditorState, line: SourceRange): SourceRange | null {
  let folded: SourceRange | null = null;
  foldedRanges(state).between(line.from, line.to, (from, to) => {
    if (from >= line.from && to > line.to) {
      folded = { from, to };
    }
  });
  return folded;
}

/** The arrow of the card, with its title while the fence is not shown. */
class CardTitleWidget extends WidgetType {
  constructor(readonly title: string) {
    super();
  }

  eq(other: CardTitleWidget): boolean {
    return other.title === this.title;
  }

  toDOM(): HTMLElement {
    const toggle = document.createElement("span");
    toggle.classList.add("yaml-frontmatter-toggle");

    const arrow = document.createElement("span");
    arrow.classList.add("yaml-frontmatter-arrow");
    arrow.textContent = "›";
    arrow.setAttribute("aria-hidden", "true");
    toggle.append(arrow);

    if (this.title !== "") {
      const heading = document.createElement("span");
      heading.classList.add("yaml-frontmatter-heading");
      heading.textContent = this.title;
      toggle.append(heading);
    }
    return toggle;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/** The number of properties and, for YAML that does not parse, its state. */
class CardSummaryWidget extends WidgetType {
  constructor(readonly summary: YamlSummary) {
    super();
  }

  eq(other: CardSummaryWidget): boolean {
    return (
      other.summary.valid === this.summary.valid &&
      other.summary.propertyCount === this.summary.propertyCount
    );
  }

  toDOM(): HTMLElement {
    const { propertyCount, valid } = this.summary;
    const summary = document.createElement("span");
    summary.classList.add("yaml-frontmatter-summary");

    const count = document.createElement("span");
    count.classList.add("yaml-frontmatter-count");
    count.textContent = propertyCount === null ? "YAML" : String(propertyCount);
    summary.append(count);

    if (!valid) {
      const status = document.createElement("span");
      status.classList.add("yaml-frontmatter-status");
      status.textContent = "Invalid YAML";
      summary.append(status);
    }
    return summary;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const openingLineOf = {
  valid: Decoration.line({ class: "yaml-frontmatter-header" }),
  invalid: Decoration.line({ class: "yaml-frontmatter-header yaml-frontmatter-invalid" }),
};
const closingLine = Decoration.line({ class: "yaml-frontmatter-end" });
const hiddenFence = Decoration.replace({});

function frontmatterDecorations(state: EditorState, from: number, to: number): NodeDrawing {
  const ranges: Array<Range<Decoration>> = [];
  const includeAdjacent = state.field(configField).previewModeShowSyntaxWhenCursorIsAdjacent;
  const showsSource = (start: number, end: number): boolean =>
    rangeInPreviewSuppression(state, start, end, includeAdjacent);

  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.name !== "YAMLFrontmatter") {
        return;
      }
      const content = node.node.getChild("CodeText");
      const opening = node.node.getChild("YAMLFrontmatterStart");
      const closing = node.node.getChild("YAMLFrontmatterEnd");
      if (content === null || opening === null || closing === null) {
        return false;
      }

      const openingLine = state.doc.lineAt(opening.from);
      const summary = summarizeYaml(state.sliceDoc(content.from, content.to));
      ranges.push(openingLineOf[summary.valid ? "valid" : "invalid"].range(openingLine.from));
      ranges.push(
        showsSource(opening.from, opening.to)
          ? Decoration.widget({ widget: new CardTitleWidget(""), side: -1 }).range(opening.from)
          : Decoration.replace({ widget: new CardTitleWidget("Properties") }).range(
              opening.from,
              opening.to,
            ),
      );
      ranges.push(
        Decoration.widget({ widget: new CardSummaryWidget(summary), side: 1 }).range(
          openingLine.to,
        ),
      );

      ranges.push(closingLine.range(state.doc.lineAt(closing.from).from));
      if (!showsSource(closing.from, closing.to)) {
        ranges.push(hiddenFence.range(closing.from, closing.to));
      }
      return false;
    },
  });

  return { decorations: ranges, shownValues: [] };
}

const frontmatterField = incrementalNodeDecorations({
  decorate: frontmatterDecorations,
  changedValues: () => NO_CHANGED_VALUES,
  changedReach: previewSuppressionChangedRanges,
});

const blockWrapper = BlockWrapper.create({
  tagName: "div",
  attributes: { class: "yaml-frontmatter-block" },
  rank: 1,
});
const cardWrapper = BlockWrapper.create({
  tagName: "section",
  attributes: { class: "yaml-frontmatter-card", "aria-label": "YAML document properties" },
  rank: 0,
});

/** The cards, from the opening to the closing line of each. */
const frontmatterCards = EditorView.blockWrappers.compute([frontmatterField], (state) => {
  const cards: Array<Range<BlockWrapper>> = [];
  let opening = 0;
  const cursor = state.field(frontmatterField).decorations.iter();
  for (; cursor.value !== null; cursor.next()) {
    if (cursor.value === openingLineOf.valid || cursor.value === openingLineOf.invalid) {
      opening = cursor.from;
    } else if (cursor.value === closingLine) {
      cards.push(blockWrapper.range(opening, cursor.from + 1));
      cards.push(cardWrapper.range(opening, cursor.from + 1));
    }
  }
  return BlockWrapper.set(cards, true);
});

/**
 * A press on the title folds the card or opens it again. The caret stays where
 * it is, and the keyboard stays in the text, as with the arrow in the gutter.
 * The opening line that shows its source takes the press as text, apart from
 * its arrow.
 */
const foldOnPress = EditorView.domEventHandlers({
  mousedown(event, view) {
    const { target } = event;
    if (event.button !== 0 || !(target instanceof Element)) {
      return false;
    }
    const header = target.closest(".yaml-frontmatter-header");
    if (header === null || target.closest(".cm-foldPlaceholder") !== null) {
      return false;
    }
    const drawn = header.querySelector(".yaml-frontmatter-heading") !== null;
    if (!drawn && target.closest(".yaml-frontmatter-toggle") === null) {
      return false;
    }
    const line = view.state.doc.lineAt(view.posAtDOM(header));
    const folded = foldOfCard(view.state, line);
    const range = folded ?? foldable(view.state, line.from, line.to);
    if (range === null) {
      return false;
    }
    event.preventDefault();
    view.dispatch({ effects: (folded === null ? foldEffect : unfoldEffect).of(range) });
    view.focus();
    return true;
  },
});

export const renderYamlFrontmatter = [
  frontmatterField,
  frontmatterCards,
  foldOnPress,
  EditorView.baseTheme({
    // CodeMirror measures a wrapper by its border box, so the space around the
    // card is padding of a wrapper of its own, never a margin of the card.
    ".yaml-frontmatter-block": {
      display: "block",
      padding: "0.65em 0 1em",
    },
    ".yaml-frontmatter-card": {
      display: "block",
      boxSizing: "border-box",
      maxWidth: "100%",
      overflow: "hidden",
      backgroundColor: "color-mix(in srgb, currentColor 2.5%, transparent)",
      border: "1px solid color-mix(in srgb, currentColor 16%, transparent)",
      borderRadius: "0.35em",
    },
    ".yaml-frontmatter-card:has(> .yaml-frontmatter-invalid)": {
      borderColor: "color-mix(in srgb, var(--zettlr-editor-error-color) 45%, transparent)",
    },
    ".yaml-frontmatter-card > .cm-line": {
      padding: "0 0.83em",
      // The card is the background of its code.
      backgroundColor: "transparent",
      fontFamily: "var(--zettlr-editor-code-font)",
      fontSize: "0.9em",
      lineHeight: "1.5",
    },
    ".yaml-frontmatter-card > .yaml-frontmatter-header": {
      padding: "0.42em 0.78em",
      color: "var(--zettlr-editor-secondary-color)",
      backgroundColor: "color-mix(in srgb, currentColor 2.5%, transparent)",
      borderBottom: "1px solid color-mix(in srgb, currentColor 13%, transparent)",
    },
    ".yaml-frontmatter-card > .yaml-frontmatter-header + .cm-line": {
      paddingTop: "0.55em",
    },
    ".yaml-frontmatter-card > .yaml-frontmatter-header:has(.cm-foldPlaceholder)": {
      borderBottomWidth: "0",
    },
    ".yaml-frontmatter-header:has(.yaml-frontmatter-heading), .yaml-frontmatter-toggle": {
      cursor: "pointer",
    },
    // The label that the fence of a metadata block has in the raw text.
    ".yaml-frontmatter-header .cm-yaml-frontmatter-start::after": {
      display: "none !important",
    },
    ".yaml-frontmatter-arrow": {
      display: "inline-block",
      marginRight: "0.6em",
      fontSize: "0.72rem",
      transform: "rotate(90deg)",
    },
    ".yaml-frontmatter-header:has(.cm-foldPlaceholder) .yaml-frontmatter-arrow": {
      transform: "rotate(0deg)",
    },
    ".yaml-frontmatter-heading": {
      fontFamily: "var(--zettlr-editor-font)",
      fontSize: "0.72rem",
      fontWeight: "650",
      letterSpacing: "0.04em",
      textTransform: "uppercase",
    },
    ".yaml-frontmatter-summary": {
      fontFamily: "var(--zettlr-editor-font)",
      userSelect: "none",
    },
    ".yaml-frontmatter-count": {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      minWidth: "1.35em",
      height: "1.35em",
      marginLeft: "0.7em",
      padding: "0 0.34em",
      boxSizing: "border-box",
      fontSize: "0.68rem",
      border: "1px solid color-mix(in srgb, currentColor 18%, transparent)",
      borderRadius: "999px",
    },
    ".yaml-frontmatter-status": {
      float: "right",
      fontSize: "0.72rem",
      color: "var(--zettlr-editor-error-color)",
    },
  }),
];
