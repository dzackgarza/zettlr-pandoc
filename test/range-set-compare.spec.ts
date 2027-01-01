/**
 * The editor compares the decorations of two states at each key. The cost of
 * that comparison must not depend on the length of the document.
 */

import { ChangeSet, RangeSet, RangeValue } from "@codemirror/state";
import { strict as assert } from "assert";

describe("The comparison of the decorations of two states", function () {
  let reads = 0;

  class Widget extends RangeValue {
    override point = true;
    constructor() {
      super();
      Object.defineProperty(this, "startSide", {
        get: () => {
          reads++;
          return 0;
        },
      });
    }
  }

  /** `count` widgets in place of ten characters each, and how many are read. */
  function compared(count: number): { reads: number; ranges: number[][] } {
    const length = count * 20;
    const widgets = RangeSet.of(
      Array.from({ length: count }, (_, index) => new Widget().range(index * 20, index * 20 + 10)),
    );
    const at = Math.floor(count / 2) * 20;
    const changes = ChangeSet.of({ from: at + 15, insert: "x" }, length);
    const after = widgets
      .map(changes)
      .update({ filterFrom: at, filterTo: at + 5, filter: () => false });
    const ranges: number[][] = [];
    const range = (from: number, to: number): void => {
      ranges.push([from - at, to - at]);
    };
    reads = 0;
    RangeSet.compare([widgets], [after], changes.desc, {
      compareRange: range,
      comparePoint: range,
    });
    return { reads, ranges };
  }

  it("reads the decorations near the edit only", function () {
    const short = compared(2000);
    const long = compared(40000);
    assert.deepEqual(short.ranges, [[0, 10]]);
    assert.deepEqual(long.ranges, short.ranges);
    assert.equal(long.reads, short.reads);
  });
});
