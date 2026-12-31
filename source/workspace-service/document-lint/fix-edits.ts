import type { FixAllEdit } from "@dts/common/fix-all";
import type { DocumentLintDiagnostic } from "source/app/util/document-lint";

/**
 * The fixes of one pass: every diagnostic's `fix` in source order, skipping
 * one that overlaps a fix already taken. A skipped fix remains a finding for
 * the next run, as in ESLint's SourceCodeFixer (eslint/lib/linter).
 */
export function fixEdits(diagnostics: readonly DocumentLintDiagnostic[]): FixAllEdit[] {
  const edits: FixAllEdit[] = [];
  let cursor = 0;
  const fixable = diagnostics
    .filter((diagnostic) => diagnostic.fix !== undefined)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  for (const diagnostic of fixable) {
    if (diagnostic.fix === undefined || diagnostic.from < cursor) {
      continue;
    }
    edits.push({
      from: diagnostic.from,
      to: diagnostic.to,
      insert: diagnostic.fix.replacement,
      rule: diagnostic.rule,
    });
    cursor = diagnostic.to;
  }
  return edits;
}
