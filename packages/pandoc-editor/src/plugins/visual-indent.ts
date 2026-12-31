import { type Range, RangeSet, StateEffect } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { foldedRanges, syntaxTree } from "../language";
import { SpaceWidget } from "../renderers/render-emphasis";
import { rangeInPreviewSuppression } from "../util/range-in-preview-suppression";
import { revealingSelectionField } from "../util/revealing-selection";

export const VISUAL_INDENT_EXEMPT_CLASS = "visual-indent-exempt";

const visualIndentExemptTheme = EditorView.baseTheme({
  [`.${VISUAL_INDENT_EXEMPT_CLASS} .cm-line`]: {
    paddingLeft: "revert !important",
    textIndent: "revert !important",
  },
});

const BASE_PADDING = 6;
const indentationMeasured = StateEffect.define<null>();

const WHITESPACE_RE = /^([ \t]+)/;

const LISTMARK_RE = /^(\s*(?:[+*-](?:\s\[[x\s]\])?|\d+\.)\s)/;

const QUOTEMARK_RE = /^((?:[ ]{0,3}\>)+[ ]?)/;

const tabReplaceDeco = new MatchDecorator({
  regexp: /\t/g,
  boundary: /[^\t]/g,
  decoration: (_match, view, _pos) =>
    Decoration.replace({ widget: new SpaceWidget(view.state.tabSize) }),
});

function render(
  view: EditorView,
  measurements: Map<string, number>,
  measured: () => void,
): RangeSet<Decoration> {
  const ranges: Array<Range<Decoration>> = [];
  const requestedDoc = view.state.doc;

  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      pos = line.to + 1;

      const node = syntaxTree(view.state).resolve(line.from, 1);
      if (node.name === "CodeText" && node.parent?.name !== "IndentedCode") {
        continue;
      }

      const match =
        LISTMARK_RE.exec(line.text) ??
        QUOTEMARK_RE.exec(line.text) ??
        WHITESPACE_RE.exec(line.text);
      if (match === null) {
        continue;
      }

      const columnLineTextStart = match[1].length;

      // The caret in the marks of a line shows their source, which has a width
      // of its own.
      const textStart = line.from + columnLineTextStart;
      const source = rangeInPreviewSuppression(view.state, line.from, textStart, true);
      const measurementKey =
        (source ? "source " : "drawn ") +
        line.text.slice(0, columnLineTextStart).replace("\t", " ".repeat(view.state.tabSize));

      const indent = measurements.get(measurementKey);
      if (indent !== undefined) {
        const deco = Decoration.line({
          attributes: {
            style: `text-indent: -${indent - BASE_PADDING}px; padding-left: ${indent}px;`,
          },
        });
        ranges.push(deco.range(line.from));
        continue;
      }

      view.requestMeasure({
        read(view) {
          if (view.state.doc !== requestedDoc) {
            return false;
          }
          const pos = textStart;

          const folded = foldedRanges(view.state).iter(pos);
          while (folded.value) {
            if (pos >= folded.from && pos <= folded.to) {
              return false;
            }
            folded.next();
          }

          const base = view.contentDOM.getBoundingClientRect().left;
          const coords = view.coordsAtPos(pos);
          if (coords === null) {
            return false;
          }
          measurements.set(measurementKey, coords.left - base);
          return true;
        },
        write(changed) {
          if (changed) measured();
        },
        key: measurementKey,
      });
    }
  }

  return Decoration.set(ranges, true);
}

const softwrapVisualIndentPlugin = ViewPlugin.define(
  (view) => {
    const measurements = new Map<string, number>();
    // The font that the measurements belong to, by the sizes that the editor
    // knows of it.
    const fontOf = ({ defaultCharacterWidth, defaultLineHeight }: EditorView) =>
      `${defaultCharacterWidth} ${defaultLineHeight}`;
    let font = fontOf(view);
    let active = true;
    let queued = false;
    const measured = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) view.dispatch({ effects: indentationMeasured.of(null) });
      });
    };
    return {
      decorations: render(view, measurements, measured),
      tabDecorations: tabReplaceDeco.createDeco(view),
      measurements,

      update(u: ViewUpdate) {
        if (font !== fontOf(u.view)) {
          font = fontOf(u.view);
          this.measurements.clear();
        }
        this.decorations = render(u.view, this.measurements, measured);
        this.tabDecorations = tabReplaceDeco.updateDeco(u, this.tabDecorations);
      },
      destroy() {
        active = false;
      },
    };
  },
  {
    decorations(value) {
      return RangeSet.join([value.decorations, value.tabDecorations]);
    },
  },
);

export const softwrapVisualIndent = [
  revealingSelectionField,
  softwrapVisualIndentPlugin,
  visualIndentExemptTheme,
];
