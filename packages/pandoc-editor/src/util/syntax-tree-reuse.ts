/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        changedBlockRanges
 * CVM-Role:        Utility
 * Maintainer:      Zettlr contributors
 * License:         GNU GPL v3
 *
 * Description:     Compares a syntax tree with the trees that came before it.
 *                  An incremental parse puts the parts of the old tree that
 *                  did not change into the new tree as they are, whole groups
 *                  of blocks at a time. The groups are the anonymous nodes
 *                  that keep a long run of blocks balanced. The comparison
 *                  stops at each group that both trees hold, as the nested
 *                  parses of Lezer do, so that its cost follows the size of
 *                  the change and not the number of blocks of the document.
 *
 * END HEADER
 */

import { Tree, type TreeBuffer, type TreeFragment } from "@lezer/common";

export interface BlockRange {
  from: number;
  to: number;
}

/** Whether a tree holds this very node at a position, as a block or a group. */
function holdsNode(tree: Tree, node: Tree | TreeBuffer, pos: number): boolean {
  let group = tree;
  let offset = 0;
  for (;;) {
    let next: Tree | undefined;
    for (let i = 0; i < group.children.length; i++) {
      const from = offset + group.positions[i];
      if (from > pos) {
        return false;
      }
      const child = group.children[i];
      if (child === node && from === pos) {
        return true;
      }
      if (from + child.length > pos) {
        if (!(child instanceof Tree) || !child.type.isAnonymous) {
          return false;
        }
        next = child;
        offset = from;
        break;
      }
    }
    if (next === undefined) {
      return false;
    }
    group = next;
  }
}

/**
 * The ranges of a tree whose top-level blocks differ from those of earlier
 * trees: each range lies between two blocks that did not change, and holds a
 * new block or a place where the text changed.
 *
 * @param   {Tree}            tree       The new tree
 * @param   {TreeFragment[]}  fragments  The unchanged parts of earlier trees,
 *                                       at their positions in the new document
 *
 * @return  {BlockRange[]}               The ranges, in order
 */
export function changedBlockRanges(tree: Tree, fragments: readonly TreeFragment[]): BlockRange[] {
  const ranges: BlockRange[] = [];
  let index = 0;
  // The end of the last block that did not change, the fragment that holds it,
  // and whether a new block came after it.
  let end = 0;
  let last = fragments.find(({ from }) => from === 0);
  let blockIsNew = false;

  const visit = (group: Tree, offset: number): void => {
    for (let i = 0; i < group.children.length; i++) {
      const child = group.children[i];
      const from = offset + group.positions[i];
      const to = from + child.length;
      while (index < fragments.length && fragments[index].to <= from) {
        index++;
      }
      if (index === fragments.length) {
        blockIsNew = true;
        return;
      }
      const fragment = fragments[index];
      if (
        fragment.from <= from &&
        fragment.to >= to &&
        holdsNode(fragment.tree, child, from + fragment.offset)
      ) {
        if (blockIsNew || fragment !== last) {
          ranges.push({ from: end, to: from });
        }
        end = to;
        last = fragment;
        blockIsNew = false;
      } else if (child instanceof Tree && child.type.isAnonymous) {
        visit(child, from);
      } else {
        blockIsNew = true;
      }
    }
  };
  visit(tree, 0);

  if (blockIsNew || last === undefined || last.to < tree.length) {
    ranges.push({ from: end, to: tree.length });
  }
  return ranges;
}
