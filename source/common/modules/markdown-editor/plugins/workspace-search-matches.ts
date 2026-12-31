/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace search matches
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Marks what the workspace search finds in a document. The
 *                  matches are found in the text of the editor, as Visual
 *                  Studio Code does for an open file of its search
 *                  (`FileMatch.bindModel`) and the search of CodeMirror for the
 *                  text in view. The positions that the search reports belong
 *                  to the text that it read: the author can change the text
 *                  before they arrive, and a mark behind the end of the
 *                  document makes the editor refuse every later letter.
 *
 * END HEADER
 */

import { type Range, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

/** Gives the global expression of the search, or none for a document without results. */
export const workspaceSearchEffect = StateEffect.define<RegExp | null>();

export const workspaceSearchField = StateField.define<RegExp | null>({
  create: () => null,
  update(pattern, { effects }) {
    for (const effect of effects) {
      if (effect.is(workspaceSearchEffect)) {
        return effect.value;
      }
    }
    return pattern;
  },
});

// The search plugin has the look of cm-selectionMatch.
const matchMark = Decoration.mark({ class: "cm-selectionMatch" });

/** The text beside the view that the expression sees, as in @codemirror/search. */
const MARGIN = 250;

function matchesInView({ state, visibleRanges }: EditorView): DecorationSet {
  const pattern = state.field(workspaceSearchField);
  if (pattern === null) {
    return Decoration.none;
  }
  const { length } = state.doc;
  const parts: Array<{ start: number; end: number }> = [];
  for (const { from, to } of visibleRanges) {
    const start = Math.max(0, from - MARGIN);
    const end = Math.min(to + MARGIN, length);
    const last = parts.at(-1);
    if (last !== undefined && start <= last.end) {
      last.end = end;
    } else {
      parts.push({ start, end });
    }
  }
  const marks: Array<Range<Decoration>> = [];
  for (const { start, end } of parts) {
    for (const match of state.sliceDoc(start, end).matchAll(pattern)) {
      const from = start + match.index;
      const to = from + match[0].length;
      // The document goes on where the part ends: what `^`, `$` or `\b` find
      // there is no match in the document.
      const atCut = (from === start && start > 0) || (to === end && end < length);
      if (from < to && !atCut) {
        marks.push(matchMark.range(from, to));
      }
    }
  }
  return Decoration.set(marks);
}

const matchMarks = ViewPlugin.fromClass(
  class {
    marks: DecorationSet;

    constructor(view: EditorView) {
      this.marks = matchesInView(view);
    }

    update({ docChanged, startState, state, view, viewportChanged }: ViewUpdate): void {
      const pattern = state.field(workspaceSearchField);
      const changed = pattern !== startState.field(workspaceSearchField);
      if (changed || (pattern !== null && (docChanged || viewportChanged))) {
        this.marks = matchesInView(view);
      }
    }
  },
  { decorations: ({ marks }) => marks },
);

export const workspaceSearchMatches = [workspaceSearchField, matchMarks];
