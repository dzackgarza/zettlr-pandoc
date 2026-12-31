/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        texCommandStart, wikilinkStart, tagStart, citationStart
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Where the author types a TeX command, the target of a
 *                  wikilink, a tag, or a citation or cross-reference. The
 *                  client asks for completions there only, and the server
 *                  completes the text from there. A citation can stand in the
 *                  target of a wikilink; the others exclude each other.
 *
 * END HEADER
 */

/**
 * The place of the backslash of the TeX command that ends the text of a line
 * before the cursor. A backslash in a path or behind another backslash starts
 * no command.
 */
export function texCommandStart(lineBefore: string): number | null {
  return /(?<![A-Za-z0-9_:/\\])\\[A-Za-z@]*$/.exec(lineBefore)?.index ?? null;
}

/**
 * The place after the `[[` that no `]]` closes, in the text of a line before
 * the cursor. Double brackets can also stand in TeX.
 */
export function wikilinkStart(lineBefore: string): number | null {
  if (texCommandStart(lineBefore) !== null) {
    return null;
  }
  const start = lineBefore.lastIndexOf("[[");
  return start > lineBefore.lastIndexOf("]]") ? start + 2 : null;
}

/**
 * The place after the `#` of the tag that ends the text of a line before the
 * cursor. The target of a wikilink has no tag.
 */
export function tagStart(lineBefore: string): number | null {
  const tag = /(?<=^|[\s({[])#(#?[^\s,.:;…!?"'`»«“”‘’—–@$%&*#^+~÷\\/|<=>[\](){}]+#?)?$/.exec(
    lineBefore,
  );
  return tag === null || wikilinkStart(lineBefore) !== null ? null : tag.index + 1;
}

/** The characters of a citation key, as far as the author typed it. */
export const CITATION_KEY = /^[\p{L}\p{N}_:.#$%&+?<>~/-]*$/u;

/**
 * The place after the `@` of the citation that ends the text of a line before
 * the cursor. The `@` of an address follows a letter and starts none.
 */
export function citationStart(lineBefore: string): number | null {
  const at = lineBefore.lastIndexOf("@");
  return at !== -1 &&
    /(?:^|[-[\s(])$/.test(lineBefore.slice(0, at)) &&
    CITATION_KEY.test(lineBefore.slice(at + 1))
    ? at + 1
    : null;
}
