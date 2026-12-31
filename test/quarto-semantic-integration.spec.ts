import assert from "node:assert/strict";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { documentHeadings } from "@dzack/pandoc-editor/util/document-headings";
import { divModelFromNode } from "@dzack/pandoc-editor/util/pandoc-div-model";

describe("Quarto semantic authoring", function () {
  it("preserves Unicode identifiers and rejects invalid identifier tokens", function () {
    const source =
      "::: {#thm-étale}\nAn étale map is locally an isomorphism.\n:::\n\n::: {#thm-a/b}\nAn invalid identifier.\n:::";
    assert.deepEqual(
      extractReferences("/workspace/maps.qmd", source).definitions.map((d) => d.key),
      ["thm-étale"],
    );
  });
  it("preserves theorem aliases and complete identifiers in the editor and reference index", function () {
    const source =
      "::: {.prp #prp-linear.map:extension}\nA linear map extends to a basis.\n:::\n\nSee @prp-linear.map:extension.";
    const state = EditorState.create({ doc: source, extensions: [markdownParser()] });
    const tree = ensureSyntaxTree(state, source.length, 5000);
    assert.ok(tree);
    const node = tree.topNode.getChild("PandocDiv");
    assert.ok(node);
    const model = divModelFromNode(state.doc, node);
    assert.ok(model);
    assert.equal(model.family, "result");
    assert.equal(model.label, "Proposition");
    assert.equal(model.id, "prp-linear.map:extension");
    const snapshot = extractReferences("/workspace/linear.qmd", source);
    assert.deepEqual(
      snapshot.definitions.map((d) => [d.key, d.family]),
      [["prp-linear.map:extension", "prop"]],
    );
    assert.deepEqual(
      snapshot.occurrences.map((o) => [o.key, o.family]),
      [["prp-linear.map:extension", "prop"]],
    );
  });

  it("keeps proof aliases unnumbered while recognizing their semantic presentation", function () {
    for (const divClass of ["prf", "sol"]) {
      const source = `::: {.${divClass} #thm-proof}\nExtend a basis and apply linearity.\n:::`;
      const state = EditorState.create({ doc: source, extensions: [markdownParser()] });
      const tree = ensureSyntaxTree(state, source.length, 5000);
      assert.ok(tree);
      const node = tree.topNode.getChild("PandocDiv");
      assert.ok(node);
      assert.equal(divModelFromNode(state.doc, node)?.family, "proof");
      assert.deepEqual(extractReferences("/workspace/proof.qmd", source).definitions, []);
    }
  });

  it("uses the authored heading ID when attributes contain quoted hashes and whitespace", function () {
    const source = '## Linear maps {title="a #quoted value"\t#sec-linear.maps:extension}';
    const state = EditorState.create({ doc: source, extensions: [markdownParser()] });
    const tree = ensureSyntaxTree(state, source.length, 5000);
    assert(tree !== null);
    assert.equal(documentHeadings(state.doc, tree)[0].id, "sec-linear.maps:extension");
    assert.deepEqual(
      extractReferences("/workspace/linear.qmd", source).definitions.map((d) => d.key),
      ["sec-linear.maps:extension"],
    );
  });
});
