/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        snippetOf, readSnippet
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The text that a completion inserts, with a part that the
 *                  author can type over, in the snippet syntax of the
 *                  protocol. The server writes one placeholder at most.
 *
 * END HEADER
 */

function escaped(text: string): string {
  return text.replace(/[\\$}]/g, "\\$&");
}

/** Without a placeholder, the cursor goes to the end of the text. */
export function snippetOf(before: string, placeholder: string, after: string): string {
  return placeholder === ""
    ? escaped(before + after)
    : `${escaped(before)}\${1:${escaped(placeholder)}}${escaped(after)}`;
}

/** The text of a snippet, and the part of it that is selected afterwards. */
export function readSnippet(snippet: string): { text: string; from: number; to: number } {
  let text = "";
  let from: number | undefined;
  let to: number | undefined;
  for (const [part, character] of snippet.matchAll(/\\([\\$}])|\$\{1:|\}|[^\\$}]+/g)) {
    if (part === "${1:") {
      from = text.length;
    } else if (part === "}") {
      to = text.length;
    } else {
      text += character ?? part;
    }
  }
  return { text, from: from ?? text.length, to: to ?? text.length };
}
