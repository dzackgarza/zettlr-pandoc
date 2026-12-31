/** The context of a Flowmark lint of one document, and the lint itself. */

import path from "node:path";
import { Text } from "@codemirror/state";
import { offsetAt } from "@common/language-server/positions";
import type { SourceLintDiagnostic } from "@common/util/source-lint-diagnostic";
import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
import { FlowmarkFailure, type FlowmarkServer } from "source/workspace-service/flowmark";
import { type Diagnostic, DiagnosticSeverity } from "vscode-languageserver-protocol";
import { z } from "zod";
import {
  buildFlowmarkLintContext,
  type FlowmarkLintContextSource,
  type FlowmarkLintDocumentOptions,
} from "./flowmark-lint-context";

export interface DocumentLintSharedContext extends FlowmarkLintContextSource {
  /** `editor.lint.flowmark.timeoutMs` from the app config. */
  flowmarkLintTimeoutMs: number;
}

/** The length up to which a request to Flowmark has the time limit of the setting. */
const TIME_LIMIT_CHARACTERS = 100_000;

/**
 * The time limit of a request to Flowmark about a text of this length. The
 * limit ends a request that would never be answered, and the work of one that
 * will be grows with the text.
 */
export function flowmarkTimeLimit(timeoutMs: number, length: number): number {
  return timeoutMs * Math.max(1, length / TIME_LIMIT_CHARACTERS);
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
  /**
   * How Flowmark failed; absent for a complete outcome. `ofProgram` tells a
   * program that ended from one that could not lint this document.
   */
  failure?: { kind: FlowmarkLintFailureKind; message: string; ofProgram: boolean };
}

const suggestion = z.object({ title: z.string(), replacement: z.string() });

/** The `data` of a diagnostic of Flowmark's language server. */
const flowmarkData = z.object({
  /** Candidate fixes; each replaces the diagnostic's whole range. */
  suggestions: z.array(suggestion),
  /** The edit a batch fix applies without asking; null when the fix needs a choice. */
  fix: suggestion.nullable(),
  data: z.record(z.string(), z.unknown()).optional(),
});

const SEVERITIES = new Map<unknown, SourceLintDiagnostic["severity"]>([
  [DiagnosticSeverity.Error, "error"],
  [DiagnosticSeverity.Warning, "warning"],
  [DiagnosticSeverity.Information, "info"],
  [DiagnosticSeverity.Hint, "hint"],
]);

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

function fromFlowmark(doc: Text, diagnostic: Diagnostic): DocumentLintDiagnostic {
  const { code: rule, message, range, source } = diagnostic;
  const severity = SEVERITIES.get(diagnostic.severity);
  const parsed = flowmarkData.safeParse(diagnostic.data);
  if (typeof rule !== "string" || severity === undefined || !parsed.success) {
    throw new FlowmarkFailure(
      "flowmark-invalid-output",
      `Flowmark gave a diagnostic of an unknown form: ${JSON.stringify(diagnostic)}`,
    );
  }
  const { suggestions, fix } = parsed.data;
  return positioned(doc, {
    from: offsetAt(doc, range.start),
    to: offsetAt(doc, range.end),
    severity,
    message: typeof message === "string" ? message : message.value,
    source: source ?? "Flowmark",
    rule,
    suggestions,
    ...(fix === null ? {} : { fix }),
    data: parsed.data.data,
  });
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

/** An abort of `signal` ends the lint; the promise then rejects with the reason. */
export async function lintDocumentText(
  flowmark: Pick<FlowmarkServer, "diagnostics">,
  text: string,
  documentPath: string,
  context: DocumentLintSharedContext,
  options: FlowmarkLintDocumentOptions & { signal?: AbortSignal } = {},
): Promise<DocumentLintOutcome> {
  const { signal, ...document } = options;
  const doc = Text.of(text.split("\n"));
  try {
    const found = await flowmark.diagnostics(
      { path: documentPath, text },
      { lint: { context: buildFlowmarkLintContext(context, document) } },
      { timeoutMs: flowmarkTimeLimit(context.flowmarkLintTimeoutMs, text.length), signal },
    );
    return {
      complete: true,
      diagnostics: found
        .map((diagnostic) => fromFlowmark(doc, diagnostic))
        .sort(
          (a, b) =>
            a.from - b.from ||
            a.to - b.to ||
            a.severity.localeCompare(b.severity) ||
            a.rule.localeCompare(b.rule),
        ),
    };
  } catch (error) {
    if (!(error instanceof FlowmarkFailure)) {
      throw error;
    }
    const { kind, message, ofProgram } = error;
    return {
      complete: false,
      failure: { kind, message, ofProgram },
      diagnostics: [
        positioned(doc, {
          from: 0,
          to: Math.min(1, text.length),
          severity: "error",
          message: `Flowmark could not lint this document: ${message}`,
          source: "Flowmark",
          rule: kind,
        }),
      ],
    };
  }
}
