/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Markdown code folding service
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Folding service that can fold Markdown files.
 *
 * END HEADER
 */

import { foldService, syntaxTree } from "@dzack/pandoc-editor/language";
import { markdownHeadingLevel } from "@dzack/pandoc-editor/util/heading-level";
import { Tree } from "@lezer/common";

// The fold gutter asks for the fold range of each heading line in the viewport
// after each document change. The heading that ends a section can be far away,
// so the highest heading of each balanced group of blocks is kept with the
// group. The parser puts the groups that did not change into the next tree as
// they are, and so an edit only makes the groups around it anew.
const highestHeading = new WeakMap<Tree, number>();

/** The level of the highest heading among the top-level blocks of a tree. */
function highestLevel(tree: Tree): number {
  if (!tree.type.isAnonymous) {
    return markdownHeadingLevel(tree.topNode) ?? Infinity;
  }
  let level = highestHeading.get(tree);
  if (level === undefined) {
    level = Math.min(
      ...tree.children.map((child) => (child instanceof Tree ? highestLevel(child) : Infinity)),
    );
    highestHeading.set(tree, level);
  }
  return level;
}

/** The start of the first top-level heading after a position with at least a level. */
function sectionEnd(tree: Tree, after: number, level: number, offset = 0): number | undefined {
  for (let i = 0; i < tree.children.length; i++) {
    const child = tree.children[i];
    const from = offset + tree.positions[i];
    if (!(child instanceof Tree) || from + child.length <= after || highestLevel(child) > level) {
      continue;
    }
    const end = child.type.isAnonymous ? sectionEnd(child, after, level, from) : from;
    if (end !== undefined && end > after) {
      return end;
    }
  }
  return undefined;
}

// Code folding for Markdown documents, as the regular code folding service
// doesn't completely do what we need it to. NOTE: Most folding is already
// provided by the corresponding mode. Here we only add more folding which that
// mode doesn't already provide out of the box.
export const markdownFolding = foldService.of((state, lineStart, _lineEnd) => {
  let { node } = syntaxTree(state).cursorAt(lineStart, 1);
  if (node.from < lineStart) {
    return null; // The node doesn't start on this line
  } else if (
    node.type.name === "ATXHeading" ||
    node.type.name.startsWith("SetextHeading") ||
    node.type.name === "HeaderMark"
  ) {
    if (node.type.name === "HeaderMark" && node.parent !== null) {
      node = node.parent;
    }

    // We need headings to be foldable. We basically just have to search for
    // the next heading of equal level (or below)
    const level = markdownHeadingLevel(node);
    if (level === null) {
      return null;
    }
    const end = node.to;
    const next = sectionEnd(syntaxTree(state), end, level);

    if (next === undefined) {
      return { from: node.to, to: state.doc.length };
    } else {
      return { from: node.to, to: next - 1 };
    }
  } else {
    // Nothing to fold
    return null;
  }
});
