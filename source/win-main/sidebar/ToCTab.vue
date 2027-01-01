<template>
  <div ref="entries" class="outline-entries">
    <div
      v-for="(entry, idx) of tableOfContents"
      v-bind:key="idx"
      v-bind:data-line="entry.line"
      v-bind:class="{
        'chrome-row': true,
        'toc-entry-container': true,
        ['toc-heading-' + entry.level]: true,
        'chrome-row-active': idx === activeEntry
      }"
      v-bind:style="{ 'padding-left': `calc(${entry.level - 1} * var(--chrome-indent) + var(--chrome-inset))` }"
      v-bind:title="entry.text"
      draggable="true"
      v-on:click="emit('jump-to-line', entry.line)"
      v-on:dragstart="startDragging"
      v-on:dragover="dragOver"
      v-on:drop="drop"
    >
      <span v-if="entry.renderedLevel !== ''" class="chrome-row-detail toc-level">
        {{ entry.renderedLevel }}
      </span>
      <span
        v-bind:class="{ 'chrome-row-label': true, 'toc-entry': true, 'toc-entry-active': idx === activeEntry }"
        v-bind:data-line="entry.line"
      >
        <!-- eslint-disable-next-line vue/no-v-html NOTE we can only disable this error here since the entries are run through DOMPurify. -->
        <span v-html="tocEntryHTML[idx]"></span>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ToCTab
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The Outline module's body: the active document's headings
 *                  as numbered rows, one indent per heading level, with
 *                  click-to-jump and drag-to-move-section. The module header
 *                  carries the label; this body renders entries only.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { documentCitationDatabase } from "@common/util/document-citation-database";
import { reportError } from "@common/util/error-reporting";
import { mathJaxToHTML } from "@common/util/mathtex-to-html";
import { citationsOf } from "@common/util/rendered-citations";
import { md2html } from "@dzack/pandoc-editor/markdown-utils/index";
import {
  CITEPROC_MAIN_DB,
  type CitationDatabase,
} from "@dzack/pandoc-editor/references/citation-database";
import { unrenderedPreviewHtml } from "@dzack/pandoc-editor/util/unrendered-preview";
import { useConfigStore, useDocumentTreeStore, useWindowStateStore } from "source/pinia";
import { computed, onMounted, ref, shallowRef, watch } from "vue";

const windowStateStore = useWindowStateStore();
const documentTreeStore = useDocumentTreeStore();
const configStore = useConfigStore();

const emit = defineEmits<{
  (e: "move-section", data: { from: number; to: number }): void;
  (e: "jump-to-line", line: number): void;
}>();

// The heading text renders with the citation database of the active
// document (#198). A shallow ref: IPC cannot clone the proxy of a deep one.
const library = shallowRef<CitationDatabase>(CITEPROC_MAIN_DB);

const tableOfContents = computed(() => windowStateStore.tableOfContents);
const tocEntryHTML = ref<string[]>([]);

// An edit of the text between the headings changes only their lines.
watch(
  () =>
    JSON.stringify(
      tableOfContents.value?.map(({ text, texDefinitions }) => [text, texDefinitions]),
    ),
  updateToCHTML,
);
onMounted(updateToCHTML);

const activeFile = computed(() => documentTreeStore.lastLeafActiveFile);

watch(
  activeFile,
  (newValue) => {
    const documentPath = newValue?.path;
    if (documentPath === undefined) {
      library.value = CITEPROC_MAIN_DB;
      updateToCHTML();
      return;
    }
    documentCitationDatabase(documentPath).then(
      (database) => {
        // A later document may be active by now.
        if (activeFile.value?.path !== documentPath) {
          return;
        }
        library.value = database;
        updateToCHTML();
      },
      // The dispatcher showed the failure of the command.
      (err: Error) => reportError(err),
    );
  },
  { immediate: true },
);

/** The entry of the section that holds the cursor; -1 above the first one. */
const activeEntry = computed(() => {
  const line = windowStateStore.activeDocumentInfo?.cursor.line;
  return line === undefined
    ? -1
    : (tableOfContents.value?.findLastIndex((entry) => entry.line <= line) ?? -1);
});

