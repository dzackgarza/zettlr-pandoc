/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        misspellings
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The words of a Markdown document that a dictionary does not
 *                  have. Only the text of the document counts: no code, no math,
 *                  no address.
 *
 * END HEADER
 */

import { extractTextnodes } from "@dzack/pandoc-editor/markdown-utils/index";
import type { ASTNode } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";

/** A word: letters, with apostrophes between them. An apostrophe around a word is a quotation mark. */
const WORD = /\p{L}(?:[\p{L}'’‘]*\p{L})?/gu;

export function misspellings(
  ast: ASTNode,
  isCorrect: (word: string) => boolean,
): Array<{ from: number; to: number }> {
  return extractTextnodes(ast).flatMap((node) =>
    [...node.value.matchAll(WORD)]
      .filter(([word]) => !isCorrect(word))
      .map(({ 0: word, index }) => ({
        from: node.from + index,
        to: node.from + index + word.length,
      })),
  );
}
