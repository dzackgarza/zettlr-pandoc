/**
 * CodeMirror citation adapters over the Pandoc grammar owned by the vendored
 * @lezer/markdown fork. Parsing lives in the fork; this module only converts
 * syntax nodes into citeproc-facing objects and searches an EditorState.
 */

import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import {
  type Citation,
  type CiteItem,
  type CSL_LOCATOR_TERM,
  citationParser,
  CITATION_NODES as NODES,
  parseCitationLocator,
  parseCitationSuffix,
} from "@lezer/markdown";

import type { SourceRange } from "../references/types";

export type { Citation, CiteItem, CSL_LOCATOR_TERM };
export { citationParser, NODES, parseCitationSuffix };

/**
 * Utility function that takes a Citation node and the Markdown source and turns
 * it into valid CiteItems that can be passed to the citeproc library.
 *
 * @param   {SyntaxNode}  node      The Citation node. Function throws an error
 *                                  if the node is malformed.
 * @param   {string}      markdown  The Markdown source.
 * @param   {number}      offset    The document position of the first
 *                                  character of `markdown`. A caller that has
 *                                  the text of the node alone passes the start
 *                                  of the node.
 *
 * @return  {CiteItem[]}            The citation items.
 */
export function nodeToCiteItem(node: SyntaxNode, markdown: string, offset: number = 0): Citation {
  if (node.type.name !== "Citation") {
    throw new Error(`Expected a Citation node, received type ${node.type.name}`);
  }

  const textOf = (range: { from: number; to: number }): string =>
    markdown.slice(range.from - offset, range.to - offset);

  const items: CiteItem[] = [];

  // Now, enter that node and iterate over its children. Citation nodes are flat
  // so that we can collect them one after another.
  let child = node.firstChild;

  // Composite essentially just means an inline citation where the author
  // name(s) is/are part of the sentence [@AuthorYear has said -> Author (Year) has said]
  const composite = child !== null && child.type.name !== NODES.MARK; // Mark here implies square bracket open

  let prefix = undefined;
  let citekey = undefined;
  let locator = undefined;
  let label = undefined;
  let suffix = undefined;
  let suppressAuthor = undefined;

  while (child !== null) {
    if (child.type.name === NODES.PREFIX) {
      prefix = textOf(child);
    } else if (child.type.name === NODES.KEY) {
      citekey = textOf(child);
    } else if (child.type.name === NODES.LOCATOR) {
      const parsed = parseCitationLocator(textOf(child));
      locator = parsed.locator;
      label = parsed.label;
    } else if (child.type.name === NODES.SUFFIX) {
      suffix = textOf(child);
    } else if (child.type.name === NODES.AUTHORFLAG) {
      suppressAuthor = true;
    } else if (child.type.name === NODES.MARK && textOf(child) === ";") {
      // A mark can often be ignored, but if it's a semicolon, we have to flush
      // the state into the cite items and reset.
      if (citekey !== undefined) {
        items.push({
          id: citekey,
          locator,
          prefix,
          suffix,
          label,
          "suppress-author": suppressAuthor,
        });
      }
      prefix = undefined;
      citekey = undefined;
      locator = undefined;
      label = undefined;
      suffix = undefined;
      suppressAuthor = undefined;
    }

    child = child.nextSibling;
  }

  if (citekey !== undefined) {
    items.push({
      id: citekey,
      locator,
      prefix,
      suffix,
      label,
      "suppress-author": suppressAuthor,
    });
  }

  return {
    from: node.from,
    to: node.to,
    source: textOf(node),
    composite,
    items,
  };
}

/**
 * The range of each authored key of a Citation node, in source order: `@key`,
 * or `@{key}` with its braces. The order is the order of the items of
 * `nodeToCiteItem`.
 */
export function citationKeyRanges(node: SyntaxNode, markdown: string, offset = 0): SourceRange[] {
  return node
    .getChildren(NODES.KEY)
    .map(({ from, to }) =>
      markdown[from - offset - 1] === "{" ? { from: from - 2, to: to + 1 } : { from: from - 1, to },
    );
}

/**
 * Utility function that extracts all citation nodes from a provided
 * EditorState. Use in conjunction with `nodeToCiteItem` to quickly extract all
 * citations from a document.
 *
 * @param   {EditorState}  state  The EditorState
 *
 * @return  {SyntaxNode[]}        A list of all found Citation nodes.
 */
export function extractCitationNodes(state: EditorState): SyntaxNode[] {
  const nodes: SyntaxNode[] = [];

  syntaxTree(state).iterate({
    enter(node) {
      if (node.type.name === NODES.CITATION) {
        nodes.push(node.node);
        return false;
      }
    },
  });
  return nodes;
}