const entries = ref<HTMLElement>();

// The outline follows the cursor from section to section and from document to
// document, as the outline of VS Code does with "Follow Cursor": an entry out
// of view comes to the middle. A scroll by the author stays until then.
watch(
  [activeEntry, () => activeFile.value?.path, entries],
  ([index]) => {
    const list = entries.value;
    if (list === undefined) {
      return;
    }
    const entry = index === -1 ? undefined : list.children[index];
    if (entry === undefined) {
      list.scrollTop = 0;
      return;
    }
    const seen = list.getBoundingClientRect();
    const box = entry.getBoundingClientRect();
    if (box.top < seen.top || box.bottom > seen.bottom) {
      list.scrollTop += box.top - seen.top - (seen.height - box.height) / 2;
    }
  },
  { flush: "post" },
);

/**
 * Converts the ToC entries's texts to (safe) HTML.
 */
function updateToCHTML() {
  if (tableOfContents.value === undefined) {
    return;
  }

  // Each entry renders on its own: a heading that cannot render shows its
  // source and the cause, and the other entries render.
  const promises = tableOfContents.value.map(
    async (entry) =>
      await md2html(entry.text, {
        onCitation: citationsOf(library.value),
        mathToHTML: mathJaxToHTML,
        texCommands: { usedBy: () => entry.texDefinitions ?? "" },
        zknLinkFormat: configStore.config.zkn.linkFormat,
      }).then(
        (html) => html,
        (failure: Error) => {
          reportError("Could not render the heading of the outline", failure);
          return unrenderedPreviewHtml(entry.text, failure, trans);
        },
      ),
  );

  void Promise.all(promises).then((values) => {
    tocEntryHTML.value = values;
  });
}

function startDragging(event: DragEvent): void {
  if (event.currentTarget === null) {
    return;
  }
  const fromLine = (event.currentTarget as HTMLElement).dataset.line;
  if (fromLine !== undefined) {
    event.dataTransfer?.setData("x-zettlr/toc-drag", fromLine);
  }
}

function dragOver(event: DragEvent): void {
  const elem = document.querySelectorAll(".toc-entry-container");
  elem.forEach((e) => e.classList.remove("toc-drop-effect"));
  const container = event.currentTarget as HTMLElement;
  container.classList.add("toc-drop-effect");
}

function drop(event: DragEvent): void {
  if (event.currentTarget === null || event.dataTransfer === null) {
    return;
  }

  const container = event.currentTarget as HTMLElement;
  container.classList.remove("toc-drop-effect");

  if (container.dataset.line === undefined) {
    return;
  }

  const fromLine = parseInt(event.dataTransfer.getData("x-zettlr/toc-drag"), 10);
  const toLine = parseInt(container.dataset.line, 10);
  if (Number.isNaN(fromLine) || fromLine === toLine) {
    return;
  }

  const actualToLine = findEndOfEntry(toLine);
  if (actualToLine === undefined) {
    console.warn("Could not move section: Could not find correct target line");
    return;
  }

  emit("move-section", { from: fromLine, to: actualToLine });
}

function findEndOfEntry(originalToLine: number): number | undefined {
  if (tableOfContents.value == null) {
    return;
  }

  const idx = tableOfContents.value.findIndex((elem) => elem.line === originalToLine);

  if (idx < 0) {
    return;
  }

  if (idx === tableOfContents.value.length - 1) {
    return -1;
  } else {
    return tableOfContents.value[idx + 1].line;
  }
}
</script>

<style lang="less">
.outline-entries {
  height: 100%;
  overflow-y: auto;
  padding: 4px 0;
}

// The numbered heading rows; a dragged entry marks its drop target below it.
.toc-entry-container {
  border-bottom: 2px solid transparent;

  .toc-level {
    flex: 0 0 auto;
    font-variant-numeric: tabular-nums;
  }

  &.toc-drop-effect {
    border-bottom-color: var(--chrome-row-accent);
  }
}
</style>
