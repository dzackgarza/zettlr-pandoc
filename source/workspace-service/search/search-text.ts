/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        searchText
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The hits of an expression in one text, line by line, with
 *                  the lines around each hit. The agent API answers a search
 *                  in one document with them.
 *
 * END HEADER
 */

/** One hit: its line and column count from 1. */
export interface TextHit {
  line: number;
  column: number;
  length: number;
  contextBefore: string;
  contextAfter: string;
}

/** The first `maxHits` hits. `truncated` says that the text has more. */
export function searchText(
  text: string,
  expression: RegExp,
  contextSize: number,
  maxHits: number,
): { hits: TextHit[]; truncated: boolean } {
  const lines = text.split("\n");
  const hits: TextHit[] = [];
  for (const [i, line] of lines.entries()) {
    for (const match of line.matchAll(expression)) {
      if (match[0].length === 0) {
        continue;
      }
      if (hits.length >= maxHits) {
        return { hits, truncated: true };
      }
      hits.push({
        line: i + 1,
        column: match.index + 1,
        length: match[0].length,
        contextBefore: lines.slice(Math.max(0, i - contextSize), i).join("\n"),
        contextAfter: lines.slice(i + 1, i + 1 + contextSize).join("\n"),
      });
    }
  }
  return { hits, truncated: false };
}
