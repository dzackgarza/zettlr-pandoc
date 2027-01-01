<template>
  <div
    ref="entries"
    class="outline-entries"
    v-on:dragover="dragOver"
    v-on:dragleave="dragLeave"
    v-on:drop="drop"
  >
    <div
      v-for="(entry, idx) of tableOfContents"
      v-bind:key="idx"
      v-bind:data-line="entry.line"
      v-bind:class="{
        'chrome-row': true,
        'toc-entry-container': true,
        ['toc-heading-' + entry.level]: true,
        'chrome-row-active': idx === activeEntry,
        'toc-drop-above': idx === 0 && landing === 0,
        'toc-drop-below': idx + 1 === landing
      }"
      v-bind:style="{ 'padding-left': `calc(${entry.level - 1} * var(--chrome-indent) + var(--chrome-inset))` }"
      v-bind:title="entry.text"
      draggable="true"
      v-on:click="emit('jump-to-line', entry.line)"
      v-on:dragstart="startDragging($event, idx)"
      v-on:dragend="endDragging"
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
import {
  type SectionMove,
  sameHeading,
  sectionLanding,
} from "@common/modules/markdown-editor/commands/move-section";
import type { ToCEntry } from "@common/modules/markdown-editor/util/table-of-contents";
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
  (e: "move-section", move: SectionMove): void;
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

/** The heading whose section the author drags, in the table that showed it then. */
let dragged: { toc: readonly ToCEntry[]; section: number } | undefined;
/** The entry that comes after the section when the author drops it now; the line is above it. */
const landing = ref<number>();

function startDragging(event: DragEvent, section: number): void {
  const toc = tableOfContents.value ?? [];
  event.dataTransfer?.setData("x-zettlr/toc-drag", String(toc[section].line));
  dragged = { toc, section };
}

function endDragging(): void {
  dragged = undefined;
  landing.value = undefined;
}

/**
 * Where the section lands for a place of the pointer. The top quarter of a row
 * is the place before its section, as that of a row in a list of VS Code
 * (`ListViewTargetSector`), and the rest stands for the section itself.
 */
function landingAt(event: DragEvent): SectionMove | undefined {
  const toc = tableOfContents.value ?? [];
  // The outline can change under the drag, after an edit just before it.
  const section = dragged === undefined ? -1 : sameHeading(dragged.toc, dragged.section, toc);
  const rows = [...(entries.value?.children ?? [])].map((row) => row.getBoundingClientRect());
  if (section === -1 || rows.length !== toc.length) {
    return undefined;
  }
  const found = rows.findIndex(({ bottom }) => event.clientY < bottom);
  const under = found === -1 ? toc.length : found; // The space below the last entry
  const row = rows[under];
  const before = row === undefined || event.clientY < row.top + row.height / 4;
  const index = sectionLanding(toc, section, under, before);
  return index === undefined ? undefined : { toc, section, landing: index };
}

function dragOver(event: DragEvent): void {
  if (dragged === undefined || event.dataTransfer === null) {
    return;
  }
  landing.value = landingAt(event)?.landing;
  event.preventDefault();
  event.dataTransfer.dropEffect = landing.value === undefined ? "none" : "move";
}

function dragLeave(event: DragEvent): void {
  const { relatedTarget } = event;
  if (!(relatedTarget instanceof Node && entries.value?.contains(relatedTarget) === true)) {
    landing.value = undefined;
  }
}

function drop(event: DragEvent): void {
  if (dragged === undefined) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const move = landingAt(event);
  if (move !== undefined) {
    emit("move-section", move);
  }
  endDragging();
}
</script>

<style lang="less">
.outline-entries {
  height: 100%;
  overflow-y: auto;
  padding: 4px 0;
}

// The numbered heading rows; a line between them shows where a dragged section lands.
.toc-entry-container {
  border-bottom: 2px solid transparent;

  .toc-level {
    flex: 0 0 auto;
    font-variant-numeric: tabular-nums;
  }

  &.toc-drop-below {
    border-bottom-color: var(--chrome-row-accent);
  }

  &.toc-drop-above {
    box-shadow: inset 0 2px var(--chrome-row-accent);
  }
}
</style>
