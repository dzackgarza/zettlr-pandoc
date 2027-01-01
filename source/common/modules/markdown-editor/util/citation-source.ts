/**
 * What renders the citations of the text of an editor: the library of its
 * document, and the alphabetic labels that the language
 * server answered. A citation of the text itself has them in Pandoc's reading
 * (`documentReferencesField`); a table cell, a footnote or a heading that is
 * rendered on its own takes them from here.
 */

import type { EditorState } from "@codemirror/state";
import type { CitationSource } from "@common/util/rendered-citations";
import { documentReferencesField } from "../plugins/document-references-field";
import { configField } from "./configuration";

/** Of an editor that shows no document of the server. */
const NO_LABELS: ReadonlyMap<string, string> = new Map();

export function citationSourceOf(state: EditorState): CitationSource {
  const { labels } = state.field(documentReferencesField, false) ?? { labels: NO_LABELS };
  return { library: state.field(configField).metadata.library, labels };
}

/** Whether a citation can have another text in `after` than in `before`. */
export function citationSourceChanged(before: EditorState, after: EditorState): boolean {
  const previous = citationSourceOf(before);
  const source = citationSourceOf(after);
  return (
    previous.labels !== source.labels ||
    // A transaction without a new configuration has the same library object.
    (previous.library !== source.library &&
      JSON.stringify(previous.library) !== JSON.stringify(source.library))
  );
}
