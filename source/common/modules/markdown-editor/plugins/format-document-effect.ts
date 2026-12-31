/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        formatDocumentEffect (issue #26)
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A pure CodeMirror effect and keymap command that REQUESTS a
 *                  document format, mirroring reference-search-effect.
 *                  MarkdownEditor re-emits this effect as a 'format-document'
 *                  event; the renderer (MainEditor.vue) runs the format in
 *                  response.
 *
 * END HEADER
 */

import { StateEffect } from "@codemirror/state";
import { type Command } from "@codemirror/view";

export const formatDocumentEffect = StateEffect.define<null>();

/** Keymap command: requests a document format via the shared effect. */
export const requestFormatDocument: Command = (view) => {
  view.dispatch({ effects: formatDocumentEffect.of(null) });
  return true;
};
