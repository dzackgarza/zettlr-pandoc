/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        problemList tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the Problems view lists: the groups of findings in
 *                  their order, the severity filter, a group that the author
 *                  closed, and the documents without a result.
 *
 * END HEADER
 */

import { deepEqual, equal } from "node:assert/strict";
import type {
  ProblemDocument,
  ProblemFinding,
  ProblemRow,
  ProblemSeverity,
} from "source/types/common/problems";
import {
  type ProblemListRow,
  type ProblemListSource,
  problemList,
} from "source/win-main/sidebar/problem-list";

function finding(severity: ProblemSeverity, rule: string, from: number): ProblemFinding {
  return {
    severity,
    rule,
    source: "flowmark",
    message: `${rule} at ${from}`,
    line: 1,
    column: from + 1,
    from,
    to: from + 1,
    fix: null,
  };
}

function lintedDocument(name: string, diagnostics: ProblemFinding[]): ProblemDocument {
  const counts = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const { severity } of diagnostics) {
    counts[severity]++;
  }
  return {
    path: `/notes/${name}`,
    name,
    state: "current",
    sourceHash: "sha256-0",
    diagnostics,
    counts,
  };
}

function unlinted(name: string, cause: string | null): ProblemRow {
  return { path: `/notes/${name}`, name, document: null, cause };
}

const LATTICE = lintedDocument("lattice.md", [
  finding("info", "document/authorial-residue", 4),
  finding("error", "math/bare-operator", 9),
]);
const SURFACE = lintedDocument("surface.md", [finding("error", "math/bare-operator", 2)]);

function listed(source: Partial<ProblemListSource>): string[] {
  const rows = problemList({
    documents: [LATTICE, SURFACE],
    failed: [],
    pending: [],
    grouping: "document",
    minimumSeverity: "info",
    toggled: new Set(),
    ...source,
  });
  equal(new Set(rows.map(({ key }) => key)).size, rows.length, "each row has a key of its own");
  return rows.map(shown);
}

function shown(row: ProblemListRow): string {
  switch (row.kind) {
    case "group":
      return `${row.open ? "v" : ">"} ${row.title}`;
    case "finding":
      return `${row.document.name}: ${row.finding.message}`;
    case "retry":
      return "Try again";
    case "failed":
      return `${row.document.name}: ${row.document.cause}`;
    case "pending":
      return row.document.name;
  }
}

describe("The list of the Problems view", () => {
  it("has the findings of each document after its name, the errors first", () => {
    deepEqual(listed({}), [
      "v lattice.md",
      "lattice.md: math/bare-operator at 9",
      "lattice.md: document/authorial-residue at 4",
      "v surface.md",
      "surface.md: math/bare-operator at 2",
    ]);
  });

  it("counts what a document has, without the severities that it does not have", () => {
    const [group] = problemList({
      documents: [LATTICE],
      failed: [],
      pending: [],
      grouping: "document",
      minimumSeverity: "info",
      toggled: new Set(),
    });
    equal(group.kind === "group" ? group.detail : undefined, "1 error · 1 info");
  });

  it("has the findings of each rule after its name, the rules with errors first", () => {
    deepEqual(listed({ grouping: "rule" }), [
      "v math/bare-operator",
      "lattice.md: math/bare-operator at 9",
      "surface.md: math/bare-operator at 2",
      "v document/authorial-residue",
      "lattice.md: document/authorial-residue at 4",
    ]);
  });

  it("starts with the documents that have an error, and shows suggestions on request", () => {
    const abelian = lintedDocument("abelian.md", [
      finding("hint", "math/environment", 3),
      finding("warning", "document/title", 7),
    ]);
    deepEqual(listed({ documents: [abelian, SURFACE] }), [
      "v surface.md",
      "surface.md: math/bare-operator at 2",
      "v abelian.md",
      "abelian.md: document/title at 7",
    ]);
    deepEqual(listed({ documents: [abelian], minimumSeverity: "hint" }), [
      "v abelian.md",
      "abelian.md: document/title at 7",
      "abelian.md: math/environment at 3",
    ]);
  });

  it("leaves out what is below the severity, and a group that has nothing else", () => {
    deepEqual(listed({ grouping: "rule", minimumSeverity: "error" }), [
      "v math/bare-operator",
      "lattice.md: math/bare-operator at 9",
      "surface.md: math/bare-operator at 2",
    ]);
  });

  it("keeps the name of a group that the author closed", () => {
    deepEqual(listed({ toggled: new Set(["document:/notes/lattice.md"]) }), [
      "> lattice.md",
      "v surface.md",
      "surface.md: math/bare-operator at 2",
    ]);
  });

  it("ends with the documents that have no result, and offers the lint again", () => {
    deepEqual(
      listed({
        documents: [SURFACE],
        failed: [unlinted("long.md", "flowmark-server did not answer within 1 ms")],
        pending: [unlinted("new.md", null)],
      }),
      [
        "v surface.md",
        "surface.md: math/bare-operator at 2",
        "v 1 not linted",
        "Try again",
        "long.md: flowmark-server did not answer within 1 ms",
        "v 1 pending",
        "new.md",
      ],
    );
  });

  it("starts with closed groups in a workspace of many documents", () => {
    const documents = Array.from({ length: 31 }, (_, index) =>
      lintedDocument(`note-${index}.md`, [finding("error", "math/bare-operator", 0)]),
    );
    const rows = listed({
      documents,
      toggled: new Set(["document:/notes/note-0.md"]),
    });
    deepEqual(rows.slice(0, 3), [
      "v note-0.md",
      "note-0.md: math/bare-operator at 0",
      "> note-1.md",
    ]);
    equal(rows.length, 32);
  });
});
