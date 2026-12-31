/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        wikilinkStart
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Where the author types the target of a wikilink. The client
 *                  asks for completions there only, and the server completes
 *                  the text from there.
 *
 * END HEADER
 */

/** The place after the `[[` that no `]]` closes, in the text of a line before the cursor. */
export function wikilinkStart(lineBefore: string): number | null {
  const start = lineBefore.lastIndexOf("[[");
  return start > lineBefore.lastIndexOf("]]") ? start + 2 : null;
}
