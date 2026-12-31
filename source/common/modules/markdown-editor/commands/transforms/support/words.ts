/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        words, capitalizer
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The words of a text, and a word with a capital letter.
 *
 * END HEADER
 */

import { INLINE_MARK, OBJECT } from "../prose-text";
import type { Edit, SelectedText } from "../transform-selected-text";

/** A word of a text, at its place in the document. It can hold marks of a part of it. */
export interface Word {
  text: string;
  from: number;
  /** Whether it goes on from a formula or another object, as in `$n$th`. */
  isAttached: boolean;
}

/** The words of a selected text, by the rules of a language. */
export function* words({ text, from }: SelectedText, locale: string): Generator<Word> {
  const segmenter = new Intl.Segmenter(locale, { granularity: "word" });
  for (const { segment, index, isWordLike } of segmenter.segment(text)) {
    if (isWordLike === true) {
      yield { text: segment, from: from + index, isAttached: text[index - 1] === OBJECT };
    }
  }
}

/** Gives the edit that makes the first letter of a word a capital in a language. */
export function capitalizer(locale: string): (word: Word) => Edit {
  const segmenter = new Intl.Segmenter(locale);
  return ({ text, from }) => {
    const { segment } = [...segmenter.segment(text)][0];
    // A mark after the first letter joins its segment.
    const letter = segment.split(INLINE_MARK)[0];
    return { from, to: from + letter.length, insert: letter.toLocaleUpperCase(locale) };
  };
}
