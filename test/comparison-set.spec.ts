import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import cases from "../packages/pandoc-editor/comparison/cases.json";
import { type ComparisonCase, comparisonSet } from "../packages/pandoc-editor/comparison/schema";

const ROOT = path.join(import.meta.dirname, "..");
const TEXTS = path.join(ROOT, "packages/pandoc-editor/comparison/texts");
const CONTRACTS = path.join(ROOT, "specs/002-shared-rendering/contracts");
const SECTIONS_WITHOUT_CASE = {
  "text-and-tables": ["1", "17", "18", "19", "25"],
  blocks: ["9"],
  links: ["12", "14"],
} as const;

function contractSections(file: ComparisonCase["contract"]["file"]): string[] {
  const contract = readFileSync(path.join(CONTRACTS, `${file}.md`), "utf8");
  return [...contract.matchAll(/^#{2,3} (\d+(?:\.\d+)?)\.? /gm)].map((heading) => heading[1]);
}

describe("comparison set", function () {
  const set = comparisonSet.parse(cases);

  it("gives each case its own id", function () {
    const ids = set.map((entry) => entry.id);
    assert.deepEqual(
      ids.filter((id, index) => ids.indexOf(id) !== index),
      [],
    );
  });

  it("names a text that exists", function () {
    const texts = readdirSync(TEXTS);
    assert.deepEqual(
      set.filter((entry) => !texts.includes(entry.text)).map((entry) => entry.id),
      [],
    );
  });

  it("places each caret in its text", function () {
    const outside = set.filter((entry) => {
      const lines = readFileSync(path.join(TEXTS, entry.text), "utf8").split("\n");
      return entry.steps.some(
        (step) => step.do === "caret" && step.column > (lines[step.line - 1] ?? "").length + 1,
      );
    });
    assert.deepEqual(
      outside.map((entry) => entry.id),
      [],
    );
  });

  it("names a section that its contract has", function () {
    assert.deepEqual(
      set
        .filter((entry) => !contractSections(entry.contract.file).includes(entry.contract.section))
        .map((entry) => entry.id),
      [],
    );
  });

  for (const file of ["text-and-tables", "blocks", "links"] as const) {
    it(`has a case for each construct of the ${file} contract`, function () {
      const covered = set
        .filter((entry) => entry.contract.file === file)
        .map((entry) => entry.contract.section.split(".")[0]);
      const uncovered = contractSections(file).filter(
        (section) => !section.includes(".") && !covered.includes(section),
      );
      assert.deepEqual(uncovered, SECTIONS_WITHOUT_CASE[file]);
    });
  }

  it("takes a difference of the cards only from a requirement that permits one", function () {
    const withDifference = (requirement: string) =>
      comparisonSet.safeParse([{ ...set[0], cards: { requirement, expect: set[0].expect } }])
        .success;
    assert.deepEqual(["FR-020", "FR-064", "FR-080", "FR-087"].map(withDifference), [
      true,
      true,
      true,
      true,
    ]);
    assert.deepEqual(["FR-010", "FR-019", "FR-065", "FR-079", "FR-088", ""].map(withDifference), [
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("refuses a field that the form does not have", function () {
    const result = comparisonSet.safeParse([{ ...set[0], selection: "x" }]);
    assert.equal(result.success, false);
  });
});
