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

import { BLOCK_BREAK } from "./prose-text";
import { replaceMatches, transformSelectedText } from "./transform-selected-text";

const EMPTY_LINES = new RegExp(`${BLOCK_BREAK}(?:[ \\t]*${BLOCK_BREAK}){2,}`, "g");

/**
 * Remove unwanted line breaks from selected text.
 *
 * Paragraphs will still be preserved, as will a break that Pandoc prints: one
 * after a backslash and those around a displayed formula. Several empty lines
 * become one.
 */
export const removeLineBreaks = transformSelectedText(function* (selected) {
  yield* replaceMatches(selected, /[ \t]*\n[ \t]*/g, () => " ");
  yield* replaceMatches(selected, EMPTY_LINES, () => "\n\n");
});
