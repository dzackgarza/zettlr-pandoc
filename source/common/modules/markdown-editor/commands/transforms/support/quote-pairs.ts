/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        changeQuotes
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The pairs of quotation marks in a text, as Pandoc prints them.
 *
 * END HEADER
 */

import { BLOCK_BREAK, BLOCK_MARK, INLINE_MARK, OBJECT } from "../prose-text";
import type { Edit, SelectedText } from "../transform-selected-text";

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/**
 * Puts another mark at both ends of each quotation in the selected text.
 *
 * The rule is that of Pandoc's extension `smart`: a quotation opens where no
 * word or formula stands directly before the mark and no space after it, and
 * closes at the next mark that no word follows. Every other mark is an
 * apostrophe, and stays.
 *
 * @param  quote  The mark at the ends of the quotations that change
 * @param  mark   What stands there afterwards
 */
export function* changeQuotes(
  { text, before, after, from }: SelectedText,
  quote: string,
  mark: string,
): Generator<Edit> {
  const line = before + text + after;
  const beside = (at: number, step: 1 | -1): string => {
    let pos = at + step;
    while (line[pos] === INLINE_MARK) {
      pos += step;
    }
    return line[pos] ?? " ";
  };

  let open: number | null = null;
  for (let at = 0; at < line.length; at++) {
    if (line[at] === BLOCK_BREAK || line[at] === BLOCK_MARK) {
      open = null;
    }
    if (line[at] !== quote) {
      continue;
    }
    const [previous, next] = [beside(at, -1), beside(at, 1)];
    if (open !== null && at > open + 1 && !WORD_CHARACTER.test(next)) {
      if (open >= before.length && at < before.length + text.length) {
        const shift = from - before.length;
        yield { from: open + shift, to: open + shift + 1, insert: mark };
        yield { from: at + shift, to: at + shift + 1, insert: mark };
      }
      open = null;
    } else if (
      open === null &&
      !WORD_CHARACTER.test(previous) &&
      previous !== OBJECT &&
      !/\s/.test(next)
    ) {
      open = at;
    }
  }
}
