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
 * Strip duplicate spaces from selected text.
 *
 * Sequences of two or more spaces between two words will be collapsed to a
 * single space. The spaces at the start of a line (an indentation), at its end
 * (a line break) and around the cells of a table stay, because they are the
 * form of the document.
 *
 * Note that sequences of interleaved whitespace such as `\t \t \t ` will _not_
 * lead to any collapsing: _only_ sequences of two or more _spaces_ will be
 * collapsed to a single space.
 */
export const stripDuplicateSpaces = transformSelectedText((selected) =>
  replaceMatches(selected, /(?<=\S) {2,}(?=\S)/g, () => " "),
);
