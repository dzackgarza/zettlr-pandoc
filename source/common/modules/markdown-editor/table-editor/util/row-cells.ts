/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The cells of a row
 * CVM-Role:        Utility
 * License:         GNU GPL v3
 *
 * Description:     A cell of a drawn table holds the letters that the author
 *                  writes in it, and a vertical bar is one of them (#330), as in
 *                  a table of a word processor. In the source that bar would end
 *                  the cell, so it is written there as Pandoc reads a bar in a
 *                  cell: with a backslash, or as it is in code and in a formula.
 *                  The editor of the cell shows the bar alone.
 *
 * END HEADER
 */

import { invertedEffects } from "@codemirror/commands";
import {
  type ChangeDesc,
  ChangeSet,
  type ChangeSpec,
  type EditorState,
  type Extension,
  MapMode,
  StateEffect,
  StateField,
} from "@codemirror/state";
import { pipeChunkEnd } from "@lezer/markdown";

/** The range of a cell with its padding. */
type CellRange = readonly [number, number];

/** Says which backslashes of the tables the author typed. */
export const setTypedEscapes = StateEffect.define<readonly number[]>({ map: mapEscapes });

function mapEscapes(escapes: readonly number[], changes: ChangeDesc): number[] {
  return escapes
    .map((pos) => changes.mapPos(pos, 1, MapMode.TrackAfter))
    .filter((pos) => pos !== null);
}

/**
 * The backslashes that the author typed before a bar, such as those of a norm
 * whose formula has no end yet. All others before a bar are there for the cell.
 */
export const typedEscapes = StateField.define<readonly number[]>({
  create: () => [],
  update(escapes, tr) {
    const given = tr.effects.findLast((effect) => effect.is(setTypedEscapes));
    if (given !== undefined) {
      return given.value as readonly number[];
    }
    return tr.docChanged && escapes.length > 0 ? mapEscapes(escapes, tr.changes) : escapes;
  },
});

/** The same field for a document, where an undone change takes it along. */
export const typedEscapesInHistory: Extension = [
  typedEscapes,
  invertedEffects.of((tr) => {
    if (!tr.docChanged) {
      return []; // An effect alone would be an undo step that changes nothing
    }
    const before = tr.startState.field(typedEscapes);
    const changes = before.length > 0 || tr.effects.some((effect) => effect.is(setTypedEscapes));
    return changes ? [setTypedEscapes.of(before)] : [];
  }),
];

/** The bars of a row that divide its cells. */
function dividersOf(row: string): number[] {
  const dividers: number[] = [];
  for (let at = 0; at < row.length; at = pipeChunkEnd(row, at)) {
    if (row[at] === "|") {
      dividers.push(at);
    }
  }
  return dividers;
}

/**
 * The first character of a row that divides it elsewhere than at its dividers: a
 * bar, or the start of code, a formula or HTML that would reach over a divider.
 */
function strayCharacter(row: string, dividers: ReadonlySet<number>): number | undefined {
  for (let at = 0; at < row.length; ) {
    const end = pipeChunkEnd(row, at);
    if (!dividers.has(at)) {
      const reachesOver = [...dividers].some((divider) => at < divider && divider < end);
      if (row[at] === "|" || reachesOver) {
        return at;
      }
    }
    at = end;
  }
  return undefined;
}

/**
 * The backslashes in a cell without which the row would have other cells. The
 * author sees the character alone that such a backslash stands before.
 */
function escapesForCells(row: string, [from, to]: CellRange): number[] {
  const dividers = dividersOf(row);
  const escapes: number[] = [];
  for (let at = 0; at < to; at = pipeChunkEnd(row, at)) {
    if (at >= from && row[at] === "\\" && at + 1 < row.length) {
      const without = row.slice(0, at) + row.slice(at + 1);
      const moved = new Set(dividers.map((divider) => (divider > at ? divider - 1 : divider)));
      if (strayCharacter(without, moved) !== undefined) {
        escapes.push(at);
      }
    }
  }
  return escapes;
}

/** The backslashes in a cell that are no letters of its text. */
export function silentEscapes(state: EditorState, [from, to]: CellRange): number[] {
  const row = state.doc.lineAt(from);
  const typed = state.field(typedEscapes);
  return escapesForCells(row.text, [from - row.from, to - row.from])
    .map((at) => row.from + at)
    .filter((pos) => !typed.includes(pos));
}

/**
 * The row of a table after the author wrote in one of its cells, with the same
 * cells as before: each character that would divide it elsewhere gets a
 * backslash, and a backslash that the row does not need any more goes.
 *
 * @param   {EditorState}  state    The state before the changes
 * @param   {ChangeSet}    changes  What the author writes in the cell
 * @param   {CellRange}    cell     The range of the cell before the changes
 *
 * @return  {object}                The changes of the row that follow, and the
 *                                  backslashes after them that the author typed
 */
export function keepCells(
  state: EditorState,
  changes: ChangeSet,
  cell: CellRange,
): { changes: ChangeSet; typed: readonly number[] } {
  const before = state.doc.lineAt(cell[0]);
  const written = changes.apply(state.doc);
  const row = written.lineAt(changes.mapPos(cell[0], -1));
  const isDivider = new Set(
    dividersOf(before.text).map((at) => changes.mapPos(before.from + at, 1) - row.from),
  );

  // The letters of the row, by their places in the written row.
  const silent = new Set(
    mapEscapes(silentEscapes(state, cell), changes).map((pos) => pos - row.from),
  );
  const letters = Array.from({ length: row.text.length }, (_, at) => at).filter(
    (at) => !silent.has(at),
  );

  const necessary = new Set<number>();
  for (;;) {
    let text = "";
    const origin: number[] = [];
    const dividesAt = new Set<number>();
    for (const at of letters) {
      if (necessary.has(at)) {
        origin.push(at);
        text += "\\";
      }
      if (isDivider.has(at)) {
        dividesAt.add(text.length);
      }
      origin.push(at);
      text += row.text[at];
    }
    const stray = strayCharacter(text, dividesAt);
    if (stray !== undefined) {
      necessary.add(origin[stray]);
      continue;
    }

    const specs: ChangeSpec[] = [
      ...[...silent]
        .filter((at) => !necessary.has(at + 1))
        .map((at) => ({ from: row.from + at, to: row.from + at + 1 })),
      ...[...necessary]
        .filter((at) => !silent.has(at - 1))
        .map((at) => ({ from: row.from + at, insert: "\\" })),
    ];
    const after = ChangeSet.of(specs, written.length);
    const ends: CellRange = [
      after.mapPos(changes.mapPos(cell[0], -1), -1) - row.from,
      after.mapPos(changes.mapPos(cell[1], 1), 1) - row.from,
    ];
    const made = new Set([...necessary].map((at) => origin.indexOf(at)));
    const typed = escapesForCells(text, ends)
      .filter((at) => !made.has(at))
      .map((at) => row.from + at);
    const known = mapEscapes(state.field(typedEscapes), changes.compose(after));
    return { changes: after, typed: [...new Set([...known, ...typed])] };
  }
}
