/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        HeadingRenderer
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This renderer hides heading marks, analogously to the
 *                  emphasis renderer. The reason this is not integrated into
 *                  the emphasis renderer is because this renderer was always
 *                  controlled by a different setting; so keeping it separate
 *                  makes the logic predictable for the users.
 *
 * END HEADER
 */

import { type Extension, type Range, type RangeSet } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { syntaxTree } from "../language";
import { markdownHeadingLevel } from "../util/heading-level";
import {
  previewSuppressionChanged,
  rangeInPreviewSuppression,
} from "../util/range-in-preview-suppression";
import { syntaxTreeChanged, visitVisibleSyntaxNodes } from "../util/visible-syntax-nodes";

function hideHeadingMarks(view: EditorView): RangeSet<Decoration> {
  const ranges: Array<Range<Decoration>> = [];
  const hiddenDeco = Decoration.replace({});

  visitVisibleSyntaxNodes(view, (node) => {
    // Headings must always show their syntax even if the cursor is only
    // adjacent for a proper UX. If we didn't do that, users would have to
    // click within this element to show the heading characters, which is
    // undesirable.
    if (rangeInPreviewSuppression(view.state, node.from, node.to, true)) {
      return;
    }

    if (node.name !== "ATXHeading") {
      return;
    }

    const mark = node.node.getChild("HeaderMark");
    if (mark === null) {
      return;
    }

    const span = view.state.sliceDoc(mark.to, node.to);
    let offset = 0;
    while (span.charAt(offset) === " ") {
      offset++;
    }
    ranges.push(hiddenDeco.range(mark.from, mark.to + offset));
    return false;
  });

  return Decoration.set(ranges, true);
}

/**
 * Font sizing is presentation, not syntax. HTML/editor themes have six native
 * heading size slots, so levels above six deliberately reuse the h6 size while
 * retaining their exact semantic level in `data-heading-level`.
 */
function headingLevelDecorations(view: EditorView): DecorationSet {
  const ranges: Array<Range<Decoration>> = [];
  visitVisibleSyntaxNodes(view, (node) => {
    const level = markdownHeadingLevel(node.node);
    if (level === null) {
      return;
    }
    const sizeClass = level < 6 ? `cm-pandoc-heading-size-${level}` : "cm-pandoc-heading-size-6";
    ranges.push(
      Decoration.line({
        attributes: {
          class: `cm-pandoc-heading-line ${sizeClass}`,
          "data-heading-level": String(level),
        },
      }).range(view.state.doc.lineAt(node.from).from),
    );
    return false;
  });
  return Decoration.set(ranges, true);
}

const headingLevelPresentation = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = headingLevelDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTreeChanged(update)) {
        this.decorations = headingLevelDecorations(update.view);
      }
    }
  },
  { decorations: (view) => view.decorations },
);

export const renderHeadings = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = hideHeadingMarks(view);
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTreeChanged(update) ||
        previewSuppressionChanged(update)
      ) {
        this.decorations = hideHeadingMarks(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);

// Second part of this file: Define a heading gutter.

class HeadingMarkGutter extends GutterMarker {
  constructor(private readonly level: number) {
    super();
  }

  eq(other: HeadingMarkGutter): boolean {
    return other.level === this.level;
  }

  toDOM() {
    const mark = document.createElement("div");
    mark.textContent = `h${this.level}`;
    return mark;
  }
}

export const headingGutter: Extension[] = [
  headingLevelPresentation,
  gutter({
    class: "cm-heading-gutter",
    renderEmptyElements: false,
    initialSpacer: () => new HeadingMarkGutter(1),
    lineMarker(view, line, _otherMarkers) {
      const node = syntaxTree(view.state).resolve(line.from, 1);
      if (node.name !== "HeaderMark") {
        return null;
      }

      const parent = node.parent;
      if (parent === null || parent.name !== "ATXHeading") {
        return null;
      }

      const level = markdownHeadingLevel(parent);
      if (level === null) {
        return null;
      }

      return new HeadingMarkGutter(level);
    },
  }),
  EditorView.baseTheme({
    ".cm-heading-gutter .cm-gutterElement": {
      display: "flex",
      alignItems: "center",
    },
    ".cm-heading-gutter .cm-gutterElement div": {
      fontFamily: "monospace",
      opacity: "0.3",
      fontSize: "80%",
    },
  }),
];
