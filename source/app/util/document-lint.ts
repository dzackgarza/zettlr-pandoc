import { stat } from "node:fs/promises";
import path from "node:path";
import { Text } from "@codemirror/state";
import type { SourceLintDiagnostic } from "@common/util/source-lint-diagnostic";
import type { WikilinkReading } from "@common/util/wikilink-resolution";
import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
import type { TikzRenderConfig } from "@dzack/tikz-render/tikz-render";
import { lintMarkdownText } from "./flowmark-lint";
import { buildFlowmarkLintContext, type FlowmarkReferenceContext } from "./flowmark-lint-context";

export interface DocumentLintSharedContext {
  homeDirectory: string;
  env: NodeJS.ProcessEnv;
  macroSources: readonly string[];
  macroAliases: readonly string[];
  wikilinks?: WikilinkReading;
  tikzRenderConfig: TikzRenderConfig;

  flowmarkLintTimeoutMs: number;
}

export interface CreateDocumentLintContextOptions {
  homeDirectory: string;
  env: NodeJS.ProcessEnv;
  wikilinks?: WikilinkReading;
  tikzRenderConfig: TikzRenderConfig;
  flowmarkLintTimeoutMs: number;
}

export type DocumentLintDiagnostic = SourceLintDiagnostic & {
  rule: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
};

export interface DocumentLintOutcome {
  diagnostics: DocumentLintDiagnostic[];

  complete: boolean;

  failure?: { kind: FlowmarkLintFailureKind; message: string };
}

export interface DocumentLintDocumentOptions {
  bibliographies?: string[];
  projectRoots?: string[];
  references?: FlowmarkReferenceContext;
}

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

export function macroAliasPath(homeDirectory: string): string {
  return path.join(homeDirectory, ".pandoc", "styles", "shortcuts.json");
}

export async function createDocumentLintContext(
  options: CreateDocumentLintContextOptions,
): Promise<DocumentLintSharedContext> {
  const aliasPath = macroAliasPath(options.homeDirectory);

  const macroAliases = await stat(aliasPath).then(
    () => [aliasPath],
    (error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return [];
      }
      return [aliasPath];
    },
  );
  return {
    ...options,
    macroAliases,
    macroSources: [
      path.join(options.homeDirectory, ".pandoc", "styles", "macros"),
      path.join(options.homeDirectory, ".pandoc", "templates", "css", "mathjax-macros.json"),
    ],
  };
}

export async function lintDocumentText(
  text: string,
  documentPath: string,
  context: DocumentLintSharedContext,
  options: DocumentLintDocumentOptions = {},
): Promise<DocumentLintOutcome> {
  const diagnostics: DocumentLintDiagnostic[] = [];
  const flowmarkContext = await buildFlowmarkLintContext(text, documentPath, context, options);

  const flowmark = await lintMarkdownText(text, {
    command: "flowmark-lint",
    sourcePath: documentPath,
    context: flowmarkContext,
    timeoutMs: context.flowmarkLintTimeoutMs,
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
