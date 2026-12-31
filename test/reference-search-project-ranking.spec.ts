/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Mod-P current-Project ranking specs (issue #1, review A3 red)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Locks the US-16 ranking contract onto the Mod-P search
 *                  core: given the active document and the visible Project
 *                  roots, current-Project definitions (same file or listed
 *                  in the active Project root) rank before every other
 *                  workspace definition, while fzf score order is preserved
 *                  WITHIN each group. The no-context call keeps the Phase 3
 *                  contract locked by test/reference-fzf-search.spec.ts
 *                  byte-identically.
 *
 * END HEADER
 */

import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import type { ProjectRootSpec } from "@dzack/pandoc-editor/references/types";
import { strict as assert } from "assert";
import { readFileSync } from "fs";
import path from "path";
import {
  isCurrentProjectDefinition as isCurrent,
  type ListedDefinition,
} from "source/common/language-server/document-references";
import { ReferenceTable } from "source/workspace-service/references/reference-table";

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");
// DELIBERATELY fed with the non-current documents FIRST: a broken
// implementation that ignores the context and returns the feed (or plain
// fzf tie) order must fail the grouping assertions below.
const WORKSPACE_FILES = [
  "Standalone_Notes.md",
  path.join("ProjectB", "Other_Paper.md"),
  path.join("ProjectA", "Theorems.md"),
  path.join("ProjectA", "Coble_Lattice_Table.md"),
  path.join("ProjectA", "Halphen_Surfaces.md"),
];

const PROJECT_ROOTS: ProjectRootSpec[] = [
  {
    rootPath: path.join(FIXTURE_ROOT, "ProjectA"),
    files: ["Theorems.md", "Coble_Lattice_Table.md", "Halphen_Surfaces.md"],
  },
  {
    rootPath: path.join(FIXTURE_ROOT, "ProjectB"),
    files: ["Other_Paper.md"],
  },
];

const ACTIVE_DOCUMENT = path.join(FIXTURE_ROOT, "ProjectA", "Halphen_Surfaces.md");

/** The references of the fixture workspace, whose documents come in this order. */
function tableOf(files: string[]): ReferenceTable {
  const table = new ReferenceTable();
  for (const { rootPath, ...project } of PROJECT_ROOTS) {
    table.setProject(rootPath, project);
  }
  for (const relativePath of files) {
    const documentPath = path.join(FIXTURE_ROOT, relativePath);
    table.setDocument(
      documentPath,
      extractReferences(documentPath, readFileSync(documentPath, "utf-8")),
    );
  }
  return table;
}

/** What the search for references offers in a document, if there is one, for a typed text. */
function search(table: ReferenceTable, text: string, citingPath?: string): ListedDefinition[] {
  return table.searchDefinitions({ text, matches: "label", limit: 1000 }, citingPath).definitions;
}

/** A stable identity for one definition (duplicates keep both documents). */
function identities(definitions: ListedDefinition[]): string[] {
  return definitions.map(({ definition }) => `${definition.documentPath}::${definition.key}`);
}

describe("Mod-P current-Project-first ranking (review A3)", function () {
  const table = tableOf(WORKSPACE_FILES);
  const workspace = search(table, "");

  it("ranks the current-Project duplicate before the other-Project duplicate", function () {
    // thm:torelli is defined in ProjectA/Theorems.md AND ProjectB/
    // Other_Paper.md with identical fzf scores: only the Project grouping
    // can order them deterministically.
    const results = search(table, "torelli", ACTIVE_DOCUMENT);

    assert.deepStrictEqual(
      identities(results),
      [
        `${path.join(FIXTURE_ROOT, "ProjectA", "Theorems.md")}::thm:torelli`,
        `${path.join(FIXTURE_ROOT, "ProjectB", "Other_Paper.md")}::thm:torelli`,
      ],
      "the active-Project definition must rank first, the other-Project duplicate after it",
    );
  });

  it("lists every current-Project definition before every other definition on the empty query", function () {
    const results = search(table, "", ACTIVE_DOCUMENT);

    // The grouping must never gate: the empty query still reaches EVERY
    // workspace definition.
    assert.deepStrictEqual(identities(results).sort(), identities(workspace).sort());

    const currentCount = results.filter(isCurrent).length;
    assert.ok(
      currentCount >= 5,
      `the fixture must stay representative (got ${currentCount} current-Project definitions)`,
    );
    assert.ok(
      workspace.length - currentCount >= 3,
      "the fixture must keep other-Project and standalone definitions to rank after the current Project",
    );

    assert.deepStrictEqual(
      results.map(isCurrent),
      [
        ...Array.from({ length: currentCount }, () => true),
        ...Array.from({ length: workspace.length - currentCount }, () => false),
      ],
      "every current-Project definition must precede every non-current definition",
    );
  });

  it("preserves the fzf order within each group", function () {
    const ungrouped = search(table, "cob");
    const grouped = search(table, "cob", ACTIVE_DOCUMENT);

    const scoreOrder = identities(ungrouped);
    const byScore = (a: string, b: string): number => scoreOrder.indexOf(a) - scoreOrder.indexOf(b);
    assert.deepStrictEqual(
      identities(grouped).sort(),
      identities(ungrouped).sort(),
      "grouping must never add or drop matches",
    );
    assert.deepStrictEqual(
      identities(grouped.filter(isCurrent)),
      identities(grouped.filter(isCurrent)).toSorted(byScore),
      "the current group must keep the fzf score order",
    );
    assert.deepStrictEqual(
      identities(grouped.filter((definition) => !isCurrent(definition))),
      identities(grouped.filter((definition) => !isCurrent(definition))).toSorted(byScore),
      "the marked rest must keep the fzf score order",
    );
  });

  it("same-file definitions count as current for a standalone active document", function () {
    const standalonePath = path.join(FIXTURE_ROOT, "Standalone_Notes.md");
    // Feed the standalone document LAST so feed order cannot satisfy the
    // same-file-first claim by accident.
    const [own, ...others] = WORKSPACE_FILES;
    const standalone = tableOf([...others, own]);
    const fed = identities(search(standalone, ""));
    const ownDefinitions = fed.filter((identity) => identity.startsWith(standalonePath));
    assert.ok(
      ownDefinitions.length > 0,
      "the fixture standalone document must define at least one target",
    );

    const results = search(standalone, "", standalonePath);

    assert.deepStrictEqual(
      identities(results),
      [...ownDefinitions, ...fed.filter((identity) => !ownDefinitions.includes(identity))],
      "a standalone active document ranks its own definitions first",
    );
  });
});
