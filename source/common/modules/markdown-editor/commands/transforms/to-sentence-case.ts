/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TextTransform
 * CVM-Role:        CodeMirror command
 * Maintainer:      Rich Douglas
 * License:         GNU GPL v3
 *
 * Description:     This plugin contains a single text transformer.
 *
 * END HEADER
 */

import type { ConfigOptions } from "source/app/service-providers/config/get-config-template";
import { INLINE_MARK, OBJECT } from "./prose-text";
import { capitalizer, words } from "./support/words";
import { transformSelectedText } from "./transform-selected-text";

/**
 * Return a function that'll return a '`StateCommand` that converts selected
 * text to sentence case.
 *
 * @example `A Review of the Literature` ➡️ `A review of the literature`
 * @example `A review of the literature` ➡️ `A review of the literature`
 *
 * This is a higher-order function that itself returns a higher-order function
 * because we need to know the currently active locale which is configurable in
 * the editor; so, we need to be able to pass that value into this unit.
 *
 * Note that this transformation does not consider acronyms, nor initialisms,
 * nor honorifics.
 *
 * @param   {string}        locale  The current locale.
 *
 * @return  {StateCommand}          A `StateCommand` that converts selected text
 *                                  to sentence case.
 */
export const toSentenceCase = (locale: ConfigOptions["appLang"]) => {
  const capitalize = capitalizer(locale);

  return transformSelectedText(function* (selected) {
    let isStart = true;
    for (const word of words(selected, locale)) {
      let lowerFrom = word.from;
      // A sentence that begins with a formula goes on with a small letter.
      if (isStart && !selected.text.slice(0, word.from - selected.from).includes(OBJECT)) {
        const capital = capitalize(word);
        yield capital;
        lowerFrom = capital.to;
      }
      isStart = false;

      let at = lowerFrom;
      for (const part of word.text.slice(lowerFrom - word.from).split(INLINE_MARK)) {
        yield { from: at, to: at + part.length, insert: part.toLocaleLowerCase(locale) };
        at += part.length + INLINE_MARK.length;
      }
    }
  });
};
