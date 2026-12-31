/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor-local reference numbering tests
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Proves the numbering presented inside Zettlr is stable,
 *                  Project-order aware, family-local, and explicitly
 *                  independent of any export numbering engine.
 *
 * END HEADER
 */

import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { strict as assert } from "assert";
import { ReferenceTable } from "source/workspace-service/references/reference-table";

const DIVS: Record<string, string> = { thm: "theorem", lem: "lemma" };

/** The numbers of all labels of the documents, which define them in this order. */
function numbersIn(
  documents: Record<string, string[]>,
  projects: Record<string, string[]> = {},
): ReadonlyMap<string, string> {
  const table = new ReferenceTable();
  for (const [documentPath, labels] of Object.entries(documents)) {
    const blocks = labels.map((label) => {
      const div = DIVS[label.split(":")[0]];
      return div === undefined
        ? `![A caption](picture.png){#${label}}\n`
        : `::: {.${div} #${label}}\nIt holds.\n:::\n`;
    });
    table.setDocument(documentPath, extractReferences(documentPath, blocks.join("\n")));
  }
  for (const [rootPath, files] of Object.entries(projects)) {
    table.setProject(rootPath, files);
  }
  return table.numbersOf(Object.values(documents).flat());
}

describe("editor-local reference numbering", function () {
  it("uses Project file order, source order, and a separate counter per family", function () {
    const numbers = numbersIn(
      {
        "/work/book/chapter-2.md": ["lem:first", "fig:third"],
        "/work/book/chapter-1.md": ["fig:first", "thm:first", "fig:second"],
      },
      { "/work/book": ["chapter-1.md", "chapter-2.md"] },
    );

    assert.equal(numbers.get("fig:first"), "1.1.1");
    assert.equal(numbers.get("thm:first"), "1.1.1");
    assert.equal(numbers.get("fig:second"), "1.1.2");
    assert.equal(numbers.get("lem:first"), "1.2.1");
    assert.equal(numbers.get("fig:third"), "1.2.1");
  });

  it("numbers omitted and standalone documents deterministically without inventing export membership", function () {
    const numbers = numbersIn(
      {
        "/notes/z.md": ["fig:standalone-b"],
        "/notes/a.md": ["fig:standalone-a"],
        "/work/book/z-omitted.md": ["fig:omitted-b"],
        "/work/book/a-omitted.md": ["fig:omitted-a"],
        "/work/book/listed.md": ["fig:listed"],
      },
      { "/work/book": ["listed.md"] },
    );

    assert.equal(numbers.get("fig:listed"), "1.1.1");
    assert.equal(numbers.get("fig:omitted-a"), "1.2.1");
    assert.equal(numbers.get("fig:omitted-b"), "1.3.1");
    assert.equal(numbers.get("fig:standalone-a"), "2.1.1");
    assert.equal(numbers.get("fig:standalone-b"), "2.2.1");
  });

  it("numbers a document of a Project inside another Project in the inner Project", function () {
    const numbers = numbersIn(
      { "/work/book/chapter-1.md": ["fig:outer"], "/work/book/part2/ch.md": ["fig:inner"] },
      { "/work/book": ["chapter-1.md"], "/work/book/part2": ["ch.md"] },
    );

    assert.equal(numbers.get("fig:outer"), "1.1.1");
    assert.equal(numbers.get("fig:inner"), "2.1.1");
  });

  it("does not assign a display number to ambiguous duplicate keys", function () {
    const numbers = numbersIn({
      "/work/a.md": ["thm:duplicate", "thm:next"],
      "/work/b.md": ["thm:duplicate"],
    });
    assert.deepEqual([...numbers], [["thm:next", "1.1.1"]]);
  });
});
