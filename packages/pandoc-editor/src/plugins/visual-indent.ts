import { type Range, RangeSet, StateEffect } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { syntaxTree } from "../language";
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
  // The lines that can answer for an indentation that has no measurement yet.
  const unmeasured = new Map<string, Array<{ line: number; textStart: number }>>();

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

      // The caret in the marks of a line shows their source, and code has its
      // own font: each of them has a width of its own.
      const textStart = line.from + columnLineTextStart;
      const source = rangeInPreviewSuppression(view.state, line.from, textStart, true);
      const measurementKey =
        (node.name === "CodeText" ? "code " : "text ") +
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

      const lines = unmeasured.get(measurementKey) ?? [];
      lines.push({ line: line.from, textStart });
      unmeasured.set(measurementKey, lines);
    }
  }

  if (unmeasured.size > 0) {
    view.requestMeasure({
      read(view) {
        if (view.state.doc !== requestedDoc) {
          return false;
        }
        const before = measurements.size;
        for (const [measurementKey, lines] of unmeasured) {
          // A fold or a drawing that takes the place of several lines draws no
          // text of any line but its first. A position in it has the place of
          // the end of the drawing.
          const drawn = lines.find(({ line }) => view.lineBlockAt(line).from === line);
          if (drawn === undefined) {
            continue;
          }
          // From the start of the line itself: a line in a box starts further
          // to the right, and the lines outside it share this measurement.
          const start = view.coordsAtPos(drawn.line);
          const text = view.coordsAtPos(drawn.textStart);
          if (start !== null && text !== null) {
            measurements.set(measurementKey, text.left - start.left + BASE_PADDING);
          }
        }
        return measurements.size > before;
      },
      write(changed) {
        if (changed) measured();
      },
      key: render,
    });
  }

  return Decoration.set(ranges, true);
}

const softwrapVisualIndentPlugin = ViewPlugin.define(
  (view) => {
    const measurements = new Map<string, number>();
    // The measurements belong to the font of the text, as the widths of
    // characters do in VS Code (`FontMeasurements`, by the `BareFontInfo`). The
    // character width that CodeMirror knows is no name for a font: it is the
    // mean of one short line of the window, so it changes with the lines there.
    const fontOfText = () => {
      const { font, letterSpacing } = getComputedStyle(view.contentDOM);
      return `${font} ${letterSpacing}`;
    };
    const sizesOfText = () => `${view.defaultCharacterWidth} ${view.defaultLineHeight}`;
    let font: string | undefined;
    let sizes: string | undefined;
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
    const readFont = {
      key: measurements,
      read: fontOfText,
      write(current: string) {
        if (font !== undefined && font !== current) {
          measurements.clear();
          measured();
        }
        font = current;
      },
    };
    // A font that arrives after the text was drawn with another one has the
    // same name and other widths.
    const fonts = (view.dom.ownerDocument as Document & { fonts?: FontFaceSet }).fonts;
    const fontsLoaded = ({ fontfaces }: FontFaceSetLoadEvent) => {
      if (fontfaces.some(({ family }) => font?.includes(family.replace(/["']/g, "")))) {
        measurements.clear();
        measured();
      }
    };
    fonts?.addEventListener("loadingdone", fontsLoaded);
    return {
      decorations: render(view, measurements, measured),
      tabDecorations: tabReplaceDeco.createDeco(view),
      measurements,

      update(u: ViewUpdate) {
        if (sizes !== sizesOfText()) {
          sizes = sizesOfText();
          view.requestMeasure(readFont);
        }
        this.decorations = render(u.view, this.measurements, measured);
        this.tabDecorations = tabReplaceDeco.updateDeco(u, this.tabDecorations);
      },
      destroy() {
        active = false;
        fonts?.removeEventListener("loadingdone", fontsLoaded);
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
