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
 * Strip out all of the Unicode characters falling within the range of `#x00` to
 * `#x1F`, save for the necessary `#x09`, `#x0A`, `#x0C` and `#X0D` characters,
 * which are used to print spaces, line returns, page breaks, and tabs in your
 * text.
 *
 * These characters are the content of no formula, code or address, and break
 * an export there as they do in prose. So this takes the text as it stands.
 */
export const zapGremlins = transformSelectedText(({ state, from, to }) =>
  replaceMatches(
    { text: state.sliceDoc(from, to), before: "", after: "", from },
    /[\u0000-\u0008\u000B\u000E-\u001F\u00AD\u200A]/g,
    () => "",
  ),
);
