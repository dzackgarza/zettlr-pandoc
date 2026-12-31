/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useFolderTree
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The listed content of one folder at every depth. The file
 *                  list shows it. The workspace service sends the content in
 *                  one answer, and afterwards only the children of the
 *                  folders that changed.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { isAtOrInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { AnyDescriptor } from "source/types/common/fsal";
import { onScopeDispose, type ShallowRef, shallowRef, watch } from "vue";

/** The children of each folder of a tree, by the path of the folder */
export type FolderTree = ReadonlyMap<string, readonly AnyDescriptor[]>;

/**
 * Gives the tree below the folder that a getter names. The value is undefined
 * without a folder, and until the first read of the folder ends.
 */
export function useFolderTree(
  folder: () => string | undefined,
): Readonly<ShallowRef<FolderTree | undefined>> {
  const tree = shallowRef<FolderTree>();
  let root: string | undefined;
  /** Whether the next read is one of the whole tree */
  let readWhole = false;
  /** The folders that changed since the last read began */
  const changed = new Set<string>();
  let reading = false;

  async function readTree(directory: string): Promise<FolderTree> {
    const folders = await workspaceService.invoke("workspace-index", {
      command: "read-folders",
      payload: directory,
    });
    return new Map(folders.map(({ folder: path, children }) => [path, children]));
  }

  async function readChanged(before: FolderTree, paths: string[]): Promise<FolderTree> {
    const after = new Map(before);
    await Promise.all(
      paths.map(async (path) => {
        const children = await workspaceService.invoke("workspace-index", {
          command: "read-directory",
          payload: path,
        });
        after.set(path, children);
      }),
    );
    return after;
  }

  /** One read runs at a time, so its answers arrive in order. */
  async function update(): Promise<void> {
    if (reading) {
      return;
    }
    reading = true;
    while (root !== undefined && (readWhole || changed.size > 0)) {
      const directory = root;
      const before = readWhole ? undefined : tree.value;
      const paths = [...changed];
      readWhole = false;
      changed.clear();
      try {
        const after = await (before === undefined
          ? readTree(directory)
          : readChanged(before, paths));
        if (root === directory) {
          tree.value = after;
        }
      } catch (err) {
        reportError(`[Folder Tree] Could not read the content of "${directory}"`, err);
      }
    }
    reading = false;
  }

  function readAgain(): void {
    readWhole = true;
    void update();
  }

  watch(
    folder,
    (path) => {
      root = path;
      tree.value = undefined;
      readAgain();
    },
    { immediate: true, flush: "sync" },
  );

  const removeListeners = [
    workspaceService.on("folders-changed", (folders) => {
      for (const path of folders) {
        if (root !== undefined && isAtOrInsideRoot(path, root)) {
          changed.add(path);
        }
      }
      void update();
    }),
    workspaceService.on("workspace-indexed", readAgain),
    workspaceService.onReconnect(readAgain),
  ];
  onScopeDispose(() => {
    root = undefined;
    for (const remove of removeListeners) {
      remove();
    }
  });

  return tree;
}
