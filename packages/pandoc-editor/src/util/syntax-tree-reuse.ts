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
 *                  that keep a long run of blocks balanced. The parser does
 *                  this at each level: a fenced div, a list or a quote around
 *                  a change is a new node, and the blocks in it that did not
 *                  change are the old ones. The comparison goes into such a
 *                  container and stops at each node that both trees hold, so
 *                  that its cost follows the size of the change. Neither the
 *                  number of blocks of the document nor the size of the
 *                  containers around the change is in it. Until the author
 *                  has written the closing fence of a div, all that follows
 *                  is in the div.
 *
 * END HEADER
 */

import { Tree, type TreeBuffer, type TreeFragment } from "@lezer/common";

export interface BlockRange {
  from: number;
  to: number;
}

/** Whether a node has blocks for children: a group, or a container of blocks. */
function holdsBlocks(node: Tree | TreeBuffer): node is Tree {
  return node instanceof Tree && (node.type.isAnonymous || node.type.is("BlockContext"));
}

/**
 * Whether a tree holds this very node at a position, at any level. The parser
 * takes a block over only into containers of the same kinds
 * (`NodeProp.contextHash`), but for a fenced div, which holds the blocks that it
 * would have beside it. So the level of the block can differ.
 */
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
        if (!holdsBlocks(child)) {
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
 * The ranges of a tree whose blocks differ from those of earlier trees: each
 * range lies between two blocks that did not change, and holds a new block, the
 * marks of a new container or a place where the text changed.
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
      } else {
        blockIsNew ||= !(child instanceof Tree && child.type.isAnonymous);
        if (holdsBlocks(child)) {
          visit(child, from);
        }
      }
    }
  };
  visit(tree, 0);

  if (blockIsNew || last === undefined || last.to < tree.length) {
    ranges.push({ from: end, to: tree.length });
  }
  return ranges;
}
