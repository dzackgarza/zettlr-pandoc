/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Parses that stop before their end
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A key gives the parser a slice of time. What the parser did
 *                  in one slice, it does not do again in the next one, also
 *                  while a key is held in a document full of formulas.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { type PartialParse, type Tree, TreeFragment } from "@lezer/common";

const SECTION = [
  "## A lattice of rank $n$\n",
  "Let $L$ be an even lattice, and let $q_L$ be its discriminant form.\n",
  "$$\n\\operatorname{sign}(L) \\equiv 0 \\pmod 8\n$$\n",
  "::: {.theorem}\nTwo <b>forms</b> in one genus are locally isometric.\n:::\n",
  "```python\nprint(8)\n```\n",
  "\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n",
].join("\n");
const TEXT = Array.from({ length: 40 }, () => SECTION).join("\n");
const parser = markdownParser().language.parser;

/** One line for each node of the tree that ends at `to` or before. */
function nodes(tree: Tree, to = tree.length): string {
  const lines: string[] = [];
  tree.iterate({
    enter: (node) => {
      if (node.to <= to) lines.push(`${node.name} ${node.from} ${node.to}`);
    },
  });
  return lines.join("\n");
}

/** Ends the parse where it is, as `ParseContext` of CodeMirror does it after a slice. */
function stop(parse: PartialParse): { tree: Tree; parsed: number } {
  const parsed = parse.parsedPos;
  parse.stopAt(parsed);
  for (;;) {
    const tree = parse.advance();
    if (tree !== null) return { tree, parsed };
  }
}

describe("A parse that is stopped", function () {
  it("keeps the languages nested in the text before the change", function () {
    // The key takes out the closing fence of a div: all that follows is in it.
    const from = TEXT.indexOf(":::\n\n```", TEXT.length / 2);
    const text = TEXT.slice(0, from) + TEXT.slice(from + 3);
    const fragments = TreeFragment.applyChanges(TreeFragment.addTree(parser.parse(TEXT)), [
      { fromA: from, toA: from + 3, fromB: from, toB: from },
    ]);
    const parse = parser.startParse(text, fragments);
    // The blocks before the change come from the tree before. The parser is
    // stopped among the blocks after it.
    for (let step = 0; step < 20; step += 1) assert.equal(parse.advance(), null);
    const { tree, parsed } = stop(parse);
    assert.ok(parsed > from - SECTION.length, `parsed to ${parsed}, the change is at ${from}`);
    assert.equal(nodes(tree, parsed), nodes(parser.parse(text), parsed));
  });

  it("is gone on with where it was stopped", function () {
    const whole = parser.startParse(TEXT);
    let steps = 0;
    while (whole.advance() === null) steps += 1;
    // Slices of a tenth of the work each. Each slice begins a new parse, with
    // the tree of the slice before it.
    const slice = Math.ceil(steps / 10);
    let fragments: readonly TreeFragment[] = [];
    let done: Tree | null = null;
    let slices = 0;
    for (; done === null && slices < 100; slices += 1) {
      const parse = parser.startParse(TEXT, fragments);
      for (let step = 0; step < slice && done === null; step += 1) done = parse.advance();
      if (done === null) fragments = TreeFragment.addTree(stop(parse).tree, fragments, true);
    }
    assert.ok(done !== null, `no end after ${slices} slices of ${slice} steps, of ${steps} steps`);
    assert.equal(nodes(done), nodes(parser.parse(TEXT)));
  });
});
