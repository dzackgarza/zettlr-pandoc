/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        lintDiagnostics, followWorkspaceDiagnostics
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The lint of the documents as diagnostics of the protocol.
 *                  A request for the diagnostics of the workspace stays open, as
 *                  the protocol suggests: its partial results have each document
 *                  once, and then each document whose lint changed.
 *
 * END HEADER
 */

import { setImmediate as nextTurn } from "node:timers/promises";
import type {
  DiagnosticData,
  LintProblemData,
  WorkspaceLintPartialResult,
  WorkspaceLintReport,
} from "@common/language-server/diagnostics";
import { fileUriOf } from "@common/language-server/file-uri";
import type { SourceLintDiagnostic } from "@common/util/source-lint-diagnostic";
import type { DocumentLintDiagnostic } from "source/app/util/document-lint";
import {
  type Diagnostic,
  DiagnosticSeverity,
  DocumentDiagnosticReportKind,
} from "vscode-languageserver";
import { digest } from "../digest";
import type { DocumentLint } from "../document-lint";

/** The largest number of documents of one partial result. */
const DOCUMENTS_PER_RESULT = 200;

const SEVERITIES: Record<SourceLintDiagnostic["severity"], DiagnosticSeverity> = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  info: DiagnosticSeverity.Information,
  hint: DiagnosticSeverity.Hint,
};

function lspDiagnostic(found: DocumentLintDiagnostic): Diagnostic {
  return {
    range: {
      start: { line: found.line - 1, character: found.column - 1 },
      end: { line: found.endLine - 1, character: found.endColumn - 1 },
    },
    severity: SEVERITIES[found.severity],
    code: found.rule,
    source: found.source,
    message: found.message,
  };
}

/** The lint of the text of one editor. */
export function lintDiagnostics(found: readonly DocumentLintDiagnostic[]): Diagnostic[] {
  return found.map((diagnostic) => {
    const data: DiagnosticData = {
      actions: diagnostic.suggestions?.map(({ title, replacement }) => ({
        kind: "replace",
        name: title,
        replacement,
      })),
    };
    return { ...lspDiagnostic(diagnostic), data };
  });
}

function reportOf(
  lint: Pick<DocumentLint, "problemsOf">,
  documentPath: string,
): WorkspaceLintReport {
  const base = {
    kind: DocumentDiagnosticReportKind.Full,
    uri: fileUriOf(documentPath),
    version: null,
  } as const;
  const problems = lint.problemsOf(documentPath);
  if (problems === undefined) {
    return { ...base, items: [] };
  }
  const { result, current, cause } = problems;
  const content = {
    items: (result?.diagnostics ?? []).map((diagnostic) => {
      const { from, to, fix } = diagnostic;
      const data: LintProblemData = { from, to, fix: fix ?? null };
      return { ...lspDiagnostic(diagnostic), data };
    }),
    lint: {
      state: result === undefined ? "none" : current ? "current" : "stale",
      cause,
      sourceHash: result === undefined ? null : `sha256-${result.revision}`,
    },
  } as const;
  return { ...base, ...content, resultId: digest(content) };
}

/**
 * Reports the problems of the workspace until `signal` aborts.
 *
 * @param  {Map}       known   The result that the client has of each document, by its path
 * @param  {Function}  report  Sends one partial result
 */
export async function followWorkspaceDiagnostics(
  lint: Pick<
    DocumentLint,
    "onProblemsChanged" | "problemState" | "problemsOf" | "workspaceDocuments"
  >,
  known: Map<string, string>,
  report: (result: WorkspaceLintPartialResult) => void,
  signal: AbortSignal,
): Promise<never> {
  const changed = new Set<string>();
  let wake: () => void = () => {};
  const forget = lint.onProblemsChanged((documentPath) => {
    if (documentPath !== null) {
      changed.add(documentPath);
    }
    wake();
  });
  signal.addEventListener("abort", () => wake(), { once: true });
  /** What the last partial result said of the queue; undefined before the first one. */
  let told: string | null | undefined;
  try {
    for (const documentPath of [...(await lint.workspaceDocuments()), ...known.keys()]) {
      changed.add(documentPath);
    }
    for (;;) {
      signal.throwIfAborted();
      const next = new Promise<void>((resolve) => {
        wake = resolve;
      });
      const { indexed, queueStopped } = lint.problemState();
      if (!indexed) {
        await next;
        continue;
      }
      const items: WorkspaceLintReport[] = [];
      for (const documentPath of [...changed].slice(0, DOCUMENTS_PER_RESULT)) {
        changed.delete(documentPath);
        const item = reportOf(lint, documentPath);
        if (item.resultId === known.get(documentPath)) {
          continue; // The client has this one, or never had a document that is gone.
        }
        if (item.resultId === undefined) {
          known.delete(documentPath);
        } else {
          known.set(documentPath, item.resultId);
        }
        items.push(item);
      }
      if (items.length > 0 || queueStopped !== told) {
        report({ items, queueStopped });
        told = queueStopped;
      }
      await (changed.size > 0 ? nextTurn() : next);
    }
  } finally {
    forget();
  }
}
