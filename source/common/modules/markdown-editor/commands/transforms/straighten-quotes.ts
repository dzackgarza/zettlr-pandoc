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
 * Straighten curly quotes, replacing `“ ‘ ’ ”` with `" ' ' "`.
 */
export const straightenQuotes = transformSelectedText((selected) =>
  replaceMatches(selected, /[„“”»«「」‚‘’›‹『』]/g, (quote) =>
    "„“”»«「」".includes(quote) ? '"' : "'",
  ),
);
