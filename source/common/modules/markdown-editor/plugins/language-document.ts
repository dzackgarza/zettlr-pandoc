/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        languageDocument
 * CVM-Role:        CodeMirror Plugin
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The document of this state at the language server, for the
 *                  extensions that ask the server about it.
 *
 * END HEADER
 */

import { Facet } from "@codemirror/state";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";

/** The requests that the extensions of an editor make about its text. */
export type EditorRequests = Pick<
  LanguageDocument,
  | "completions"
  | "diagnostics"
  | "excerpt"
  | "headings"
  | "languageTool"
  | "referenceDefinition"
  | "resolveCompletion"
  | "statistics"
  | "tableOfContents"
>;

type LanguageDocumentGetter = () => EditorRequests | null;

/** Null in an editor whose text is no document of the workspace. */
export const languageDocument = Facet.define<LanguageDocumentGetter, LanguageDocumentGetter>({
  combine: (values) => values.at(0) ?? (() => null),
});
