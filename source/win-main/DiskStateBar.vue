<template>
  <div
    v-if="message !== undefined"
    class="disk-state-bar self-painted-controls"
    role="status"
    :data-disk-state="diskState"
  >
    <span class="message">{{ message }}</span>
    <span class="actions">
      <button
        v-for="action in actions"
        :key="action.label"
        type="button"
        @mousedown.prevent
        @click="action.onAction()"
      >
        {{ action.label }}
      </button>
    </span>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DiskStateBar
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The bar over a document whose file another program
 *                  changed or removed. Like the message of Kate and of
 *                  GNOME Text Editor, it stays until the file and the
 *                  document agree again, and it has the actions that make
 *                  them agree. A press on one leaves the keyboard in the
 *                  document.
 *
 * END HEADER
 */

import {
  compareWithDiskAction,
  loadFromDiskAction,
  overwriteOnDiskAction,
} from "@common/util/disk-version-actions";
import { saveCopyAction, showReviewAction } from "@common/util/save-refusal-action";
import type { ToastAction } from "@common/util/show-toast";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { trans } from "source/common/i18n-renderer";
import { useDocumentCollaborationStore, useDocumentTreeStore } from "source/pinia";
import { computed } from "vue";

const props = defineProps<{ filePath: string }>();

const documentTreeStore = useDocumentTreeStore();
const collaborationStore = useDocumentCollaborationStore();

const diskState = computed(() => documentTreeStore.diskStates[props.filePath]);
/** A save compares the file with the review, so the author decides on the review first. */
const hasReview = computed(
  () => collaborationStore.sessionsByDocumentPath[props.filePath]?.review !== undefined,
);

const message = computed<string | undefined>(() => {
  const name = pathBasename(props.filePath);
  if (diskState.value === "changed") {
    return hasReview.value
      ? trans(
          "Another program changed %s, and the review of the document is frozen. The editor keeps its text; a save waits until you reapply or discard the review.",
          name,
        )
      : trans("Another program changed %s. The editor keeps its text.", name);
  }
  if (diskState.value === "removed") {
    return hasReview.value
      ? trans(
          "Another program removed or renamed %s. The editor keeps its text; a save compares the file with the review, so it waits until the file is there.",
          name,
        )
      : trans(
          "Another program removed or renamed %s. The editor keeps its text, and a save writes the file again.",
          name,
        );
  }
  return undefined;
});

const actions = computed<ToastAction[]>(() => {
  if (diskState.value === "removed") {
    return hasReview.value ? [saveCopyAction(props.filePath)] : [];
  }
  return hasReview.value
    ? [
        compareWithDiskAction(props.filePath),
        loadFromDiskAction(props.filePath),
        showReviewAction(),
        saveCopyAction(props.filePath),
      ]
    : [
        compareWithDiskAction(props.filePath),
        overwriteOnDiskAction(props.filePath),
        loadFromDiskAction(props.filePath),
      ];
});
</script>

<style lang="less">
.disk-state-bar {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  align-items: center;
  padding: 6px 12px;
  color: #4a3410;
  background: #fbeed3;
  border-bottom: 1px solid #e2c684;
  font: 13px/1.4 system-ui, sans-serif;

  .message {
    flex: 1 1 20em;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  button {
    padding: 3px 10px;
    color: inherit;
    background: transparent;
    border: 1px solid currentColor;
    border-radius: 6px;
    font: inherit;
    cursor: pointer;

    &:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
  }
}

body.dark .disk-state-bar {
  color: #f4e2bb;
  background: #453719;
  border-bottom-color: #6d5828;
}
</style>
