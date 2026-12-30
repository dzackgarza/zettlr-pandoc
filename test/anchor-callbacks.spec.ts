import { strict as assert } from "assert";
import { interceptAnchorClicks } from "source/common/modules/markdown-editor/table-editor/util/anchor-callbacks";

describe("A link in a table cell", function () {
  it("goes to the callback once, and the browser does not follow it", function () {
    const cell = document.createElement("div");
    const link = document.createElement("a");
    link.setAttribute("href", "linked.md");
    cell.append(link);
    const opened: string[] = [];
    interceptAnchorClicks(cell, (href) => opened.push(href));

    const followed = ["mousedown", "mouseup", "click"].map((type) =>
      link.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })),
    );

    assert.deepStrictEqual(opened, ["linked.md"]);
    assert.equal(followed[2], false, "the default action of the click must be cancelled");
  });
});
