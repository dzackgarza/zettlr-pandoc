/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        explorerRows, useExplorerOrder
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The rows of the file tree and of the file list, from top
 *                  to bottom. Both lists are virtual: they render the rows in
 *                  view, so the order and the depth of a row come from here
 *                  and not from nested components.
 *
 * END HEADER
 */

import { sortExplorerChildren } from "@common/util/explorer-ordering";
import type { AnyDescriptor, DirDescriptor } from "@dts/common/fsal";
import { useConfigStore, useWorkspaceStore } from "source/pinia";
import { type ComputedRef, computed } from "vue";

export interface ExplorerRow {
  /** Unique in the list: a workspace inside another one is listed two times. */
  key: string;
  item: AnyDescriptor;
  depth: number;
  /** The row of the folder that holds the item; undefined for a root */
  parent: ExplorerRow | undefined;
  /** Whether the item is a folder that shows its children below it */
  open: boolean;
  /** The children of an open folder, as they were given */
  children: readonly AnyDescriptor[];
}

/** Gives the children of a folder that the lists show, in their order. */
export type ExplorerOrder = (
  directory: DirDescriptor,
  children: readonly AnyDescriptor[],
) => readonly AnyDescriptor[];

/**
 * Lists the rows of some roots.
 *
 * @param   {AnyDescriptor[]}  roots       The items without a parent row
 * @param   {Function}         childrenOf  The children of an open folder, or
 *                                         undefined for a closed folder
 * @param   {ExplorerOrder}    order       The order of the children
 *
 * @return  {ExplorerRow[]}                The rows from top to bottom
 */
export function explorerRows(
  roots: readonly AnyDescriptor[],
  childrenOf: (directory: DirDescriptor) => readonly AnyDescriptor[] | undefined,
  order: ExplorerOrder,
): ExplorerRow[] {
  const rows: ExplorerRow[] = [];

  function add(item: AnyDescriptor, parent: ExplorerRow | undefined, rootPath: string): void {
    const children = item.type === "directory" ? childrenOf(item) : undefined;
    const row: ExplorerRow = {
      key: `${rootPath}\0${item.path}`,
      item,
      depth: parent === undefined ? 0 : parent.depth + 1,
      parent,
      open: children !== undefined,
      children: children ?? [],
    };
    rows.push(row);
    if (item.type === "directory" && children !== undefined) {
      for (const child of order(item, children)) {
        add(child, row, rootPath);
      }
    }
  }

  for (const root of roots) {
    add(root, undefined, root.path);
  }
  return rows;
}

/** The folder that holds the item of a row, if the list shows that folder. */
export function ownerOf(row: ExplorerRow): DirDescriptor | undefined {
  const owner = row.parent?.item;
  return owner?.type === "directory" ? owner : undefined;
}

/**
 * The order that the settings give. It sorts the children of a folder again
 * only when the folder, its children or the settings change.
 *
 * @param  {Function}  foldersOnly  Whether the list shows no files
 */
export function useExplorerOrder(foldersOnly: () => boolean): ComputedRef<ExplorerOrder> {
  const configStore = useConfigStore();
  const workspaceStore = useWorkspaceStore();

  return computed(() => {
    const defaults = {
      sortingType: configStore.config.sorting,
      sortFoldersFirst: configStore.config.sortFoldersFirst,
      fileNameDisplay: configStore.config.fileNameDisplay,
      appLang: configStore.config.appLang,
      fileMetaTime: configStore.config.fileMetaTime,
      showMarkdownExtensions: configStore.config.display.markdownFileExtensions,
    };
    const projects = workspaceStore.projectDirectories;
    const withoutFiles = foldersOnly();
    const known = new WeakMap<
      DirDescriptor,
      { children: readonly AnyDescriptor[]; sorted: readonly AnyDescriptor[] }
    >();

    return (directory, children) => {
      const last = known.get(directory);
      if (last?.children === children) {
        return last.sorted;
      }
      const shown = withoutFiles
        ? children.filter((child) => child.type === "directory")
        : children;
      const sorted = sortExplorerChildren(directory, shown, defaults, projects);
      known.set(directory, { children, sorted });
      return sorted;
    };
  });
}
