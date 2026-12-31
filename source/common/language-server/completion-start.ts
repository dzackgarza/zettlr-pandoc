/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        wikilinkStart, tagStart, referenceStart
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Where the author types the target of a wikilink, a tag or
 *                  a cross-reference. The client asks for completions there only, and the server
 *                  completes the text from there.
 *
 * END HEADER
 */

/** The place after the `[[` that no `]]` closes, in the text of a line before the cursor. */
export function wikilinkStart(lineBefore: string): number | null {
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

/**
 * The place after the `@` of the cross-reference that ends the text of a line
 * before the cursor. An `@` inside a word belongs to an address.
 */
export function referenceStart(lineBefore: string): number | null {
  const reference = /(?<=^|[-[\s(])@[^@\s[\](){}]*$/.exec(lineBefore);
  return reference === null || wikilinkStart(lineBefore) !== null ? null : reference.index + 1;
}
