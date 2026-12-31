/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The diagnostics of the language server
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the diagnostics of the server carry beside the fields
 *                  of the protocol. Each source of diagnostics answers a
 *                  request `textDocument/diagnostic` of its own, which names it
 *                  with `identifier`, so a slow source holds no other one back.
 *
 *                  The Problems view follows `workspace/diagnostic`. It shows
 *                  also the documents without a result, so a report says how
 *                  its diagnostics stand to the present text.
 *
 * END HEADER
 */

import type { ExternalDiagnosticAction } from "@common/diagnostics/external-linter";
import type {
  DocumentDiagnosticParams,
  DocumentDiagnosticReport,
  WorkspaceDiagnosticReportPartialResult,
  WorkspaceFullDocumentDiagnosticReport,
} from "vscode-languageserver-protocol";

/** The identifiers of the sources of diagnostics. */
export const DiagnosticSource = {
  flowmark: "flowmark",
  languageTool: "language-tool",
  spelling: "spellcheck",
} as const;

/** The `data` of a diagnostic. */
export interface DiagnosticData {
  /** What the editor offers for the range of the diagnostic. */
  actions?: ExternalDiagnosticAction[];
}

/** A request for the diagnostics of LanguageTool can also say in which language to read the text. */
export interface SourceDiagnosticParams extends DocumentDiagnosticParams {
  /**
   * The language that the author chose in the editor: a language code, or
   * "auto" to detect the language. Without one the front matter decides.
   */
  language?: string;
}

/** What LanguageTool says of a text beside its findings. */
export interface LanguageToolReading {
  /** The language of the check: a language code, or "auto" for a detected language. */
  language: string;
  detectedLanguage: string;
  /** The codes of the languages that the server checks. */
  supportedLanguages: string[];
}

export type SourceDiagnosticReport = DocumentDiagnosticReport & {
  /** With the diagnostics of LanguageTool, while the author has it switched on. */
  languageTool?: LanguageToolReading;
};

/** The `data` of a diagnostic of the lint in a report about the workspace. */
export interface LintProblemData {
  /** The range of the diagnostic as offsets in the text. */
  from: number;
  to: number;
  /** The one edit that a batch fix applies without asking. */
  fix: { title: string; replacement: string } | null;
}

export interface WorkspaceLintReport extends WorkspaceFullDocumentDiagnosticReport {
  /** Absent for a document that left the workspace. */
  lint?: {
    /** Whether the diagnostics are those of the present text; `none` while there is no result. */
    state: "current" | "stale" | "none";
    /** Why the present text has no result; null when no run failed. */
    cause: string | null;
    /** Names the text of the diagnostics. */
    sourceHash: string | null;
  };
}

export interface WorkspaceLintPartialResult extends WorkspaceDiagnosticReportPartialResult {
  items: WorkspaceLintReport[];
  /** Why the workspace is not linted; null while it is. */
  queueStopped: string | null;
}
