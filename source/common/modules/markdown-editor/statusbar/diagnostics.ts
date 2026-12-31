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

import {
  closeLintPanel,
  type Diagnostic,
  openLintPanel,
  setDiagnosticsEffect,
} from "@codemirror/lint";
import { type EditorState, StateField } from "@codemirror/state";
import { type EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { type StatusbarItem } from ".";

/** How many diagnostics of each severity a state carries. */
export interface DiagnosticCounts {
  info: number;
  warning: number;
  error: number;
}

const NO_DIAGNOSTICS: DiagnosticCounts = { info: 0, warning: 0, error: 0 };

function countBySeverity(diagnostics: readonly Diagnostic[]): DiagnosticCounts {
  const counts: DiagnosticCounts = { ...NO_DIAGNOSTICS };
  for (const { severity } of diagnostics) {
    if (severity === "info" || severity === "warning") {
      counts[severity]++;
    } else {
      counts.error++;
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

/**
 * Opens the lint panel, or closes it when it is open. The close is tried
 * first because closeLintPanel() reports false on an already closed panel
 * while openLintPanel() only ever reports true.
 */
export function toggleLintPanel(view: EditorView): boolean {
  if (!closeLintPanel(view)) {
    openLintPanel(view);
  }
  return true;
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
      statusIcon("help-info"),
      ` ${info} `,
      statusIcon("warning-standard"),
      ` ${warning} `,
      statusIcon("times-circle"),
      ` ${error}`,
    ],
    title: trans("Toggle diagnostics panel"),
    onClick(_event) {
      toggleLintPanel(view);
    },
  };
}
