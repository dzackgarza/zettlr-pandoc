/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Diagnostics Statusbar Item
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file defines the diagnostics statusbar item
 *
 * END HEADER
 */

import { type Diagnostic, setDiagnosticsEffect } from "@codemirror/lint";
import { type EditorState, StateField } from "@codemirror/state";
import { type EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { toggleProblemsPanel } from "../diagnostics/problems-panel";
import { type StatusbarItem } from ".";

/** How many problems of each severity a state carries. A hint is no problem. */
export interface DiagnosticCounts {
  info: number;
  warning: number;
  error: number;
}

const NO_DIAGNOSTICS: DiagnosticCounts = { info: 0, warning: 0, error: 0 };

function countBySeverity(diagnostics: readonly Diagnostic[]): DiagnosticCounts {
  const counts: DiagnosticCounts = { ...NO_DIAGNOSTICS };
  for (const diagnostic of diagnostics) {
    if (diagnostic.severity !== "hint") {
      counts[diagnostic.severity]++;
    }
  }
  return counts;
}

/** The counts of the diagnostics that the linters of a document last set. */
export const diagnosticCountsField = StateField.define<DiagnosticCounts>({
  create: () => NO_DIAGNOSTICS,
  update(counts, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setDiagnosticsEffect)) {
        counts = countBySeverity(effect.value);
      }
    }
    return counts;
  },
});

export function diagnosticCounts(state: EditorState): DiagnosticCounts {
  return state.field(diagnosticCountsField, false) ?? NO_DIAGNOSTICS;
}

function statusIcon(shape: string): HTMLElement {
  const icon = document.createElement("cds-icon");
  icon.setAttribute("shape", shape);
  return icon;
}

/**
 * Displays a count of all diagnostics
 *
 * @param   {EditorState}    state  The EditorState
 * @param   {EditorView}     view   The EditorView
 *
 * @return  {StatusbarItem}         Returns the element
 */
export function diagnosticsStatus(state: EditorState, view: EditorView): StatusbarItem | null {
  const { info, warning, error } = diagnosticCounts(state);

  return {
    content: [
      statusIcon("times-circle"),
      ` ${error} `,
      statusIcon("warning-standard"),
      ` ${warning} `,
      statusIcon("help-info"),
      ` ${info}`,
    ],
    title: trans("Toggle diagnostics panel"),
    onClick(_event) {
      toggleProblemsPanel(view);
    },
  };
}
