<template>
  <WorkspaceEditPreviewDialog
    v-if="comparison !== undefined"
    :title="trans('Compare with the file on disk')"
    :description="trans('Red lines are in the file, green lines are in the editor.')"
    :documents="documents"
    @cancel="windowStateStore.diskComparison = undefined"
  >
    <template #actions>
      <button
        v-for="action in actions"
        :key="action.label"
        type="button"
        @click="choose(action)"
      >
        {{ action.label }}
      </button>
    </template>
  </WorkspaceEditPreviewDialog>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DiskComparisonDialog
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What differs between a document and the text that another
 *                  program wrote to its file, with the two ways to end the
 *                  difference, as the comparison of VS Code after a refused
 *                  save.
 *
 * END HEADER
 */

import { loadFromDiskAction, overwriteOnDiskAction } from "@common/util/disk-version-actions";
import type { ToastAction } from "@common/util/show-toast";
import WorkspaceEditPreviewDialog from "@common/vue/WorkspaceEditPreviewDialog.vue";
import {
  lineChanges,
  type WorkspaceEditDocumentPreview,
} from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { trans } from "source/common/i18n-renderer";
import { useDocumentCollaborationStore, useWindowStateStore } from "source/pinia";
import { computed } from "vue";

const windowStateStore = useWindowStateStore();
const collaborationStore = useDocumentCollaborationStore();

const comparison = computed(() => windowStateStore.diskComparison);

const documents = computed<WorkspaceEditDocumentPreview[]>(() =>
  comparison.value === undefined
    ? []
    : [
        {
          documentPath: comparison.value.filePath,
          changes: lineChanges(comparison.value.disk, comparison.value.editor),
        },
      ],
);

const actions = computed<ToastAction[]>(() => {
  if (comparison.value === undefined) {
    return [];
  }
  const { filePath } = comparison.value;
  // The review of a document decides first (DiskStateBar).
  return collaborationStore.sessionsByDocumentPath[filePath]?.review === undefined
    ? [loadFromDiskAction(filePath), overwriteOnDiskAction(filePath)]
    : [loadFromDiskAction(filePath)];
});

function choose(action: ToastAction): void {
  windowStateStore.diskComparison = undefined;
  action.onAction();
}
</script>
