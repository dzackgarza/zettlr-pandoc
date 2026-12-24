import { strict as assert } from "assert";
import { JSDOM } from "jsdom";
import { interceptAnchorClicks } from "source/common/modules/markdown-editor/table-editor/util/anchor-callbacks";

describe("A link in a table cell", function () {
  it("goes to the callback once, and the browser does not follow it", function () {
    const { window } = new JSDOM('<div><a href="linked.md">the lemma</a></div>');
    const cell = window.document.querySelector("div");
    const link = window.document.querySelector("a");
    assert.ok(cell !== null && link !== null);
    const opened: string[] = [];
    interceptAnchorClicks(cell, (href) => opened.push(href));

    const followed = ["mousedown", "mouseup", "click"].map((type) =>
      link.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true })),
    );

    assert.deepStrictEqual(opened, ["linked.md"]);
    assert.equal(followed[2], false, "the default action of the click must be cancelled");
  });
});
