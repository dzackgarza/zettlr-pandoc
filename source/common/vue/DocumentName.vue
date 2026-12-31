<template>
  <span class="document-name">
    <span
      :class="label.fileNameIs === 'name' ? 'document-file-name' : 'document-title'"
    >{{ label.name }}</span>
    <span
      v-if="label.addition !== undefined"
      class="document-name-addition"
      :class="label.fileNameIs === 'addition' ? 'document-file-name' : 'document-title'"
    >{{ label.addition }}</span>
  </span>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentName
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The label of a document on one line, as VS Code shows the
 *                  label and the description of a resource: the name, and
 *                  beside it, muted, the file name or the title. When the
 *                  line is too short, the title is cut and the file name
 *                  stays readable. Every list of documents uses it, so a
 *                  document has one name in the app.
 *
 * END HEADER
 */

import type { DocumentLabel } from "@common/util/document-title";

defineProps<{ label: DocumentLabel }>();
</script>

<style lang="less">
.document-name {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  overflow: hidden;

  .document-file-name,
  .document-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  // The file name is cut only when it does not fit by itself.
  .document-file-name { flex: 0 1 auto; }
  .document-title { flex: 0 10000 auto; }
  // A title before a long file name keeps a few letters.
  .document-title:not(:last-child) { min-width: 3em; }

  .document-name-addition {
    font-size: 0.9em;
    opacity: 0.65;
  }
}
</style>
