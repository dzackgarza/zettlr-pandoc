/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The document that an editor view shows
 * CVM-Role:        CodeMirror Extension
 * License:         GNU GPL v3
 *
 * Description:     A pane has one editor view and shows one of its open
 *                  documents in it. Each document keeps its own state, also
 *                  while the view shows another one. Work that ends later
 *                  than it started (a paste that converts its text, a
 *                  formatter, a save, a lint) therefore takes the document
 *                  before it waits and gives its result to that document,
 *                  not to the view, which can show another document by then.
 *
 * END HEADER
 */

import { type EditorState, Facet, type Transaction, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** An open document: its state, and the way to change that state. */
export interface EditorDocument {
  readonly state: EditorState;
  dispatch(transactions: readonly Transaction[]): void;
  dispatch(...specs: TransactionSpec[]): void;
}

/** The document that owns a state. */
export const editorDocument = Facet.define<EditorDocument, EditorDocument | null>({
  combine: (documents) => documents.at(0) ?? null,
});

/**
 * The document that `view` shows. A view that never shows another document
 * (a nested editor, the editor of a dialog) is its own document.
 */
export function documentOf(view: EditorView): EditorDocument {
  return view.state.facet(editorDocument) ?? view;
}
