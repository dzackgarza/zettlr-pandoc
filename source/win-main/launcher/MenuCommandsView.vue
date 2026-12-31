<template>
  <ComboboxRoot
    ref="combobox"
    class="launcher-view"
    v-bind:open="true"
    v-bind:ignore-filter="true"
    v-bind:reset-search-term-on-blur="false"
    v-bind:reset-search-term-on-select="false"
    model-value=""
    v-on:pointerleave="highlightFirstRow"
    @highlight="highlightedKey = $event ? String($event.value) : ''"
  >
    <div
      class="launcher-query-row"
      v-on:keydown.enter.capture="holdEnter"
      v-on:keydown.capture="noteMove"
    >
      <span
        v-if="props.breadcrumb.length > 0"
        class="launcher-breadcrumb"
      >{{ props.breadcrumb.join(' › ') }}</span>
      <ComboboxInput
        class="launcher-input"
        data-command-launcher-input
        v-bind:auto-focus="true"
        v-bind:model-value="props.query"
        v-bind:placeholder="props.placeholder"
        v-on:update:model-value="emit('update:query', $event)"
        v-on:keydown.backspace="onBackspace"
      ></ComboboxInput>
    </div>
    <ComboboxContent
      class="launcher-list"
      position="inline"
      v-on:escape-key-down="onEscape"
    >
      <ComboboxViewport class="launcher-viewport">
        <LauncherRow
          v-for="row in props.rows"
          v-bind:key="rowKey(row)"
          v-bind:value="rowKey(row)"
          v-bind:label="row.label"
          v-bind:breadcrumb="rowBreadcrumb(row)"
          v-bind:detail="row.kind === 'file' ? row.directory : undefined"
          v-bind:facts="row.kind === 'export-item' ? row.facts : undefined"
          :accelerator="
            row.kind === 'menu-leaf' || row.kind === 'registered-command'
              ? row.accelerator
              : undefined
          "
          v-bind:disabled="isDisabled(row)"
          v-bind:checked="row.kind === 'menu-leaf' ? row.checked : undefined"
          v-bind:data-row-kind="row.kind"
          v-bind:data-file-path="row.kind === 'file' ? row.path : undefined"
          v-bind:data-export-item="row.kind === 'export-item' ? row.item.id : undefined"
          v-bind:data-just-recipe="row.kind === 'just-recipe' ? row.name : undefined"
          v-bind:data-just-repository="row.kind === 'just-unlisted' ? row.repoRoot : undefined"
          v-bind:title="row.kind === 'just-unlisted' ? row.cause : undefined"
          v-bind:data-preference-model="row.kind === 'preference' ? row.model : undefined"
          v-on:run="emit('run', row)"
        >
          <template v-if="row.kind === 'heading'">
            {{ row.line }}. {{ row.label }}
          </template>
          <template v-else-if="row.kind === 'file'">
            <DocumentName :label="row.documentLabel" />
          </template>
        </LauncherRow>
        <ComboboxEmpty class="launcher-empty">
          {{ props.emptyLabel }}
        </ComboboxEmpty>
        <div
          v-if="props.notice !== ''"
          class="launcher-notice"
          data-launcher-notice
        >
          {{ props.notice }}
        </div>
      </ComboboxViewport>
    </ComboboxContent>
  </ComboboxRoot>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        MenuCommandsView
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The launcher's command list: one combobox over the rows
 *                  the launcher computed for the current view and query.
 *                  reka-ui owns Arrow, Home, End, Enter and the highlight;
 *                  the one key this view owns is Backspace on an empty
 *                  query, which goes up one level.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import DocumentName from "@common/vue/DocumentName.vue";
import {
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxRoot,
  ComboboxViewport,
} from "reka-ui";
import { nextTick, ref, watch } from "vue";
import { useHeldEnter } from "./held-enter";
import LauncherRow from "./LauncherRow.vue";
import { type LauncherRow as LauncherRowModel, rowKey } from "./launcher-rows";

const props = defineProps<{
  rows: readonly LauncherRowModel[];
  query: string;
  /** The labels of the groups above the current view, root first. */
  breadcrumb: readonly string[];
  /** What the author can type here. */
  placeholder: string;
  /** What the list says without a row. */
  emptyLabel: string;
  /** A line below the rows, or no text. */
  notice: string;
  /** Whether the rows do not answer the query yet. */
  answering: boolean;
}>();

const emit = defineEmits<{
  (e: "update:query", query: string): void;
  (e: "run", row: LauncherRowModel): void;
  (e: "back"): void;
  (e: "close"): void;
}>();

interface ComboboxHandle {
  highlightFirstItem: () => void;
}

const combobox = ref<ComboboxHandle | null>(null);

/**
 * A menu leaf reports its own enablement, and a repository without listed
 * recipes runs nothing; every other row is always runnable.
 */
function isDisabled(row: LauncherRowModel): boolean {
  if (row.kind === "just-unlisted") {
    return true;
  }
  return (row.kind === "menu-leaf" || row.kind === "menu-group") && !row.enabled;
}

/**
 * A row's breadcrumb shows only the groups below the current view: a group's
 * own rows carry none, and leaves listed at the root by a query show their
 * whole path.
 */
function rowBreadcrumb(row: LauncherRowModel): readonly string[] {
  if (row.kind === "just-recipe" || row.kind === "preference") {
    return row.breadcrumb;
  }
  if (row.kind === "menu-leaf" || row.kind === "menu-group") {
    return row.breadcrumb.slice(props.breadcrumb.length);
  }
  return [];
}

/**
 * Highlights the best match, so that Enter means "run the best match".
 * reka-ui's listbox clears its highlight on pointerleave, and Chromium fires
 * pointerleave when a shrinking list moves out from under a resting pointer,
 * so the highlight is restored there too, not only after ranking.
 */
function highlightFirstRow(): void {
  nextTick()
    .then(() => {
      combobox.value?.highlightFirstItem();
    })
    .catch((err) => reportError("[MenuCommandsView] Could not highlight the first row", err));
}

const highlightedKey = ref("");
/** Whether the author moved the highlight since the last change of the query. */
let moved = false;

function noteMove(event: KeyboardEvent): void {
  if (["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key)) {
    moved = true;
  }
}

watch(
  () => props.query,
  () => {
    moved = false;
  },
);

// Rows that come later leave the highlight on the row that the author chose.
watch(
  () => props.rows,
  (rows) => {
    if (!moved || !rows.some((row) => rowKey(row) === highlightedKey.value)) {
      highlightFirstRow();
    }
  },
  { immediate: true },
);

const holdEnter = useHeldEnter(
  () => props.answering,
  () => props.query,
  () => {
    const first = props.rows.at(0);
    if (first !== undefined && !isDisabled(first)) {
      emit("run", first);
    }
  },
);

function onBackspace(): void {
  if (props.query === "") {
    emit("back");
  }
}

function onEscape(event: Event): void {
  event.preventDefault();
  emit("close");
}
</script>
