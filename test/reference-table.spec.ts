import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import assert from "assert";
import { readFileSync } from "fs";
import path from "path";
import { ReferenceTable } from "source/workspace-service/references/reference-table";

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");
const COBLE = path.join("ProjectA", "Coble_Lattice_Table.md");
const THEOREMS = path.join("ProjectA", "Theorems.md");
const OTHER_PAPER = path.join("ProjectB", "Other_Paper.md");
const NOTES = "Standalone_Notes.md";

describe("The table of the references", function () {
  const table = new ReferenceTable();

  before(function () {
    for (const file of [
      path.join("ProjectA", "Halphen_Surfaces.md"),
      COBLE,
      THEOREMS,
      OTHER_PAPER,
      NOTES,
    ]) {
      const documentPath = path.join(FIXTURE_ROOT, file);
      table.setDocument(
        documentPath,
        extractReferences(documentPath, readFileSync(documentPath, "utf-8")),
      );
    }
  });

  it("gives each label with one definition that definition", function () {
    const definedIn = {
      "sec:moduli": COBLE,
      "tbl:coble-lattices": COBLE,
      "eq:intersection-form": COBLE,
      "fig:root-diagram": COBLE,
      "lst:sage-run": COBLE,
      "lem:kodaira:embedding": THEOREMS,
      "prop:fibration-count": THEOREMS,
      "exr:compute-discriminant": THEOREMS,
      "def:lattice": OTHER_PAPER,
      "rmk:standalone-note": NOTES,
    };
    for (const [label, file] of Object.entries(definedIn)) {
      const definition = table.definitionOf(label);
      assert.deepStrictEqual(
        [definition?.key, definition?.documentPath],
        [label, path.join(FIXTURE_ROOT, file)],
      );
    }
  });

  it("gives no definition to a label that is cited and defined nowhere", function () {
    for (const label of ["fig:nonexistent-diagram", "lem:embedding"]) {
      assert.ok(table.citationCount(label) > 0, label);
      assert.strictEqual(table.definitionOf(label), undefined);
    }
  });

  it("chooses none of two definitions of a label, and lists both", function () {
    assert.strictEqual(table.definitionOf("thm:torelli"), undefined);
    assert.deepStrictEqual(table.sites.get("thm:torelli"), [
      path.join(FIXTURE_ROOT, THEOREMS),
      path.join(FIXTURE_ROOT, OTHER_PAPER),
    ]);
  });

  it("tells who refers to a block whose label has an unknown prefix, and defines no such label", function () {
    const own = new ReferenceTable();
    const defining =
      "::: {.question #q:main}\nWhy?\n:::\n\n::: {.theorem #main-result}\nIt is.\n:::\n";
    own.setDocument("/a.md", extractReferences("/a.md", defining));
    own.setDocument("/b.md", extractReferences("/b.md", "By @q:main and @Huy16.\n"));
    assert.strictEqual(own.definitionOf("q:main"), undefined);
    assert.deepStrictEqual(own.misnamed.get("q:main"), ["/a.md"]);
    assert.deepStrictEqual(own.documentsNaming(["q:main", "Huy16"]), ["/b.md"]);
    assert.deepStrictEqual(own.misnamed.get("main-result"), undefined);
  });
});
