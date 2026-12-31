/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        MarkdownSource
 * CVM-Role:        Utility Type
 * License:         GNU GPL v3
 *
 * Description:     The text that the AST functions read. Each node reads the
 *                  text of its own range, so an editor gives its document
 *                  without making one string of it. A string is a source too.
 *
 * END HEADER
 */

import type { EditorState } from "@codemirror/state";

export interface MarkdownSource {
  substring: (from: number, to: number) => string;
}

/** The document of an editor state as a source. */
export function sourceOf(state: EditorState): MarkdownSource {
  return { substring: (from, to) => state.sliceDoc(from, to) };
}
