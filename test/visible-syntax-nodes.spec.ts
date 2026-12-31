import { visitSyntaxNodeGroups } from "@dzack/pandoc-editor/util/visible-syntax-nodes";
import { strict as assert } from "assert";

describe("shared visible syntax traversal", function () {
  it("preserves Tree.iterate enter=false descendant suppression", function () {
    const group = [
      { name: "Document", from: 0, to: 30 },
      { name: "FencedCode", from: 0, to: 28 },
      { name: "CodeMark", from: 0, to: 3 },
      { name: "CodeText", from: 6, to: 21 },
      { name: "Paragraph", from: 29, to: 30 },
    ];
    const visited: string[] = [];
    visitSyntaxNodeGroups([group], (node) => {
      visited.push(node.name);
      if (node.name === "FencedCode") {
        return false;
      }
    });
    assert.deepEqual(visited, ["Document", "FencedCode", "Paragraph"]);
  });
});
