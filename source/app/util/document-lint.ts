/** The context of a Flowmark lint of one document, and the lint itself. */

import path from "node:path";
import { Text } from "@codemirror/state";
import type { SourceLintDiagnostic } from "@common/util/source-lint-diagnostic";
import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
import { lintMarkdownText } from "./flowmark-lint";
import {
  buildFlowmarkLintContext,
  type FlowmarkLintContextSource,
  type FlowmarkLintDocumentOptions,
} from "./flowmark-lint-context";

export interface DocumentLintSharedContext extends FlowmarkLintContextSource {
  /** `editor.lint.flowmark.timeoutMs` from the app config. */
  flowmarkLintTimeoutMs: number;
}

/**
 * One diagnostic as every consumer reads it: the source range as offsets and
 * as 1-based line/column positions, and the Flowmark rule or failure kind
 * behind it.
 */
export type DocumentLintDiagnostic = SourceLintDiagnostic & {
  rule: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
};

export interface DocumentLintOutcome {
  diagnostics: DocumentLintDiagnostic[];
  /** False when Flowmark itself failed; the diagnostics then report that failure. */
  complete: boolean;
  /** How the Flowmark process failed; absent for a complete outcome. */
  failure?: { kind: FlowmarkLintFailureKind; message: string };
}

// The document as a CodeMirror `Text`: a line lookup by number or by offset is
// a tree walk, so the cost of positioning the diagnostics of a document does
// not grow with the length of the document times their count.
function offsetForLineColumn(doc: Text, line: number, column: number): number {
  const target = doc.line(Math.max(1, Math.min(doc.lines, Math.trunc(line))));
  return Math.min(target.to, target.from + Math.max(0, Math.trunc(column) - 1));
}

function positionForOffset(doc: Text, offset: number): { line: number; column: number } {
  const bounded = Math.max(0, Math.min(offset, doc.length));
  const line = doc.lineAt(bounded);
  return { line: line.number, column: bounded - line.from + 1 };
}

function positioned(
  doc: Text,
  diagnostic: SourceLintDiagnostic & { rule: string },
): DocumentLintDiagnostic {
  const start = positionForOffset(doc, diagnostic.from);
  const end = positionForOffset(doc, diagnostic.to);
  return {
    ...diagnostic,
    line: start.line,
    column: start.column,
    endLine: end.line,
    endColumn: end.column,
  };
}

/** The map from retired macro names to canonical macros, which pandoc-config owns. */
export function macroAliasPath(homeDirectory: string): string {
  return path.join(homeDirectory, ".pandoc", "styles", "shortcuts.json");
}

/** The directory of the central TeX macros. */
export function macroTreePath(homeDirectory: string): string {
  return path.join(homeDirectory, ".pandoc", "styles", "macros");
}

export function mathJaxMacrosPath(homeDirectory: string): string {
  return path.join(homeDirectory, ".pandoc", "templates", "css", "mathjax-macros.json");
}

export function createDocumentLintContext(options: {
  homeDirectory: string;
  env: NodeJS.ProcessEnv;
  flowmarkLintTimeoutMs: number;
}): DocumentLintSharedContext {
  return {
    ...options,
    macroAliases: [macroAliasPath(options.homeDirectory)],
    macroSources: [macroTreePath(options.homeDirectory), mathJaxMacrosPath(options.homeDirectory)],
  };
}

/** An abort of `signal` stops the linter; the promise then rejects with the reason. */
export async function lintDocumentText(
  text: string,
  documentPath: string,
  context: DocumentLintSharedContext,
  options: FlowmarkLintDocumentOptions & { signal?: AbortSignal } = {},
): Promise<DocumentLintOutcome> {
  const { signal, ...document } = options;
  const diagnostics: DocumentLintDiagnostic[] = [];
  const flowmark = await lintMarkdownText(text, {
    command: "flowmark-lint",
    sourcePath: documentPath,
    context: buildFlowmarkLintContext(context, document),
    timeoutMs: context.flowmarkLintTimeoutMs,
    signal,
  });
  const doc = Text.of(text.split("\n"));
  if (flowmark.ok) {
    for (const diagnostic of flowmark.diagnostics) {
      diagnostics.push(
        positioned(doc, {
          from: offsetForLineColumn(doc, diagnostic.line, diagnostic.column),
          to: offsetForLineColumn(doc, diagnostic.end_line, diagnostic.end_column),
          severity: diagnostic.severity,
          message: diagnostic.message,
          source: "Flowmark",
          rule: diagnostic.rule,
          suggestions: diagnostic.suggestions,
          ...(diagnostic.fix === null ? {} : { fix: diagnostic.fix }),
          data: diagnostic.data,
        }),
      );
    }
  } else {
    diagnostics.push(
      positioned(doc, {
        from: 0,
        to: Math.min(1, text.length),
        severity: "error",
        message: `Flowmark could not lint this document: ${flowmark.message}`,
        source: "Flowmark",
        rule: flowmark.kind,
      }),
    );
  }

  return {
    complete: flowmark.ok,
    ...(flowmark.ok ? {} : { failure: { kind: flowmark.kind, message: flowmark.message } }),
    diagnostics: diagnostics.sort(
      (a, b) =>
        a.from - b.from ||
        a.to - b.to ||
        a.severity.localeCompare(b.severity) ||
        a.rule.localeCompare(b.rule),
    ),
  };
}
