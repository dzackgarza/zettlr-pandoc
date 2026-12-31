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
 * Convert paired single quotes to double quotes in the selected text. An
 * apostrophe stays.
 *
 * @example `'I love you,' said Elric` ➡️ `"I love you," said Elric`
 * @example `"I love you," said Elric` ➡️ `"I love you," said Elric`
 * @example `I don't` ➡️ `I don't`
 */
export const singleQuotesToDouble = transformSelectedText((selected) =>
  changeQuotes(selected, "'", '"'),
);
