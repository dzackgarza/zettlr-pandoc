/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The parse of a key after an opener that nothing closes yet
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     While the author writes an environment, a macro or a YAML
 *                  block, its end is not there yet, and the parser looks for
 *                  the end in the rest of the document. A later key does not
 *                  read again the text that did not change.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, Text } from "@codemirror/state";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";

const PARAGRAPH = "Let $L$ be an even lattice with \\emph{discriminant form} $q_L$.\n\n";
const REST = PARAGRAPH.repeat(3000);
// The parser of a key reads the text of the window, and not much more.
const FAR = 20_000;

const OPENERS = {
  "an environment": "\\begin{proofsketch}\nWe have",
  "a macro": "\\newcommand{\\disc}{",
  "a YAML block": "---\ntitle: Lattices",
};
const CLOSERS = {
  "an environment": "\\end{proofsketch}",
  "a macro": "}",
  "a YAML block": "---",
};

/** The furthest position of the document that is read while `run` runs. */
function furthestRead(run: () => void): number {
  // The class of a document that is a tree of parts.
  const owner = Object.getPrototypeOf(Text.of(REST.split("\n"))) as Text;
  const { sliceString } = owner;
  let furthest = 0;
  owner.sliceString = function (this: Text, from, to = this.length, lineSeparator) {
    furthest = Math.max(furthest, to);
    return sliceString.call(this, from, to, lineSeparator);
  };
  try {
    run();
  } finally {
    owner.sliceString = sliceString;
  }
  return furthest;
}

describe("the parse of a key after an opener that nothing closes yet", () => {
  for (const [name, opener] of Object.entries(OPENERS)) {
    it(`reads ${name} no further than the window`, () => {
      const at = opener.length;
      let state = EditorState.create({
        doc: `${opener}\n\n${REST}`,
        extensions: markdownParser(),
      });
      ensureSyntaxTree(state, at + 1000, 60_000);
      const furthest = furthestRead(() => {
        state = state.update({ changes: { from: at, insert: "x" } }).state;
        ensureSyntaxTree(state, at + 1000, 60_000);
      });
      assert.ok(furthest < FAR, `it read up to ${furthest}`);
    });

    it(`finds the end of ${name} once it is there`, () => {
      const closer = CLOSERS[name as keyof typeof CLOSERS];
      let state = EditorState.create({
        doc: `${opener}\n\n${REST}`,
        extensions: markdownParser(),
      });
      ensureSyntaxTree(state, state.doc.length, 60_000);
      const end = state.doc.length;
      state = state.update({ changes: { from: end, insert: `\n${closer}\n` } }).state;
      assert.ok(ensureSyntaxTree(state, state.doc.length, 60_000) !== null);
      state = state.update({}).state;
      const first = syntaxTree(state).topNode.firstChild;
      assert.equal(first?.to, end + 1 + closer.length);
    });
  }
});
