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
  WorkspaceDiagnosticReportPartialResult,
  WorkspaceFullDocumentDiagnosticReport,
} from "vscode-languageserver-protocol";

/** The identifiers of the sources of diagnostics. */
export const DiagnosticSource = {
  flowmark: "flowmark",
  spelling: "spellcheck",
} as const;

/** The `data` of a diagnostic. */
export interface DiagnosticData {
  /** What the editor offers for the range of the diagnostic. */
  actions?: ExternalDiagnosticAction[];
}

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
