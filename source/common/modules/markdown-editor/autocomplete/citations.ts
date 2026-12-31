/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        workEntry
 * CVM-Role:        Utility
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The entries of the works that an author can cite, and what
 *                  their choice writes into the text.
 *
 * END HEADER
 */

import { type Completion } from "@codemirror/autocomplete";
import { type EditorView } from "@codemirror/view";
import type { ServerCompletion } from "@common/modules/language-client/completions";
import { configField } from "../util/configuration";

/**
 * This utility function just takes a citekey and ensures that the way the
 * completion is applied matches the settings on the editor instance.
 *
 * @param   {string}      infoString  The infostring to use
 */
const apply = function (view: EditorView, completion: Completion, from: number, to: number): void {
  const citeStyle = view.state.field(configField).citeStyle;
  const lineObject = view.state.doc.lineAt(from);
  const line = lineObject.text;
  const fromCh = from - lineObject.from;
  const toCh = to - lineObject.from;

  const afterOpen = line.lastIndexOf("[", fromCh) > line.lastIndexOf("]", fromCh);
  // Either no open and 1 close bracket or a close bracket after an open bracket
  const beforeClose =
    (!line.includes("[", toCh) && line.includes("]", toCh)) ||
    line.indexOf("]", toCh) < line.indexOf("[", toCh);
  const noBrackets = !afterOpen && !beforeClose;

  if (citeStyle === "regular" && noBrackets) {
    const insert = `[@${completion.label}]`;
    view.dispatch({
      // Minus 1 is important since we have to overwrite the @-sign with [@
      changes: [{ from: from - 1, to, insert }],
      selection: { anchor: from - 1 + insert.length - 1 }, // Between citekey and ]
    });
  } else if (citeStyle === "in-text-suffix" && noBrackets) {
    // We should add square brackets after the completion text
    const insert = `${completion.label} []`;
    view.dispatch({
      changes: [{ from, to, insert }],
      selection: { anchor: from + insert.length - 1 }, // Inside []
    });
  } else {
    // Otherwise: citeStyle was in-text or there were brackets surrounding the
    // citekey, so we can simply replace it
    const insert = String(completion.label);
    view.dispatch({ changes: [{ from, to, insert }], selection: { anchor: from + insert.length } });
  }
};

/** An entry of a work: the settings of the editor say how it is cited. */
export function workEntry(option: ServerCompletion): Completion {
  return { ...option, apply };
}
