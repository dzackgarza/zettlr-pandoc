/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        One transaction with many changes
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     "Replace all" is one transaction with a change at each
 *                  match. The patched `@codemirror/state` finds the changes at
 *                  a position, and filters a set of ranges at many places,
 *                  without a walk of all changes for each of them. The results
 *                  are those of the walk.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { ChangeSet, MapMode, RangeSet, RangeSetBuilder, RangeValue } from "@codemirror/state";

/** A replacement of two characters by `length` ones at each tenth position; and an insertion. */
const OLD_LENGTH = 3000;
const changes = ChangeSet.of(
  Array.from({ length: 290 }, (_, index) => {
    const from = index * 10 + 5;
    const insert = "x".repeat(index % 4);
    return index % 7 === 0 ? { from, insert: `${insert}y` } : { from, to: from + 2, insert };
  }),
  OLD_LENGTH,
);

/** The changes in order: the old and the new range of each. */
const walked: Array<{ fromA: number; toA: number; fromB: number; toB: number }> = [];
changes.iterChanges((fromA, toA, fromB, toB) => walked.push({ fromA, toA, fromB, toB }), true);

class Numbered extends RangeValue {
  constructor(readonly number: number) {
    super();
  }

  eq(other: Numbered): boolean {
    return other.number === this.number;
  }
}

/** Enough ranges for many chunks, at two layers. */
function numbered(): RangeSet<Numbered> {
  const builder = new RangeSetBuilder<Numbered>();
  for (let index = 0; index < 5000; index++) {
    builder.add(index * 3, index * 3 + (index % 100 === 0 ? 40 : 2), new Numbered(index));
  }
  return builder.finish();
}

const numbersIn = (set: RangeSet<Numbered>): string[] => {
  const found: string[] = [];
  set.between(0, 1e9, (from, to, { number }) => void found.push(`${from}-${to}:${number}`));
  return found;
};

describe("One transaction with many changes", function () {
  it("maps each position as a walk of the changes does", function () {
    for (let pos = 0; pos <= OLD_LENGTH; pos++) {
      for (const assoc of [-1, 1]) {
        let shift = 0;
        let expected: number | undefined;
        for (const { fromA, toA, fromB, toB } of walked) {
          if (fromA > pos || (fromA === pos && fromA < toA)) break;
          if (toA > pos || (toA === pos && fromA === toA)) {
            expected = assoc < 0 ? fromB : toB;
            break;
          }
          shift = toB - toA;
        }
        assert.equal(changes.mapPos(pos, assoc), expected ?? pos + shift, `${pos} ${assoc}`);
      }
      const inside = walked.some(({ fromA, toA }) => fromA < pos && toA > pos);
      assert.equal(changes.mapPos(pos, 1, MapMode.TrackDel) === null, inside, `${pos}`);
    }
    assert.throws(() => changes.mapPos(OLD_LENGTH + 1), RangeError);
  });

  it("finds the ranges that a change touches", function () {
    for (let from = 0; from <= OLD_LENGTH; from += 3) {
      for (const length of [0, 1, 4, 30]) {
        const to = Math.min(from + length, OLD_LENGTH);
        const first = walked.find(({ fromA, toA }) => fromA <= to && toA >= from);
        const expected =
          first === undefined ? false : first.fromA < from && first.toA > to ? "cover" : true;
        assert.equal(changes.touchesRange(from, to), expected, `${from} ${to}`);
      }
    }
  });

  it("filters a set at many places as one update for each place does", function () {
    const set = numbered();
    const ranges = [0, 700, 702, 9000, 14990].map((from) => ({ from, to: from + 1 }));
    const filter = (_from: number, _to: number, { number }: Numbered): boolean => number % 2 === 0;
    const one = set.update({ filter, filterRanges: ranges });
    const each = ranges.reduce(
      (last, { from, to }) => last.update({ filter, filterFrom: from, filterTo: to }),
      set,
    );
    assert.deepEqual(numbersIn(one), numbersIn(each));
    assert.notDeepEqual(numbersIn(one), numbersIn(set));
    assert.deepEqual(numbersIn(set.update({ filter, filterRanges: [] })), numbersIn(set));
  });

  it("keeps the parts of a set that no place touches", function () {
    const chunks = (set: RangeSet<Numbered>): unknown[] =>
      (set as unknown as { chunk: unknown[] }).chunk;
    const set = numbered();
    const kept = new Set(chunks(set));
    const changed = chunks(
      set.update({ filter: () => false, filterRanges: [{ from: 9000, to: 9001 }] }),
    ).filter((chunk) => !kept.has(chunk));
    assert.ok(kept.size > 10);
    assert.ok(changed.length <= 2, `${changed.length} parts are new`);
  });
});
