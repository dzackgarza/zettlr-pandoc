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
 *                  for the changes that format the document, and helpers
 *                  surface a typed failure as a toast (never a silent
 *                  no-op).
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { formattingFailureOf } from "@common/language-server/formatting-failure";
import showToast from "@common/util/show-toast";
import { type FormatResult, type MarkdownFormatter } from "./format-document";

/** The production formatter for the document at `path`. */
export function ipcMarkdownFormatter(path: string): MarkdownFormatter {
  return async (document, apply) => {
    if (document === null) {
      throw new Error(`The language server does not have ${path}`);
    }
    try {
      return { ok: true, applied: await document.format(apply) };
    } catch (error) {
      const failure = formattingFailureOf(error);
      if (failure === undefined) {
        throw error;
      }
      return { ok: false, ...failure };
    }
  };
}

/** Tells the author who asked for a format why the text stays as it is. */
export function surfaceFormatResult(result: FormatResult): void {
  surfaceFormatFailure(result);
  if (result.ok && !result.applied) {
    showToast(trans("The text changed while it was being formatted. Format it again."), "info");
  }
}

/** Surfaces a failed format to the user as a toast. */
export function surfaceFormatFailure(result: FormatResult): void {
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
