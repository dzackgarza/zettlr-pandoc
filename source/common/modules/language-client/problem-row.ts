/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        problemRow
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the Problems view shows of the report of the language
 *                  server about one document.
 *
 * END HEADER
 */

import type { LintProblemData, WorkspaceLintReport } from "@common/language-server/diagnostics";
import { pathOfFileUri } from "@common/language-server/file-uri";
import type { ProblemFinding, ProblemRow, ProblemSeverity } from "@dts/common/problems";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { type Diagnostic, DiagnosticSeverity } from "vscode-languageserver-protocol";

const SEVERITIES: Record<DiagnosticSeverity, ProblemSeverity> = {
  [DiagnosticSeverity.Error]: "error",
  [DiagnosticSeverity.Warning]: "warning",
  [DiagnosticSeverity.Information]: "info",
  [DiagnosticSeverity.Hint]: "hint",
};

function findingOf({ range, severity, code, source, message, data }: Diagnostic): ProblemFinding {
  const { from, to, fix } = data as LintProblemData;
  return {
    severity: SEVERITIES[severity ?? DiagnosticSeverity.Error],
    rule: String(code),
    source: source ?? "",
    message: typeof message === "string" ? message : message.value,
    line: range.start.line + 1,
    column: range.start.character + 1,
    from,
    to,
    fix,
  };
}

/** The row of a document; undefined for a document that left the workspace. */
export function problemRow({ uri, items, lint }: WorkspaceLintReport): ProblemRow | undefined {
  if (lint === undefined) {
    return undefined;
  }
  const path = pathOfFileUri(uri);
  const name = pathBasename(path);
  const { state, cause, sourceHash } = lint;
  if (state === "none" || sourceHash === null) {
    return { path, name, cause, document: null };
  }
  const diagnostics = items.map((item) => findingOf(item));
  const counts: Record<ProblemSeverity, number> = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const { severity } of diagnostics) {
    counts[severity] += 1;
  }
  return { path, name, cause, document: { path, name, state, sourceHash, diagnostics, counts } };
}
