/**
 * The marks in the margin of a line: the fold arrow, the level of a heading,
 * the way back from a footnote.
 *
 * A gutter asks for the marks of each visible line before the browser paints,
 * so what a mark takes to find would hold up the letter that was typed. Here a
 * mark moves with its line, and the marks are looked for in an idle period
 * after the text is painted. Visual Studio Code does the same: a decoration in
 * its margin follows the text, and its folding ranges are computed after it.
 */

import { type Extension, Facet, RangeSet, RangeSetBuilder } from "@codemirror/state";
import {
  type BlockInfo,
  EditorView,
  type GutterMarker,
  gutter,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { foldedRanges } from "../language";
import { syntaxTreeChanged } from "../util/visible-syntax-nodes";

/** The mark of a line, or null for a line without one. */
export type FindMark = (view: EditorView, line: BlockInfo) => GutterMarker | null;

const kindsOfMarks = Facet.define<FindMark>();

function findMarks(view: EditorView, find: FindMark): RangeSet<GutterMarker> {
  const marks = new RangeSetBuilder<GutterMarker>();
  for (const line of view.viewportLineBlocks) {
    const mark = find(view, line);
    if (mark !== null) {
      marks.add(line.from, line.from, mark);
    }
  }
  return marks.finish();
}

const marksOfLines = ViewPlugin.fromClass(
  class {
    private marks = new Map<FindMark, RangeSet<GutterMarker>>();
    private asked: number | undefined;

    constructor(private readonly view: EditorView) {
      this.find();
    }

    of(find: FindMark): RangeSet<GutterMarker> {
      return this.marks.get(find) ?? RangeSet.empty;
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) {
        for (const [find, marks] of this.marks) {
          this.marks.set(find, marks.map(update.changes));
        }
      }
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTreeChanged(update) ||
        foldedRanges(update.startState) !== foldedRanges(update.state) ||
        update.startState.facet(kindsOfMarks) !== update.state.facet(kindsOfMarks)
      ) {
        this.asked ??= requestIdleCallback(() => {
          this.asked = undefined;
          if (this.find()) {
            // The gutters take the marks with the next update of the view.
            this.view.dispatch({});
          }
        });
      }
    }

    destroy(): void {
      if (this.asked !== undefined) {
        cancelIdleCallback(this.asked);
      }
    }

    /** Whether a visible line has another mark than before. */
    private find(): boolean {
      const { from, to } = this.view.viewport;
      const before = this.marks;
      this.marks = new Map(
        this.view.state.facet(kindsOfMarks).map((find) => [find, findMarks(this.view, find)]),
      );
      return [...this.marks].some(
        ([find, marks]) => !RangeSet.eq([before.get(find) ?? RangeSet.empty], [marks], from, to),
      );
    }
  },
);

/** A gutter whose marks follow the text. */
export function marginMarks(
  find: FindMark,
  config: Omit<Parameters<typeof gutter>[0], "markers" | "lineMarker">,
): Extension {
  return [
    kindsOfMarks.of(find),
    marksOfLines,
    gutter({ ...config, markers: (view) => view.plugin(marksOfLines)?.of(find) ?? RangeSet.empty }),
  ];
}
