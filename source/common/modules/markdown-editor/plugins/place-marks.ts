/**
 * The marks of the places that the author left in a document, for Back and
 * Forward. As the marks of Vim they move with the text. The documents provider
 * has the history of a pane, and its entry names the mark (`DocumentLocation`).
 */

import { type EditorState, StateEffect, StateField, type TransactionSpec } from "@codemirror/state";
import type { DocumentLocation } from "@dzack/pandoc-editor/references/types";

interface MarkedPlace {
  readonly anchor: number;
  readonly head: number;
  /** The first position that the viewport showed. */
  readonly top: number;
}

/** As many as the history of a pane has. */
const LIMIT = 100;

const markPlace = StateEffect.define<{ mark: string; place: MarkedPlace }>();

export const placeMarks = StateField.define<ReadonlyMap<string, MarkedPlace>>({
  create: () => new Map(),
  update(marks, { docChanged, changes, effects }) {
    if (docChanged && marks.size > 0) {
      marks = new Map(
        [...marks].map(([mark, { anchor, head, top }]) => [
          mark,
          {
            anchor: changes.mapPos(anchor, 1),
            head: changes.mapPos(head, 1),
            top: changes.mapPos(top, 1),
          },
        ]),
      );
    }
    for (const effect of effects) {
      if (effect.is(markPlace)) {
        const { mark, place } = effect.value;
        marks = new Map([...[...marks].slice(1 - LIMIT), [mark, place]]);
      }
    }
    return marks;
  },
});

/** Marks a place, and gives the location the name of its mark. */
export function markedLocation(
  location: DocumentLocation,
  place: MarkedPlace,
): { location: DocumentLocation; transaction: TransactionSpec } {
  const mark = crypto.randomUUID();
  return {
    location: { ...location, mark },
    transaction: { effects: markPlace.of({ mark, place }) },
  };
}

/** Where the text of a location is now, if the editor has its mark. */
export function markOf(state: EditorState, { mark }: DocumentLocation): MarkedPlace | undefined {
  return mark === undefined ? undefined : state.field(placeMarks, false)?.get(mark);
}
