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

import { replaceMatches, transformSelectedText } from "./transform-selected-text";

/**
 * Convert double quotes to single quotes in the selected text.
 *
 * @example `"I love you," said Elric` ➡️ `'I love you,' said Elric`
 * @example `'I love you,' said Elric` ➡️ `'I love you,' said Elric`
 */
export const doubleQuotesToSingle = transformSelectedText((selected) =>
  replaceMatches(selected, /"/g, () => "'"),
);
