/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Table of Contents field
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This state field keeps an updated table of contents for
 *                  Markdown documents. The identifier of each heading is the
 *                  identifier that Pandoc's Markdown reader gives it (#203).
 *
 * END HEADER
 */

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, StateField, type Text } from "@codemirror/state";
import {
  type DocumentHeading,
  documentHeadings,
} from "@dzack/pandoc-editor/util/document-headings";

export interface ToCEntry {
  /**
   * The one-indexed line number of the heading
   */
  line: number;
  /**
   * The character where the entry begins
   */
  pos: number;
  /**
   * The text contents of the heading (without the heading formatting)
   */
  text: string;
  /**
   * The level of the heading. Pandoc permits ATX heading levels above six.
   */
  level: number;
  /**
   * A human-readable title numbering (e.g. 1.2, 2.5.1)
   */
  renderedLevel: string;
  /**
   * An ID used to link to this heading
   */
  id: string;
}

/** The table of contents that the headings of a document make. */
export function tocOf(doc: Text, headings: readonly DocumentHeading[]): ToCEntry[] {
  const counters: number[] = [];
  return headings.map(({ from, text, level, id }) => {
    while (counters.length < level) {
      counters.push(0);
    }
    counters[level - 1]++;
    for (let i = level; i < counters.length; i++) {
      counters[i] = 0;
    }
    return {
      line: doc.lineAt(from).number,
      pos: from,
      text,
      level,
      renderedLevel: counters.slice(0, level).join("."),
      id,
    };
  });
}

function generateToc(state: EditorState): ToCEntry[] {
  // We try to retrieve the full syntax tree, and if that fails, fall back to
  // the (possibly incomplete) syntax tree. For the ToC we definitely want to
  // utilize the full tree.
  const tree = ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state);
  return tocOf(state.doc, documentHeadings(state.doc, tree));
}

export const tocField = StateField.define<ToCEntry[]>({
  create(state) {
    return generateToc(state);
  },

  update(value, transaction) {
    if (!transaction.docChanged) {
      return value;
    }

    return generateToc(transaction.state);
  },
});
