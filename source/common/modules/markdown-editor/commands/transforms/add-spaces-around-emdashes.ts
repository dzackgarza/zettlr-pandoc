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

import { INLINE_MARK } from "./prose-text";
import { replaceMatches, transformSelectedText } from "./transform-selected-text";

/** What a space divides from an em-dash, behind the marks at its end, as in `**a**—b`. */
const TEXT = `[^\\s—${INLINE_MARK}]`;

/**
 * Add spaces, as necessary, to ensure spaces exist around any emdashes in the
 * selected text.
 *
 * @example `blush—manifold`   ➡️ `blush — manifold`
 * @example `blush —manifold`  ➡️ `blush — manifold`
 * @example `blush— manifold`  ➡️ `blush — manifold`
 * @example `blush — manifold` ➡️ `blush — manifold`
 */
export const addSpacesAroundEmdashes = transformSelectedText((selected) => {
  const isAfterText = new RegExp(`(?<=${TEXT}${INLINE_MARK}*)—`, "y");
  const isBeforeText = new RegExp(`—(?=${INLINE_MARK}*${TEXT})`, "y");
  const holds = (pattern: RegExp, at: number, lines: string): boolean => {
    pattern.lastIndex = at;
    return pattern.test(lines);
  };
  return replaceMatches(selected, /—+/g, (dashes, index, lines) => {
    const start = holds(isAfterText, index, lines) ? " " : "";
    const end = holds(isBeforeText, index + dashes.length - 1, lines) ? " " : "";
    return start + dashes + end;
  });
});
