/** Integration contract for the vendored @lezer/markdown Pandoc fork. */

import { strict as assert } from "node:assert";
import { commonmarkLanguage, markdownLanguage } from "@codemirror/lang-markdown";
import type { Tree } from "@lezer/common";
import { createPandocParser, MarkdownParser, Pandoc } from "@lezer/markdown";

/** The nodes inside the paragraphs of a document. */
function inlineNodes(tree: Tree): Array<{ name: string; from: number; to: number }> {
  const nodes: Array<{ name: string; from: number; to: number }> = [];
  tree.iterate({
    enter({ name, from, to }) {
      if (name !== "Document" && name !== "Paragraph") {
        nodes.push({ name, from, to });
      }
    },
  });
  return nodes;
}

/**
 * @codemirror/lang-markdown performs an `instanceof MarkdownParser` check on
 * its base parser. A nested second copy of @lezer/markdown therefore breaks the
 * fork even when both copies contain byte-identical code. The package-manager
 * resolution must keep CodeMirror and the application on one constructor.
 */
describe("vendored Pandoc Lezer fork integration", function () {
  it("shares the exact MarkdownParser class with @codemirror/lang-markdown", function () {
    assert.ok(commonmarkLanguage.parser instanceof MarkdownParser);
    assert.ok(markdownLanguage.parser instanceof MarkdownParser);
  });

  it("constructs the Pandoc parser from the same class identity", function () {
    const parser = createPandocParser({ wikilinks: "link|title" });
    assert.ok(parser instanceof MarkdownParser);
    assert.ok(commonmarkLanguage.parser instanceof MarkdownParser);
    assert.doesNotThrow(() => (commonmarkLanguage.parser as MarkdownParser).configure(Pandoc()));
  });

  // Each construct starts at a "[" that can belong to several rules, so a
  // reading of one must leave the next as it is alone.
  for (const construct of [
    "[name][label]",
    "[name][@key]",
    "[name][@key][reference]",
    "[name][@key](target)",
    "[name][@key]{.class}",
    "[@key]( ",
  ]) {
    it(`reads ${construct} in a long paragraph as it reads it alone`, function () {
      const parser = createPandocParser();
      const unit = `${construct} ${"text ".repeat(16)}`;
      const count = 15;
      const alone = inlineNodes(parser.parse(unit));

      assert.ok(alone.length > 0);
      assert.deepEqual(
        inlineNodes(parser.parse(unit.repeat(count))),
        Array.from({ length: count }, (_, i) =>
          alone.map(({ name, from, to }) => ({
            name,
            from: from + i * unit.length,
            to: to + i * unit.length,
          })),
        ).flat(),
      );
    });
  }
});
