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

import { changeQuotes } from "./support/quote-pairs";
import { transformSelectedText } from "./transform-selected-text";

/**
 * Convert paired single quotes to double quotes. Paired backticks are code in
 * Markdown, so they stay.
 *
 * @example `Oh 'such' joy` ➡️ `Oh "such" joy`
 */
export const toDoubleQuotes = transformSelectedText((selected) =>
  changeQuotes(selected, "'", '"'),
);
