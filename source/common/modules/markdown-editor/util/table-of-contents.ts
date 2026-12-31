/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ToCEntry, tocOf
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The table of contents that the headings of a document make.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import type { DocumentHeading } from "@dzack/pandoc-editor/util/document-headings";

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
  /** The TeX commands of the document that the heading uses, as their definitions. */
  texDefinitions?: string;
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
