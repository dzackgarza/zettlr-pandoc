/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useTagsStore
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The colours and descriptions that the author gave to tags.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { defineStore } from "pinia";
import type { ColoredTag } from "source/workspace-service/tags/ipc-contract";
import { ref } from "vue";

export const useTagsStore = defineStore("tags", () => {
  const coloredTags = ref<ColoredTag[]>([]);

  workspaceService.on("colored-tags-updated", (tags) => {
    coloredTags.value = tags;
  });

  function readTags(): void {
    workspaceService
      .invoke("workspace-tags", { command: "get-colored-tags" })
      .then((tags) => {
        coloredTags.value = tags;
      })
      .catch((err) => reportError(err));
  }
  readTags();
  workspaceService.onReconnect(readTags);

  return { coloredTags };
});
