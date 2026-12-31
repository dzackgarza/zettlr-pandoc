/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        documentWikilinks
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The wikilinks of a document, read from its syntax tree. The
 *                  parser of the tree decides by the link format which part
 *                  of `[[a|b]]` names the document.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { splitWikilinkTarget } from "./wikilink-target";

export interface DocumentWikilink {
  /** The range of the text that names the document, with its `#heading`. */
  from: number;
  to: number;
  /** The document that the link names; empty for a link to the document itself. */
  target: string;
  /** The heading after the `#`. */
  fragment: string | undefined;
}

/** The wikilinks of the document of which `tree` is the syntax tree, in order. */
export function documentWikilinks(doc: Text, tree: Tree): DocumentWikilink[] {
  const links: DocumentWikilink[] = [];
  tree.iterate({
    enter({ name, from, to }) {
      if (name === "ZknLinkContent") {
        links.push({ from, to, ...splitWikilinkTarget(doc.sliceString(from, to)) });
      }
    },
  });
  return links;
}
