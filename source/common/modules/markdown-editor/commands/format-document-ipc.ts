/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The formatter of the document editor (issue #26)
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The production MarkdownFormatter asks the language server
 *                  for the formatted text of the document, and a helper
 *                  surfaces a typed failure as a toast (never a silent
 *                  no-op).
 *
 * END HEADER
 */

import { formattingFailureOf } from "@common/language-server/formatting-failure";
import showToast from "@common/util/show-toast";
import { type FormatResult, type MarkdownFormatter } from "./format-document";

/** The production formatter for the document at `path`. */
export function ipcMarkdownFormatter(path: string): MarkdownFormatter {
  return async (_text, document) => {
    if (document === null) {
      throw new Error(`The language server does not have ${path}`);
    }
    try {
      return { ok: true, formatted: await document.format() };
    } catch (error) {
      const failure = formattingFailureOf(error);
      if (failure === undefined) {
        throw error;
      }
      return { ok: false, ...failure };
    }
  };
}

/** Surfaces a failed format to the user as a toast; a success is silent. */
export function surfaceFormatResult(result: FormatResult): void {
  if (result.ok) {
    return;
  }

  if (result.kind === "flowmark-absent") {
    showToast(
      "Document formatting is unavailable because the formatter could not be started. The document was not changed.",
      "error",
    );
  } else {
    showToast(`Couldn't format the document: ${result.message}`, "error");
  }
}
