/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        languageToolDiagnosticProvider
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The findings of LanguageTool in the document of an editor,
 *                  from the language server.
 *
 * END HEADER
 */

import type { ExternalLinter } from "@common/diagnostics/external-linter";
import { DiagnosticSource } from "@common/language-server/diagnostics";
import type { EditorRequests } from "@common/modules/markdown-editor/plugins/language-document";

export interface LanguageToolDiagnosticContext {
  document: Pick<EditorRequests, "languageTool"> | null;
  /** The language that the author chose in the editor, or "auto" to detect it. */
  language: string | undefined;
}

export interface LanguageToolDiagnosticMetadata {
  lastLanguage?: string;
  lastDetectedLanguage?: string;
  supportedLanguages?: string[];
  lastError?: string;
}

export const languageToolDiagnosticProvider: ExternalLinter<
  LanguageToolDiagnosticContext,
  LanguageToolDiagnosticMetadata
> = {
  id: DiagnosticSource.languageTool,
  async run({ context: { document, language } }) {
    try {
      const found = await document?.languageTool(language);
      return {
        diagnostics: found?.diagnostics ?? [],
        metadata: {
          lastLanguage: found?.reading?.language,
          lastDetectedLanguage: found?.reading?.detectedLanguage,
          supportedLanguages: found?.reading?.supportedLanguages,
        },
      };
    } catch (failure) {
      // The status bar shows the cause. The document gets no mark: LanguageTool
      // is a program that the author installs, or a server that can be offline.
      const lastError = failure instanceof Error ? failure.message : String(failure);
      return { diagnostics: [], metadata: { lastError } };
    }
  },
};
