import { strict as assert } from "node:assert";
import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import type { ASTNode } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { childNodes } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { tikzSourceBlocksInMarkdown } from "@dzack/pandoc-editor/tikz/tikz-source-blocks";

interface Code {
  source: string;
  lines: string[];
}

function codeIn(markdown: string): Code[] {
  const found: Code[] = [];
  const visit = (node: ASTNode): void => {
    if (node.type === "FencedCode") {
      found.push({
        source: node.source,
        lines: node.sourceLineRanges.map(({ from, to }) => markdown.slice(from, to)),
      });
    }
    childNodes(node).forEach(visit);
  };
  visit(markdownToAST(markdown));
  return found;
}

// Each source is the text of the `CodeBlock` that Pandoc reads.
describe("The code of a block in the document", function () {
  const forms: Array<[where: string, markdown: string, source: string]> = [
    ["outside of a list", "```tex\none\n\n  two\n```\n", "one\n\n  two"],
    ["in a list item", "- A\n\n  ```tex\n  one\n\n    two\n  ```\n", "one\n\n  two"],
    ["in a quote", "> ```tex\n> one\n>\n>   two\n> ```\n", "one\n\n  two"],
    ["with no fence", "    one\n\n      two\n", "one\n\n  two"],
  ];
  for (const [where, markdown, source] of forms) {
    it(`is whole ${where}`, function () {
      assert.deepEqual(codeIn(markdown), [{ source, lines: source.split("\n") }]);
    });
  }

  it("is the whole picture of a TikZ block in a list item", function () {
    const picture = ["\\begin{tikzpicture}", "\\draw (0,0) -- (1,1);", "\\end{tikzpicture}"];
    const markdown = `- A\n\n  \`\`\`tikz\n${picture.map((line) => `  ${line}\n`).join("")}  \`\`\`\n`;
    const [block] = tikzSourceBlocksInMarkdown(markdown);
    assert.equal(block.source, picture.join("\n"));
    assert.deepEqual(
      block.sourceLineRanges.map(({ from, to }) => markdown.slice(from, to)),
      picture,
    );
    assert.equal(markdown.slice(block.sourceFrom, block.sourceTo), picture.join("\n  "));
  });
});
