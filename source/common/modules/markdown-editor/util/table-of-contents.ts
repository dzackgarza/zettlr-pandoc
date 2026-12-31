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
import type { NumberedHeading } from "@common/language-server/heading-symbols";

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
   * The number of the heading in the PDF (e.g. 1.2, A.1); empty for none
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
export function tocOf(doc: Text, headings: readonly NumberedHeading[]): ToCEntry[] {
  return headings.map(({ from, text, level, id, number }) => ({
    line: doc.lineAt(from).number,
    pos: from,
    text,
    level,
    renderedLevel: number,
    id,
  }));
}
