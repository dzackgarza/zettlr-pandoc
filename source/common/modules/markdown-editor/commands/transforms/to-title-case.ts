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
import { capitalizer, words } from "./support/words";
import { transformSelectedText } from "./transform-selected-text";

/**
 * Return a function that'll return a '`StateCommand` that converts selected
 * text to title case.
 *
 * @example `A review of the literature` ➡️ `A Review Of The Literature`
 * @example `A Review Of The Literature` ➡️ `A Review Of The Literature`
 *
 * This is a higher-order function that itself returns a higher-order function
 * because we need to know the currently active locale which is configurable in
 * the editor; so, we need to be able to pass that value into this unit.
 *
 * @param   {string}        locale  The locale.
 *
 * @return  {StateCommand}          A `StateCommand` that converts selected text
 *                                  to title case.
 */
export const toTitleCase = (locale: ConfigOptions["appLang"]) => {
  const capitalize = capitalizer(locale);

  return transformSelectedText(function* (selected) {
    for (const word of words(selected, locale)) {
      if (!word.isAttached) {
        yield capitalize(word);
      }
    }
  });
};
