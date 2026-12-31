/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        languageServerDiagnosticProvider
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The diagnostics of one source of the language server for the
 *                  document of an editor.
 *
 * END HEADER
 */

import type { ExternalLinter } from "@common/diagnostics/external-linter";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";

export interface LanguageServerDiagnosticContext {
  document: LanguageDocument | null;
}

/** @param  {string}  source  The identifier of the diagnostics (`DiagnosticSource`) */
export function languageServerDiagnosticProvider(
  source: string,
): ExternalLinter<LanguageServerDiagnosticContext> {
  return {
    id: source,
    async run({ context: { document } }) {
      // Undefined when the document has another text by then: CodeMirror drops the
      // result of this text and runs the linter again.
      return { diagnostics: (await document?.diagnostics(source)) ?? [] };
    },
  };
}
