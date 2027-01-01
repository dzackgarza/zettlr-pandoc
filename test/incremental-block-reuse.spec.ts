/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Reuse of the blocks of a long document
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     While the author writes in a long document, the syntax tree
 *                  after each edit is that of the whole text, and the groups
 *                  of blocks away from the edit are those of the tree before.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { changedBlockRanges } from "@dzack/pandoc-editor/util/syntax-tree-reuse";
import { Tree, TreeFragment } from "@lezer/common";
import { createPandocParser } from "@lezer/markdown";

const SECTION = [
  "## A lattice of rank $n$\n",
  "Let $L$ be an even lattice, and let $q_L$ be its discriminant form.\n",
  "$$\n\\operatorname{sign}(L) \\equiv 0 \\pmod 8\n$$\n",
  "- The genus of $L$.\n- The spinor genus of $L$.\n\n  It is a union of classes.\n",
  "::: {.theorem}\nTwo forms in one genus are locally isometric.\n:::\n",
  "> A quotation.\nIt goes on here.\n",
  "\\begin{align*}\na &= b\n\nc &= d\n\\end{align*}\n",
  "| a | b |\n|---|---|\n| 1 | 2 |\n",
  "a    b\n---- ----\n1    2\n",
  "---------\na    b\n---- ----\n1    2\n     more\n\n3    4\n---------\n",
];

/** One line for each node of the tree. */
function nodes(tree: Tree): string {
  const lines: string[] = [];
  tree.iterate({ enter: (node) => void lines.push(`${node.name} ${node.from} ${node.to}`) });
  return lines.join("\n");
}

class Writing {
  private readonly parser = createPandocParser();
  tree: Tree;

  constructor(private text: string) {
    this.tree = this.parser.parse(text);
  }

  /**
   * One edit of the author. The tree after it has to be that of the whole text.
   * Returns the texts of the blocks that are drawn again after the edit.
   */
  edit(from: number, remove: number, insert: string): string[] {
    const change = { fromA: from, toA: from + remove, fromB: from, toB: from + insert.length };
    const before = TreeFragment.addTree(this.tree);
    const fragments = TreeFragment.applyChanges(before, [change]);
    this.text = this.text.slice(0, from) + insert + this.text.slice(from + remove);
    this.tree = this.parser.parse(this.text, fragments);
    assert.equal(nodes(this.tree), nodes(this.parser.parse(this.text)), JSON.stringify(insert));
    return changedBlockRanges(this.tree, TreeFragment.applyChanges(before, [change], 1)).map(
      (range) => this.text.slice(range.from, range.to),
    );
  }

  /** The position of the text near the middle of the document. */
  middle(text: string): number {
    const position = this.text.indexOf(text, Math.floor(this.text.length / 2));
    assert.ok(position >= 0, text);
    return position;
  }
}

describe("The syntax tree of a long document", function () {
  const document = Array.from({ length: 60 }, () => SECTION.join("\n")).join("\n");

  it("is that of the whole text while a sentence with formulas is typed", function () {
    const writing = new Writing(document);
    let at = writing.middle("Let $L$");
    for (const letter of "Then $O(q_L)$ is finite.\n\n$$\nx\n$$\n\n") {
      writing.edit(at, 0, letter);
      at += 1;
    }
  });

  it("is that of the whole text after an edit that changes what the next blocks are", function () {
    const writing = new Writing(document);
    for (const [before, remove, insert] of [
      [":::\n\n> A", 4, ""], // The theorem has no end.
      ["\\end{align*}", 12, ""],
      ["Let $L$", 0, "```\n"],
      ["## A lattice", 0, "> "],
      ["- The spinor", 0, "\n"],
      ["$$\n\\operatorname", 2, ""],
      ["It goes on", 0, "\n\n"],
      ["---- ----\n1    2\n\n", 9, ""], // Lines of text again.
      ["---------\n\n", 9, ""], // The table goes on to the next dashes.
    ] as const) {
      writing.edit(writing.middle(before), remove, insert);
    }
    writing.edit(0, 0, "---\ntitle: Lattices\n---\n\n");
    writing.edit(0, 4, "");
  });

  it("keeps the groups of blocks before and after a typed letter", function () {
    const writing = new Writing(document);
    const before = writing.tree;
    assert.ok(before.children.length < 60 * SECTION.length, "the blocks are in groups");
    writing.edit(writing.middle("Let $L$"), 0, "x");
    assert.ok(writing.tree.children[0] === before.children[0], "the first group");
    assert.ok(writing.tree.children.at(-1) === before.children.at(-1), "the last group");
  });

  it("keeps the blocks that come into a div, and those that go out of it", function () {
    // The key takes out or puts back a line of a div, and all that follows is
    // then inside or outside. The document has other divs, also nested ones.
    const nested = ":::: {.remark}\n::: proof\nBy a theorem of Nikulin.\n:::\n\n[^n]\n::::\n\n";
    const writing = new Writing(document.replaceAll("| a | b |", `${nested}| a | b |`));
    const size = writing.tree.length;
    const closing = writing.middle(":::\n\n> A");
    const opening = writing.middle("::: {.theorem}");
    for (const [at, remove, insert] of [
      [closing, 3, ""],
      [closing, 0, ":::"],
      [opening, 1, ""],
      [opening, 0, ":"],
      [closing, 0, ":"], // ":::: " closes it too.
      [closing, 4, "::: proof"], // The theorem holds a proof with no end.
    ] as const) {
      const drawnAgain = writing.edit(at, remove, insert).join("").length;
      assert.ok(drawnAgain < size / 50, `${drawnAgain} of ${size} after ${JSON.stringify(insert)}`);
    }
  });

  it("reads a block again when a line that ends a div is in it or after it", function () {
    // Outside of a div, ":::" is text, and a paragraph, an item or a quotation
    // goes on with it. A footnote has its text only outside of a div.
    const blocks = [
      "Two forms\n:::\nin one genus.\n",
      "- The genus.\n:::\n",
      "> A quotation.\n:::\n",
      "```\n:::\n```\n",
      "| a |\n|---|\n| 1 |\n:::\n",
      "[^n]: A footnote.\n",
    ];
    for (const block of blocks) {
      const writing = new Writing(`A line.\n\n${block}\n${document}`);
      writing.edit(7, 0, "\n\n::: {.theorem}");
      writing.edit(7, 1, "");
      writing.edit(8, 15, "");
    }
  });

  it("draws again only the block with a typed letter in a div that has no end yet", function () {
    // Until its closing fence is there, a div holds all that follows.
    const writing = new Writing(`::: {.example}\n\n${document}`);
    writing.edit(writing.middle(":::\n\n> A"), 3, "");
    const drawnAgain = writing.edit(writing.middle("Let $L$"), 0, "x");
    assert.ok(drawnAgain.some((text) => text.includes("xLet $L$")));
    assert.ok(
      drawnAgain.join("").length < SECTION.join("\n").length,
      `drawn again: ${JSON.stringify(drawnAgain)}`,
    );
  });
});
