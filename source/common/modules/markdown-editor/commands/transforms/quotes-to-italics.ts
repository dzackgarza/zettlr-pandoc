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

import type { EditorConfiguration } from "../../util/configuration";
import { changeQuotes } from "./support/quote-pairs";
import { transformSelectedText } from "./transform-selected-text";

/**
 * Return a function that'll return a '`StateCommand` that converts quoted
 * delimiters to italic delimiters.
 *
 * @example `"Cultures in Orbit"` ➡️ `_Cultures in Orbit_`
 * @example `"Cultures in Orbit"` ➡️ `*Cultures in Orbit*`
 *
 * This is a higher-order function that itself returns a higher-order function
 * because the specific character used for italics is configurable in the
 * editor; so, we need to be able to pass that value into this unit.
 *
 * @param   {string}  italics  The italic delimiter.
 *
 * @return  {StateCommand}     A `StateCommand` that converts quoted
 *                             delimiters to italic delimiters.
 */
export const quotesToItalics = (italics: EditorConfiguration["italicFormatting"]) =>
  transformSelectedText((selected) => changeQuotes(selected, '"', italics));
