/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Ignore rules store
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The ignore rules that the workspace index lists with, for
 *                  the window. The index owns the rules and does the filtering; a window
 *                  reads them to mark what a rule matches and to show the
 *                  rules for an edit.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { innermostRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { defineStore } from "pinia";
import {
  createIgnoreFilter,
  EVERY_FILE_TYPE,
  type IgnoreFilter,
  type IgnoreRuleSources,
} from "source/common/util/ignore-rules";
import { computed, ref, shallowRef, watch } from "vue";
import { useConfigStore } from "./config";

/**
 * The folder itself when the app lists it, else the nearest folder above it
 * that the app lists.
 */
function nearestListedDirectory(
  filter: IgnoreFilter,
  roots: Iterable<string>,
  dirPath: string,
): string {
  const root = innermostRoot(dirPath, roots);
  if (root === undefined) {
    return dirPath;
  }

  let listed = root;
  for (const segment of dirPath.slice(root.length + 1).split("/")) {
    const next = `${listed}/${segment}`;
    if (filter.hides(next, true)) {
      return listed;
    }
    listed = next;
  }
  return dirPath;
}

export const useIgnoreRulesStore = defineStore("ignore-rules", () => {
  const configStore = useConfigStore();
  const sources = shallowRef<IgnoreRuleSources>({
    globalRules: [],
    workspaceRules: new Map(),
    showIgnored: false,
    fileTypes: EVERY_FILE_TYPE,
  });
  const filter = computed(() => createIgnoreFilter(sources.value));
  /** True while the dialog that edits the rules is open. */
  const editing = ref(false);

  function readRules(): void {
    workspaceService
      .invoke("workspace-index", { command: "get-ignore-rules" })
      .then((current) => {
        sources.value = current;
      })
      .catch((err) => reportError("Could not fetch the ignore rules", err));
  }

  readRules();
  workspaceService.onReconnect(readRules);

  workspaceService.on("fsal-ignore-rules", (next) => {
    sources.value = next;
  });

  // A rule can hide the selected folder. The selection then moves to the
  // nearest folder that is still listed.
  watch(filter, () => {
    const selected = configStore.config.openDirectory;
    if (selected === null) {
      return;
    }
    const listed = nearestListedDirectory(
      filter.value,
      sources.value.workspaceRules.keys(),
      selected,
    );
    if (listed !== selected) {
      configStore.setConfigValue("openDirectory", listed);
    }
  });

  return { sources, filter, editing };
});
