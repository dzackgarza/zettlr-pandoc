/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useWorkspaceStore, useFolderChildren, useDescriptors,
 *                  useFilesInside, usePathMatches
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     What this window shows of the workspaces. The workspace
 *                  service owns the index of them, and the window reads from
 *                  it the children of the folders that a list shows, the
 *                  descriptors of the paths that a component names, the files
 *                  of a folder that a choice of files offers and the paths
 *                  that match a filter. Each of
 *                  these values is read again when the service reports a
 *                  change of its folder, and it goes with the last component
 *                  that shows it.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { isAtOrInsideRoot, pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { defineStore } from "pinia";
import type { AnyDescriptor, ListedFile, ProjectDirDescriptor } from "source/types/common/fsal";
import type { PathMatches, PathQuery } from "source/workspace-service/workspace-index/ipc-contract";
import {
  type ComputedRef,
  computed,
  markRaw,
  onScopeDispose,
  type ShallowRef,
  shallowRef,
  watch,
} from "vue";
import { useConfigStore } from "./config";
import { LiveReads } from "./live-reads";

/**
 * Holds the values of the keys that a getter gives, as long as the scope of
 * the caller lives. A key without a value yet is not in the map.
 */
function useLiveValues<T>(
  reads: LiveReads<T>,
  keys: () => Iterable<string>,
): ComputedRef<ReadonlyMap<string, T>> {
  const held = shallowRef<ReadonlyMap<string, ShallowRef<T | undefined>>>(new Map());

  watch(
    () => new Set(keys()),
    (wanted) => {
      const before = held.value;
      if (wanted.size === before.size && [...wanted].every((key) => before.has(key))) {
        return;
      }
      held.value = new Map(
        [...wanted].map((key) => [key, before.get(key) ?? reads.acquire(key)] as const),
      );
      for (const key of before.keys()) {
        if (!wanted.has(key)) {
          reads.release(key);
        }
      }
    },
    { immediate: true, flush: "sync" },
  );

  onScopeDispose(() => {
    for (const key of held.value.keys()) {
      reads.release(key);
    }
  });

  return computed(() => {
    const values = new Map<string, T>();
    for (const [key, value] of held.value) {
      if (value.value !== undefined) {
        values.set(key, value.value);
      }
    }
    return values;
  });
}

/** The paths that a search of the workspaces found */
export interface FoundPaths extends PathMatches {
  /** Whether the search ended. Until then more paths can match. */
  complete: boolean;
}

/** The matches of a search with some more of them. */
function joinMatches(found: PathMatches, more: PathMatches): PathMatches {
  const descriptors = [...found.descriptors, ...more.descriptors];
  return {
    matches: [...new Set([...found.matches, ...more.matches])],
    descriptors: [...new Map(descriptors.map((each) => [each.path, each])).values()],
  };
}

export const useWorkspaceStore = defineStore("workspace", () => {
  const configStore = useConfigStore();

  const folderChildren = new LiveReads<readonly AnyDescriptor[]>(
    async (folder) =>
      await workspaceService.invoke("workspace-index", {
        command: "read-directory",
        payload: folder,
      }),
    (folder, err) =>
      reportError(`[Workspace Store] Could not read the children of "${folder}"`, err),
  );

  const descriptors = new LiveReads<AnyDescriptor | null>(
    async (absPath) =>
      await workspaceService.invoke("workspace-index", {
        command: "find-descriptor",
        payload: absPath,
      }),
    (absPath, err) => reportError(`[Workspace Store] Could not read "${absPath}"`, err),
  );

  const filesInside = new LiveReads<readonly ListedFile[]>(
    async (folder) =>
      await workspaceService.invoke("workspace-index", {
        command: "list-files",
        payload: { inside: folder },
      }),
    (folder, err) => reportError(`[Workspace Store] Could not list the files of "${folder}"`, err),
  );

  // The key is the JSON text of the query.
  const pathMatches = new LiveReads<FoundPaths>(
    async (query, { signal, publish }) => {
      let found: PathMatches = { matches: [], descriptors: [] };
      const all = await workspaceService.invoke(
        "workspace-index",
        { command: "find-paths", payload: JSON.parse(query) as PathQuery },
        signal,
        (more) => {
          found = joinMatches(found, more);
          publish({ ...found, complete: false });
        },
      );
      return { ...all, complete: true };
    },
    (query, err) => reportError(`[Workspace Store] Could not find the paths of ${query}`, err),
  );

  // The Projects, at any depth of a workspace: a Project decision counts a
  // Project below a workspace root like one that is a root.
  const projects = new LiveReads<ProjectDirDescriptor[]>(
    async () => await workspaceService.invoke("workspace-index", { command: "get-projects" }),
    (_key, err) => reportError("[Workspace Store] Could not read the Projects", err),
  );
  const projectList = projects.acquire("projects");
  const projectDirectories = computed(() => projectList.value ?? []);

  function readAllAgain(): void {
    folderChildren.refresh();
    descriptors.refresh();
    filesInside.refresh();
    pathMatches.refresh();
    projects.refresh();
  }

  const removeListeners = [
    workspaceService.on("folders-changed", (folders) => {
      const changed = new Set(folders);
      folderChildren.refresh((folder) => changed.has(folder));
      descriptors.refresh((absPath) => changed.has(pathDirname(absPath)));
      filesInside.refresh((folder) => folders.some((path) => isAtOrInsideRoot(path, folder)));
      pathMatches.refresh();
    }),
    workspaceService.on("projects-changed", () => {
      projects.refresh();
    }),
    workspaceService.on("workspace-indexed", readAllAgain),
    workspaceService.onReconnect(readAllAgain),
  ];
  onScopeDispose(() => {
    for (const remove of removeListeners) {
      remove();
    }
  });

  // The open files and workspaces, in the order of the configuration
  const openPaths = computed(() => {
    const { openFiles, openWorkspaces } = configStore.config.app;
    return openFiles.concat(openWorkspaces);
  });

  const rootsByPath = useLiveValues(descriptors, () => openPaths.value);
  const rootDescriptors = computed(() =>
    openPaths.value
      .map((rootPath) => rootsByPath.value.get(rootPath))
      .filter((root): root is AnyDescriptor => root !== undefined && root !== null),
  );
  /** Whether it is known which of the open files and workspaces are on disk. */
  const rootsAreRead = computed(() =>
    openPaths.value.every((rootPath) => rootsByPath.value.get(rootPath) !== undefined),
  );

  return {
    // The store would unwrap the values of an object that is not raw.
    folderChildren: markRaw(folderChildren),
    descriptors: markRaw(descriptors),
    filesInside: markRaw(filesInside),
    pathMatches: markRaw(pathMatches),
    openPaths,
    rootDescriptors,
    rootsAreRead,
    projectDirectories,
  };
});

/** The children of each folder that a getter names, once they are read. */
export function useFolderChildren(
  folders: () => Iterable<string>,
): ComputedRef<ReadonlyMap<string, readonly AnyDescriptor[]>> {
  return useLiveValues(useWorkspaceStore().folderChildren, folders);
}

/** The Markdown and code files below a folder, at any depth; none without a folder. */
export function useFilesInside(
  folder: () => string | undefined,
): ComputedRef<readonly ListedFile[]> {
  const values = useLiveValues(useWorkspaceStore().filesInside, () => {
    const wanted = folder();
    return wanted === undefined ? [] : [wanted];
  });
  return computed(() => [...values.value.values()].flat());
}

/** The descriptor of a path: undefined until it is read, null when it is not on disk. */
export function useDescriptor(
  path: () => string | undefined,
): ComputedRef<AnyDescriptor | null | undefined> {
  const values = useLiveValues(useWorkspaceStore().descriptors, () => {
    const wanted = path();
    return wanted === undefined ? [] : [wanted];
  });
  return computed(() => values.value.get(path() ?? ""));
}

/**
 * The listed paths that match a query, as far as they are known, or undefined
 * without a query. The matches of the last query stay until the index
 * answers the next one.
 */
export function usePathMatches(
  query: () => PathQuery | undefined,
): Readonly<ShallowRef<FoundPaths | undefined>> {
  const key = computed(() => {
    const wanted = query();
    return wanted === undefined ? undefined : JSON.stringify(wanted);
  });
  const values = useLiveValues(useWorkspaceStore().pathMatches, () =>
    key.value === undefined ? [] : [key.value],
  );
  const matches = shallowRef<FoundPaths>();
  watch(
    [key, values],
    ([wanted, read]) => {
      matches.value =
        wanted === undefined
          ? undefined
          : (read.get(wanted) ??
            matches.value ?? { matches: [], descriptors: [], complete: false });
    },
    { immediate: true, flush: "sync" },
  );
  return matches;
}

/** The descriptor of each path that a getter names, once it is read. A path that is not on disk has none. */
export function useDescriptors(
  paths: () => Iterable<string>,
): ComputedRef<ReadonlyMap<string, AnyDescriptor>> {
  const values = useLiveValues(useWorkspaceStore().descriptors, paths);
  return computed(
    () =>
      new Map(
        [...values.value].filter((entry): entry is [string, AnyDescriptor] => entry[1] !== null),
      ),
  );
}
