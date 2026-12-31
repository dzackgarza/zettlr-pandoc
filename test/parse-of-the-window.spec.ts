/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The parse of a key that changes the text after it
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A key can give the text after it another meaning: when the
 *                  `\begin{tikzcd}` of a figure goes, what was source of the
 *                  figure is headings and formulas again. The key waits for the
 *                  text in the window, and the text after the window is parsed
 *                  later.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type ChangeSpec, EditorState } from "@codemirror/state";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import type { Tree } from "@lezer/common";

const SECTION = [
  "## A lattice of rank $n$\n",
  "Let $L$ be an even lattice, and let $q_L$ be its discriminant form.\n",
  "$$\n\\operatorname{sign}(L) \\equiv 0 \\pmod 8\n$$\n",
  "\\begin{tikzcd}\nA \\ar[r] & B\n\\end{tikzcd}\n",
].join("\n");
const BODY = Array.from({ length: 3000 }, () => SECTION).join("\n");
const BEGIN = "\\begin{tikzcd}\n";
// The first line belongs to the last one, so all of the text is one figure.
const TEXT = `${BEGIN}\n${BODY}\n\\end{tikzcd}\n`;
// The length of the text that CodeMirror takes for the window before a view
// has given one.
const WINDOW = 3000;

function nodes(tree: Tree): string {
  const lines: string[] = [];
  tree.iterate({ enter: (node) => void lines.push(`${node.name} ${node.from} ${node.to}`) });
  return lines.join("\n");
}

/** The state with the whole text parsed. */
function parsedState(): EditorState {
  let state = EditorState.create({ doc: TEXT, extensions: markdownParser() });
  assert.ok(ensureSyntaxTree(state, TEXT.length, 60_000) !== null);
  state = state.update({}).state;
  assert.equal(syntaxTree(state).length, TEXT.length);
  return state;
}

/** The state after a change, on a machine that parses in no time at all. */
function changed(state: EditorState, changes: ChangeSpec): EditorState {
  const { now } = Date;
  const start = now();
  Date.now = () => start;
  try {
    return state.update({ changes }).state;
  } finally {
    Date.now = now;
  }
}

describe("The parse of a key", function () {
  this.timeout(60_000);

  it("ends with the window when the text after it has another meaning", function () {
    const state = parsedState().update({ changes: { from: 0, to: BEGIN.length } }).state;
    const { length } = syntaxTree(state);
    assert.ok(length > 0 && length < WINDOW + 2 * SECTION.length, `parsed to ${length}`);

    // The rest follows, and the tree is that of a new parse.
    const whole = ensureSyntaxTree(state, state.doc.length, 60_000);
    assert.ok(whole !== null);
    assert.equal(nodes(whole), nodes(markdownParser().language.parser.parse(state.doc.toString())));
  });

  it("has all of the text when the text after it is what it was", function () {
    const from = TEXT.indexOf("even lattice");
    const state = changed(parsedState(), { from, insert: "x" });
    assert.equal(syntaxTree(state).length, state.doc.length);
  });

  it("keeps a block that lies across the end of the window as it is", function () {
    // The window ends in the second table, whose text no key changes.
    const table = `| a | b |\n|---|---|\n${"| c | d |\n".repeat(WINDOW / 10)}`;
    const text = `First.\n\n${table}\nBetween.\n\n${table}\nLast.\n`;
    let state = EditorState.create({ doc: text, extensions: markdownParser() });
    assert.ok(ensureSyntaxTree(state, text.length, 60_000) !== null);
    state = state.update({}).state;
    const tables = (): Array<Tree | null> =>
      syntaxTree(state)
        .topNode.getChildren("Table")
        .map((node) => node.toTree());
    const before = tables();
    assert.equal(before.length, 2);
    for (const from of [3, 4, text.length]) {
      state = changed(state, { from, insert: "x" });
      assert.deepEqual(
        tables().map((tree, index) => tree === before[index]),
        [true, true],
      );
    }
  });
});
