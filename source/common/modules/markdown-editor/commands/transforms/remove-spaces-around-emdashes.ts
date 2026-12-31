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
 * Remove spaces, as necessary, to ensure there are no spaces around any
 * emdashes in the selected text.
 *
 * @example `blush — manifold` ➡️ `blush—manifold`
 * @example `blush —manifold`  ➡️ `blush—manifold`
 * @example `blush— manifold`  ➡️ `blush—manifold`
 * @example `blush—manifold`   ➡️ `blush—manifold`
 */
export const removeSpacesAroundEmdashes = transformSelectedText((selected) =>
  replaceMatches(selected, /(?<=\S) +(?=—)|(?<=—) +(?=\S)/g, () => ""),
);
