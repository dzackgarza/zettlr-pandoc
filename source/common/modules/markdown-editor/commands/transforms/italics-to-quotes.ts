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

import { syntaxTreeTo } from "./prose-text";
import { type Edit, transformSelectedText } from "./transform-selected-text";

/**
 * Convert italic delimiters to quoted delimiters.
 *
 * @example `_Cultures in Orbit_` ➡️ `"Cultures in Orbit"`
 * @example `*Cultures in Orbit*` ➡️ `"Cultures in Orbit"`
 */
export const italicsToQuotes = transformSelectedText(({ state, from, to }) => {
  const edits: Edit[] = [];
  syntaxTreeTo(state, to).iterate({
    from,
    to,
    enter({ name, node }) {
      if (name === "Emphasis" && node.from >= from && node.to <= to) {
        for (const mark of node.getChildren("EmphasisMark")) {
          edits.push({ from: mark.from, to: mark.to, insert: '"' });
        }
      }
    },
  });
  return edits;
});
