/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Pane layout
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The place of each editor pane and of each handle between
 *                  two panes, computed from the tree of the panes. The panes
 *                  lie side by side in one element, as the virtual components
 *                  of golden-layout and the views of dockview do: a split or a
 *                  close changes places and never moves a pane to another
 *                  parent element, which would build its editors again.
 *
 * END HEADER
 */

import type { BranchNodeJSON, LeafNodeJSON } from "@dts/common/documents";

/** A rectangle in percent of the element that holds the panes. */
export interface PaneRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The style that puts an element at a rectangle. */
export function styleOfRect({ left, top, width, height }: PaneRect): Record<string, string> {
  return { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` };
}

export interface PanePlace {
  leafId: string;
  rect: PaneRect;
}

/** The handle between the children `index` and `index + 1` of a branch. */
export interface PaneHandle {
  branchId: string;
  index: number;
  direction: BranchNodeJSON["direction"];
  /** The sizes of the children of the branch, in percent of the branch. */
  sizes: number[];
  /** The place of the whole branch. */
  branch: PaneRect;
  /** The place of the handle: a line, so one of its extents is 0. */
  rect: PaneRect;
}

export interface PaneLayout {
  panes: PanePlace[];
  handles: PaneHandle[];
}

const WHOLE: PaneRect = { left: 0, top: 0, width: 100, height: 100 };

/** The part of `rect` from `start` to `start + size` percent along `direction`. */
function partOf(
  rect: PaneRect,
  direction: BranchNodeJSON["direction"],
  start: number,
  size: number,
): PaneRect {
  return direction === "horizontal"
    ? {
        ...rect,
        left: rect.left + (rect.width * start) / 100,
        width: (rect.width * size) / 100,
      }
    : {
        ...rect,
        top: rect.top + (rect.height * start) / 100,
        height: (rect.height * size) / 100,
      };
}

/**
 * Lays out the panes of a tree in the order of the tree.
 *
 * @param   {BranchNodeJSON|LeafNodeJSON}  node     The tree
 * @param   {Record<string, number[]>}     resized  The sizes that a drag gives to branches
 *
 * @return  {PaneLayout}                            The places
 */
export function layoutPanes(
  node: BranchNodeJSON | LeafNodeJSON,
  resized: Record<string, number[]> = {},
  rect: PaneRect = WHOLE,
): PaneLayout {
  if (node.type === "leaf") {
    return { panes: [{ leafId: node.id, rect }], handles: [] };
  }

  const sizes = resized[node.id] ?? node.sizes;
  const layout: PaneLayout = { panes: [], handles: [] };
  let start = 0;
  node.nodes.forEach((child, index) => {
    const inner = layoutPanes(child, resized, partOf(rect, node.direction, start, sizes[index]));
    layout.panes.push(...inner.panes);
    layout.handles.push(...inner.handles);
    start += sizes[index];
    if (index < node.nodes.length - 1) {
      layout.handles.push({
        branchId: node.id,
        index,
        direction: node.direction,
        sizes,
        branch: rect,
        rect: partOf(rect, node.direction, start, 0),
      });
    }
  });
  return layout;
}

/**
 * The sizes of the children of a branch after a drag of the handle between
 * `index` and `index + 1`. Neither of the two gets smaller than `minimum`,
 * unless it is smaller already.
 *
 * @param   {number[]}  sizes    The sizes at the start of the drag, in percent
 * @param   {number}    index    The child before the handle
 * @param   {number}    delta    The way of the handle, in percent of the branch
 * @param   {number}    minimum  The smallest size of a pane, in percent of the branch
 */
export function resizeAt(
  sizes: readonly number[],
  index: number,
  delta: number,
  minimum: number,
): number[] {
  const [before, after] = [sizes[index], sizes[index + 1]];
  const least = -Math.max(0, before - minimum);
  const most = Math.max(0, after - minimum);
  const way = Math.min(most, Math.max(least, delta));
  const resized = [...sizes];
  resized[index] = before + way;
  resized[index + 1] = after - way;
  return resized;
}
