/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        formatDocument editor command (issue #26)
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The editor-side half of the flowmark "Format document"
 *                  command. An injected formatter (the production one asks the
 *                  language server) gives the changes that format the text. They
 *                  belong to the text that the formatter read: the author can
 *                  type while it runs, so the changes are small, and each
 *                  caret, selection and fold maps through them to the place
 *                  between the same two letters. They are one undo step of
 *                  their own. A typed failure leaves the text as it is and is
 *                  returned to the caller, so the absence of the external tool
 *                  is loud.
 *
 * END HEADER
 */

import { isolateHistory } from "@codemirror/commands";
import type { ChangeSet } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";
import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
import { documentOf } from "../plugins/editor-document";

/**
 * The typed outcome of a format attempt. `ok: false` is a real domain state
 * (the external tool was missing, or reported an error) — never a silent no-op.
 * `applied` is false when the author changed meanwhile what the format changes:
 * the text stays as it is.
 */
export type FormatResult =
  { ok: true; applied: boolean } | { ok: false; kind: FlowmarkLintFailureKind; message: string };

/**
 * Formats the document of an editor, which the language server has as
 * `document`. `apply` takes changes of the text that the document has at the
 * moment of its call.
 */
export type MarkdownFormatter = (
  document: LanguageDocument | null,
  apply: (changes: ChangeSet) => void,
) => Promise<FormatResult>;

/**
 * Runs the injected formatter and applies its changes as one undo step, which
 * does not join the text typed before or after it. A format that changes
 * nothing adds no step.
 *
 * @param   view    The target EditorView.
 * @param   format  The formatter (production: the language server).
 * @param   languageDocument  The document of the editor at the language server.
 *
 * @return          The formatter's typed result.
 */
export async function formatDocument(
  view: EditorView,
  format: MarkdownFormatter,
  languageDocument: LanguageDocument | null = null,
): Promise<FormatResult> {
  const document = documentOf(view);
  return await format(languageDocument, (changes) => {
    if (!changes.empty) {
      document.dispatch({
        changes,
        userEvent: "format",
        annotations: isolateHistory.of("full"),
      });
    }
  });
}
