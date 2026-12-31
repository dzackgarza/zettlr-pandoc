/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useWorkspaceStore
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This store manages all loaded files and folders including
 *                  their descriptors.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { isAtOrInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { defineStore } from "pinia";
import type {
  AnyDescriptor,
  FSALEventPayload,
  ProjectDirDescriptor,
} from "source/types/common/fsal";
import { computed, onScopeDispose, type Ref, ref, shallowRef, triggerRef, watch } from "vue";
import { useConfigStore } from "./config";

/**
 * Reads in an entire (workspace) path into a 1d array of absolute file paths.
 *
 * @param   {string}             absPath  The path to read
 *
 * @return  {Promise<string>[]}           A list of everything recursively within the path.
 */
async function readPathRecursively(absPath: string): Promise<string[]> {
  return await workspaceService.invoke("workspace-index", {
    command: "read-path-recursively",
    payload: absPath,
  });
}

/**
 * Returns the descriptors of the paths that are on disk.
 *
 * @param   {string[]}                  absPaths  The absolute paths
 *
 * @return  {Promise<AnyDescriptor[]>}            Their descriptors.
 */
async function getDescriptorsFor(absPaths: string[]): Promise<AnyDescriptor[]> {
  return await workspaceService.invoke("workspace-index", {
    command: "get-descriptors",
    // De-proxy as necessary
    payload: absPaths.map((p) => p),
  });
}

// In order to avoid frequent updates of the workspaceMap on initial load, we
// retrieve the bulk immediately on load, and then only patch where necessary.
async function retrieveInitialUpdate(
  rootPaths: string[],
  workspaceMap: Ref<Map<string, string[]>>,
  descriptorMap: Ref<Map<string, AnyDescriptor>>,
) {
  const entries: Array<[string, string[]]> = [];
  const flatMap: string[] = [];
  for (const rootPath of rootPaths) {
    const response = await readPathRecursively(rootPath);
    entries.push([rootPath, response]);
    flatMap.push(...response);
  }

  // Now do one huge roundtrip to the service to fetch every descriptor at once.
  const descriptors = await getDescriptorsFor(flatMap);

  // Now we can set the stuff immediately
  workspaceMap.value = new Map(entries);
  descriptorMap.value = new Map(descriptors.map((descriptor) => [descriptor.path, descriptor]));
}

function isProjectDirectory(
  descriptor: AnyDescriptor | undefined,
): descriptor is ProjectDirDescriptor {
  return descriptor?.type === "directory" && descriptor.settings.project !== null;
}

export const useWorkspaceStore = defineStore("workspace", () => {
  // Dependent stores and watched variables
  const configStore = useConfigStore();

  // SECTION 1: WORKSPACES AND FILE DESCRIPTORS
  const openFiles = configStore.config.app.openFiles;
  const openWorkspaces = configStore.config.app.openWorkspaces;
  const openPaths = ref(openFiles.concat(openWorkspaces));

  const workspaceMap = ref<Map<string, string[]>>(new Map());
  const pathList = computed(() => [...workspaceMap.value.values()].flat());
  // The collection is reactive, but descriptor values are immutable snapshots
  // replaced wholesale on events of the index. Avoid recursively proxying every nested
  // descriptor in large workspaces.
  const descriptorMap = shallowRef(new Map<string, AnyDescriptor>());
  const rootDescriptors = shallowRef<AnyDescriptor[]>([]);
  // Every loaded directory that is a Project, at any depth of a workspace. A
  // Project decision reads this list, so a Project below a workspace root
  // counts like one that is a root. The list is replaced only when a Project
  // directory changed.
  const projectDirectories = shallowRef<ProjectDirDescriptor[]>([]);

  const isLoading = ref(true);

  function refreshRootDescriptors(): void {
    rootDescriptors.value = openPaths.value
      .filter((rootPath) => descriptorMap.value.has(rootPath))
      .map((rootPath) => descriptorMap.value.get(rootPath))
      .filter((root) => root !== undefined);
  }

  function refreshProjectDirectories(): void {
    projectDirectories.value = [...descriptorMap.value.values()].filter(isProjectDirectory);
  }

  function setDescriptors(descriptors: readonly AnyDescriptor[]): void {
    if (descriptors.length === 0) {
      return;
    }
    let rootsChanged = false;
    let projectsChanged = false;
    for (const descriptor of descriptors) {
      projectsChanged ||=
        isProjectDirectory(descriptor) ||
        isProjectDirectory(descriptorMap.value.get(descriptor.path));
      descriptorMap.value.set(descriptor.path, descriptor);
      rootsChanged ||= openPaths.value.includes(descriptor.path);
    }
    triggerRef(descriptorMap);
    if (rootsChanged) {
      refreshRootDescriptors();
    }
    if (projectsChanged) {
      refreshProjectDirectories();
    }
  }

  function deleteDescriptors(paths: readonly string[]): void {
    if (paths.length === 0) {
      return;
    }
    let rootsChanged = false;
    let projectsChanged = false;
    let changed = false;
    for (const path of paths) {
      projectsChanged ||= isProjectDirectory(descriptorMap.value.get(path));
      changed ||= descriptorMap.value.delete(path);
      rootsChanged ||= openPaths.value.includes(path);
    }
    if (changed) {
      triggerRef(descriptorMap);
    }
    if (rootsChanged) {
      refreshRootDescriptors();
    }
    if (projectsChanged) {
      refreshProjectDirectories();
    }
  }

  /** Reads the open paths and their descriptors at once. */
  async function retrieveAll(): Promise<void> {
    try {
      await retrieveInitialUpdate(openPaths.value, workspaceMap, descriptorMap);
      refreshRootDescriptors();
      refreshProjectDirectories();
    } catch (err) {
      reportError("[Workspace Store] Could not retrieve the set of loaded paths", err);
    }
  }

  let removeListeners: Array<() => void> = [];
  retrieveAll().finally(() => {
    isLoading.value = false;
    // Now we can set up the watchers. (We need to do this afterwards to not cause a hiccup)
    // Finally, listen to the events of the index and keep the descriptor map updated.
    removeListeners = [
      workspaceService.on("fsal-events", (events) => {
        applyEvents(events);
      }),
      workspaceService.onReconnect(() => {
        void retrieveAll();
      }),
    ];
  });
  onScopeDispose(() => {
    for (const remove of removeListeners) {
      remove();
    }
  });

  /**
   * Applies one batch of index events. Each workspace whose path list changed
   * and the descriptor map are published once for the batch.
   *
   * @param   {FSALEventPayload[]}  events  The events, in the order they happened
   */
  function applyEvents(events: FSALEventPayload[]): void {
    // The path lists of the workspaces that hold a path of the batch
    const pathSets = new Map<string, Set<string>>();
    const changedRoots = new Set<string>();
    // The last state of each path: its descriptor, or undefined once removed
    const lastState = new Map<string, AnyDescriptor | undefined>();

    for (const payload of events) {
      const eventPath = "path" in payload ? payload.path : payload.descriptor.path;
      lastState.set(eventPath, "path" in payload ? undefined : payload.descriptor);

      if (payload.event === "change") {
        continue;
      }

      for (const [root, paths] of workspaceMap.value) {
        if (!isAtOrInsideRoot(eventPath, root)) {
          continue;
        }

        let known = pathSets.get(root);
        if (known === undefined) {
          known = new Set(paths);
          pathSets.set(root, known);
        }

        if ("path" in payload) {
          if (known.delete(eventPath)) {
            changedRoots.add(root);
          }
        } else if (!known.has(eventPath)) {
          known.add(eventPath);
          changedRoots.add(root);
        }
      }
    }

    for (const [root, paths] of pathSets) {
      if (changedRoots.has(root)) {
        workspaceMap.value.set(root, [...paths]);
      }
    }

    const removed = [...lastState]
      .filter(([, descriptor]) => descriptor === undefined)
      .map(([path]) => path);
    deleteDescriptors(removed);
    setDescriptors([...lastState.values()].filter((descriptor) => descriptor !== undefined));
  }

  // Update the loaded workspaces as soon as the openPaths property changes.
  configStore.$subscribe((_mutation, state) => {
    const openFiles = state.config.app.openFiles;
    const openWorkspaces = state.config.app.openWorkspaces;
    openPaths.value = openFiles.concat(openWorkspaces);
  });

  watch(openPaths, async (value) => {
    // Whenever openPaths changes, also update the rootDescriptors to reflect a
    // potentially changed sorting.
    refreshRootDescriptors();

    // Retrieve all new paths to load.
    const pathsToLoad: string[] = [];
    for (const newPath of value) {
      if (!workspaceMap.value.has(newPath)) {
        pathsToLoad.push(newPath);
      }
    }

    // Fetch the new paths.
    for (const rootPath of pathsToLoad) {
      try {
        const response = await readPathRecursively(rootPath);
        workspaceMap.value.set(rootPath, response);
      } catch (err) {
        reportError(`[Workspace Store] Could not retrieve path: "${rootPath}"`, err);
      }
    }

    // Unload any path no longer part of the open paths.
    for (const existingPath of workspaceMap.value.keys()) {
      if (!value.includes(existingPath)) {
        workspaceMap.value.delete(existingPath);
      }
    }
  });

  // Keep the descriptor map up to date
  watch(
    workspaceMap,
    (value) => {
      if (isLoading.value) {
        return; // The loader will update the descriptorMap once with a huge chunk of updates.
      }

      const descriptorsToFetch: string[] = [];
      const flatMap: Set<string> = new Set();

      for (const contents of value.values()) {
        for (const absPath of contents) {
          flatMap.add(absPath);
          if (!descriptorMap.value.has(absPath)) {
            descriptorsToFetch.push(absPath);
          }
        }
      }

      // First, start loading new descriptors
      if (descriptorsToFetch.length > 0) {
        getDescriptorsFor(descriptorsToFetch)
          .then((descriptors) => {
            setDescriptors(descriptors);
          })
          .catch((err) => reportError("Could not fetch new descriptors!", err));
      }

      // Second, drop descriptors no longer loaded in one reactive publication.
      const descriptorsToDelete: string[] = [];
      for (const existingDescriptor of descriptorMap.value.keys()) {
        if (!flatMap.has(existingDescriptor)) {
          descriptorsToDelete.push(existingDescriptor);
        }
      }
      deleteDescriptors(descriptorsToDelete);
    },
    { deep: true },
  );

  return { workspaceMap, pathList, descriptorMap, rootDescriptors, projectDirectories };
});
