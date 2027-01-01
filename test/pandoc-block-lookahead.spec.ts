/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Lookahead of the Pandoc block rules
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A block rule of the vendored parser reads the document
 *                  only as far as it has to look, and an incremental parse
 *                  uses a node again only when the text that its rule looked
 *                  at did not change.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { type Input, type Tree, TreeFragment } from "@lezer/common";
import { createPandocParser } from "@lezer/markdown";

/** The document as an input that records the highest position it was asked for. */
class RecordingInput implements Input {
  highest = 0;
  readonly lineChunks = true;

  constructor(private readonly text: string) {}

  get length(): number {
    return this.text.length;
  }

  chunk(from: number): string {
    const newline = this.text.indexOf("\n", from);
    const lineEnd = newline < 0 ? this.text.length : newline;
    const to = lineEnd === from ? Math.min(this.text.length, from + 1) : lineEnd;
    this.highest = Math.max(this.highest, to);
    return this.text.slice(from, to);
  }

  read(from: number, to: number): string {
    this.highest = Math.max(this.highest, to);
    return this.text.slice(from, to);
  }
}

/** One line for each node of the tree. */
function nodes(tree: Tree): string {
  const lines: string[] = [];
  tree.iterate({ enter: (node) => void lines.push(`${node.name} ${node.from} ${node.to}`) });
  return lines.join("\n");
}

describe("Lookahead of the Pandoc block rules", function () {
  it("does not read the rest of the document for display math and a raw LaTeX block", function () {
    const blocks =
      "$$\nx^2\n$$\n\n\\begin{tikzpicture}\n\\draw (0,0);\n\n\\draw (1,1);\n\\end{tikzpicture}\n\n";
    const window = 2048;
    const input = new RecordingInput(blocks + "Another paragraph.\n\n".repeat(5000));

    const parse = createPandocParser().startParse(input);
    while (parse.parsedPos < blocks.length) {
      assert.equal(parse.advance(), null);
    }
    assert.ok(input.highest <= blocks.length + window, `read up to ${input.highest}`);
  });

  const closers: Array<{ block: string; before: string; closer: string; after: string }> = [
    {
      block: "LaTeX environment",
      before: "Text.\n\n\\begin{tikzpicture}\n\\draw (0,0);\n\n\\draw (1,1);\n\n",
      closer: "\\end{tikzpicture}\n",
      after: "\nText.\n",
    },
    {
      block: "metadata block",
      before: "Text.\n\n---\ntitle: a\n",
      closer: "---\n",
      after: "\nText.\n",
    },
    {
      block: "footnote",
      before: "[^1]: Note.\n\n",
      closer: "    ",
      after: "More of the note.\n\nText.\n",
    },
    {
      block: "table with rows of several lines",
      before: "Text.\n\n---------\na    b\n---- ----\n1    2\n     more\n\n3    4\n",
      closer: "---------\n",
      after: "\nText.\n",
    },
    {
      block: "table with the dashes under its first line",
      before: "Text.\n\na    b\n",
      closer: "---- ----\n",
      after: "1    2\n\nText.\n",
    },
  ];
  for (const { block, before, closer, after } of closers) {
    it(`parses a ${block} again when its end is typed or deleted`, function () {
      const parser = createPandocParser();
      const open = before + after;
      const closed = before + closer + after;
      const openTree = parser.parse(open);
      const closedTree = parser.parse(closed);
      assert.notEqual(nodes(openTree), nodes(closedTree));

      const at = before.length;
      // A minimal gap of 1: the fragments of a short document are used too.
      const typed = TreeFragment.applyChanges(
        TreeFragment.addTree(openTree),
        [{ fromA: at, toA: at, fromB: at, toB: at + closer.length }],
        1,
      );
      assert.equal(nodes(parser.parse(closed, typed)), nodes(closedTree));

      const deleted = TreeFragment.applyChanges(
        TreeFragment.addTree(closedTree),
        [{ fromA: at, toA: at + closer.length, fromB: at, toB: at }],
        1,
      );
      assert.equal(nodes(parser.parse(open, deleted)), nodes(openTree));
    });
  }
});
