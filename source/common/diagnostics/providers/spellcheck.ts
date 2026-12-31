import type { ExternalLinter } from "@common/diagnostics/external-linter";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";

export interface SpellcheckDiagnosticContext {
  /** The document at the language server, which reads its words and looks them up. */
  document: LanguageDocument | null;
}

export const spellcheckDiagnosticProvider: ExternalLinter<SpellcheckDiagnosticContext> = {
  id: "spellcheck",
  async run({ context: { document } }) {
    if (document === null) {
      return { diagnostics: [] };
    }
    // Undefined when the document has another text by then: CodeMirror drops the
    // result of this text and runs the linter again.
    return { diagnostics: (await document.diagnostics()) ?? [] };
  },
};
