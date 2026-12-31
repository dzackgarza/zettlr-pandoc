/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Pane layout specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The panes of a nested split fill their window without a gap
 *                  or an overlap, and a drag of a handle takes from one pane
 *                  what it gives to the other.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { BranchNodeJSON, LeafNodeJSON } from "@dts/common/documents";
import { layoutPanes, resizeAt } from "source/win-main/util/pane-layout";

const leaf = (id: string): LeafNodeJSON => ({
  type: "leaf",
  id,
  openFiles: [],
  activeFile: null,
});

const TREE: BranchNodeJSON = {
  type: "branch",
  id: "root",
  direction: "horizontal",
  sizes: [40, 60],
  nodes: [
    leaf("left"),
    {
      type: "branch",
      id: "right",
      direction: "vertical",
      sizes: [25, 75],
      nodes: [leaf("top"), leaf("bottom")],
    },
  ],
};

describe("The layout of the panes", function () {
  it("gives each pane its part of the window", function () {
    const { panes, handles } = layoutPanes(TREE);
    assert.deepEqual(panes, [
      { leafId: "left", rect: { left: 0, top: 0, width: 40, height: 100 } },
      { leafId: "top", rect: { left: 40, top: 0, width: 60, height: 25 } },
      { leafId: "bottom", rect: { left: 40, top: 25, width: 60, height: 75 } },
    ]);
    assert.deepEqual(
      handles.map(({ branchId, rect }) => [branchId, rect]),
      [
        ["root", { left: 40, top: 0, width: 0, height: 100 }],
        ["right", { left: 40, top: 25, width: 60, height: 0 }],
      ],
    );
  });

  it("follows the handle that the author drags, up to the smallest pane", function () {
    assert.deepEqual(resizeAt([40, 60], 0, 15, 10), [55, 45]);
    assert.deepEqual(resizeAt([40, 60], 0, 80, 10), [90, 10]);
    assert.deepEqual(resizeAt([40, 60], 0, -80, 10), [10, 90]);
  });
});
