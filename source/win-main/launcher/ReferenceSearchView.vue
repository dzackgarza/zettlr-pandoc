<template>
  <ComboboxRoot
    ref="combobox"
    class="launcher-view reference-search-view"
    v-bind:open="true"
    v-bind:ignore-filter="true"
    v-bind:reset-search-term-on-blur="false"
    v-bind:reset-search-term-on-select="false"
    model-value=""
    :data-search-mode="mode"
    :aria-label="breadcrumbLabel"
    v-on:pointerleave="highlightFirstRow"
    @highlight="highlightedKey = $event ? String($event.value) : ''"
  >
    <div
      class="launcher-query-row"
      v-on:keydown.enter.capture="holdEnter"
      v-on:keydown.capture="noteMove"
    >
      <span class="launcher-breadcrumb">{{ breadcrumbLabel }}</span>
      <ComboboxInput
        class="launcher-input"
        data-command-launcher-input
        v-bind:auto-focus="true"
        v-bind:model-value="query"
        :placeholder="props.browse ? trans('Find a document block…') : trans('Search references…')"
        :aria-label="props.browse ? trans('Document block search') : trans('Reference search')"
        v-on:update:model-value="query = $event"
        v-on:keydown.backspace="onBackspace"
      ></ComboboxInput>
      <button
        v-if="!props.browse"
        class="reference-search-help"
        data-open-help
        type="button"
        v-bind:title="trans('Pandoc quick reference')"
        v-bind:aria-label="trans('Open the Pandoc quick reference')"
        v-on:click="emit('open-help')"
      >
        ?
      </button>
    </div>
    <ComboboxContent
      class="launcher-list"
      position="inline"
      v-on:escape-key-down="onEscape"
    >
      <ComboboxViewport class="launcher-viewport">
        <template v-if="mode === 'citing-locations'">
          <LauncherRow
            v-for="occurrence in citingLocations"
            v-bind:key="occurrenceKey(occurrence)"
            v-bind:value="occurrenceKey(occurrence)"
            v-bind:label="occurrence.clusterRaw"
            class="reference-row"
            v-bind:data-occurrence-path="occurrence.documentPath"
            v-bind:data-occurrence-from="occurrence.range.from"
            v-on:run="emitOccurrenceJump(occurrence)"
          >
            <span class="key">{{ occurrence.clusterRaw }}</span>
            <span class="path">{{ occurrence.documentPath }}</span>
          </LauncherRow>
          <ComboboxEmpty class="launcher-empty">
            {{ emptyLabel }}
          </ComboboxEmpty>
        </template>
        <template v-else>
          <LauncherRow
            v-for="{ definition, projectStatus } in markedMatches"
            :key="rowKey(definition)"
            :value="rowKey(definition)"
            v-bind:label="definition.key"
            class="reference-row"
            v-bind:data-reference-key="definition.key"
            v-bind:data-reference-path="definition.documentPath"
            v-bind:data-project-status="projectStatus"
            v-on:run="emitJump(definition)"
          >
            <span class="type-title">
              {{ typeAndTitle(definition) }}
              <span
                v-if="projectStatus !== undefined"
                class="project-marker"
              >{{ projectStatusDisplayName(projectStatus) }}</span>
            </span>
            <span class="key">{{ definition.key }}</span>
            <span class="path">{{ definition.documentPath }}</span>
          </LauncherRow>
          <ComboboxEmpty class="launcher-empty">
            {{ emptyLabel }}
          </ComboboxEmpty>
        </template>
      </ComboboxViewport>
    </ComboboxContent>
    <div
      v-if="notice !== ''"
      class="launcher-notice"
      data-launcher-notice
    >
      {{ notice }}
    </div>
    <div
      v-if="props.browse && activeDefinition !== null"
      class="document-block-preview"
      data-document-block-preview
    >
      <div class="document-block-preview-heading">
        {{ typeAndTitle(activeDefinition) }}
      </div>
      <div
        ref="previewElement"
        class="document-block-preview-body"
        data-reference-excerpt
      />
      <div class="document-block-preview-path">
        {{ activeDefinition.documentPath }}
      </div>
    </div>
  </ComboboxRoot>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReferenceSearchView
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The workspace reference search as one view of the
 *                  command launcher (issue #1 Phase 3b; contract locked by
 *                  test/reference-search-overlay.spec.ts). Shows the
 *                  definitions that the language server finds for the typed
 *                  text, and emits a 'jump' intent ({ key, documentPath,
 *                  range }) for the selected definition on Enter or click.
 *
 *                  Keyed reverse lookup (issue #1 Phase 8): a definition's
 *                  `N references` count badge relays
 *                  openReferenceSearchEffect.of({ key }) up to App.vue,
 *                  which opens the launcher on this view with initialRequest
 *                  set. The view then opens in 'citing-locations' mode (the
 *                  root carries data-search-mode), pre-populates the query
 *                  with the key, and asks for that key's workspace
 *                  OCCURRENCES in document order, where Enter/click emits the jump
 *                  intent for the occurrence's own range, never the
 *                  definition's.
 *
 *                  The rows are launcher rows: reka-ui's combobox owns the
 *                  highlight, Arrow, Home, End and Enter; this view owns
 *                  Backspace on an empty query (one level up) and nothing
 *                  else on the keyboard.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import {
  type DefinitionMatches,
  type DefinitionQuery,
  isCurrentProjectDefinition,
  type ListedDefinition,
} from "@common/language-server/document-references";
import type { ReferenceSearchRequest } from "@common/modules/markdown-editor/plugins/reference-search-effect";
import { renderReferencePreview } from "@common/modules/markdown-editor/util/reference-preview";
import { DefinitionSearch } from "@common/util/definition-search";
import { projectStatusDisplayName } from "@dzack/pandoc-editor/references/project-reference-status";
import {
  type ReferenceDefinition,
  type ReferenceOccurrence,
  referenceFamilyDisplayName,
} from "@dzack/pandoc-editor/references/types";
import {
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxRoot,
  ComboboxViewport,
} from "reka-ui";
import { useConfigStore } from "source/pinia";
import { computed, nextTick, ref, watch } from "vue";
// The emitted ReferenceJumpIntent contract lives in component-contracts.ts,
// where both vue-tsc and the type-aware linter can resolve it (issue #50).
import type { ReferenceJumpIntent } from "../component-contracts";
import { useHeldEnter } from "./held-enter";
import LauncherRow from "./LauncherRow.vue";
import { useRowHighlight } from "./row-highlight";
import { useTypedSearch } from "./typed-search";

const props = withDefaults(
  defineProps<{
    /** Finds the definitions that match a typed text, the best first. */
    search: (
      text: string,
      matches: DefinitionQuery["matches"],
      signal: AbortSignal,
      /** Takes the matches so far while files of the workspaces are being read. */
      onPart: (part: DefinitionMatches) => void,
    ) => Promise<DefinitionMatches>;
    /** Asks for the references to a key, in document order. */
    occurrencesOf: (
      key: string,
      signal: AbortSignal,
      onPart: (part: ReferenceOccurrence[]) => void,
    ) => Promise<ReferenceOccurrence[]>;
    /** The relayed request: null keeps the plain definition search */
    initialRequest?: ReferenceSearchRequest;
    browse?: boolean;
  }>(),
  {
    initialRequest: null,
    browse: false,
  },
);

const emit = defineEmits<{
  (e: "jump", intent: ReferenceJumpIntent): void;
  (e: "close"): void;
  (e: "back"): void;
  (e: "open-help"): void;
}>();

const combobox = ref<{ highlightFirstItem: () => void } | null>(null);
const configStore = useConfigStore();
const previewElement = ref<HTMLElement | null>(null);

function occurrenceKey({ documentPath, range }: ReferenceOccurrence): string {
  return `${documentPath}:${range.from}`;
}

function rowKey(definition: ReferenceDefinition): string {
  return `${definition.documentPath}:${definition.key}:${definition.range.from}`;
}

/** A keyed request opens the reverse lookup; null keeps definition search. */
const mode = computed<"browse" | "definitions" | "citing-locations">(() => {
  if (props.browse) {
    return "browse";
  }
  return props.initialRequest === null ? "definitions" : "citing-locations";
});

const breadcrumbLabel = computed(() =>
  mode.value === "citing-locations"
    ? trans("Reference uses")
    : props.browse
      ? trans("Browse document blocks")
      : trans("Search references"),
);

const query = ref<string>(props.initialRequest?.key ?? "");

const {
  answer: found,
  answering: searching,
  reading: searchReads,
} = useTypedSearch<DefinitionMatches>(
  () => (mode.value === "citing-locations" ? undefined : query.value),
  async (text, signal, onPart) =>
    await props.search(text, props.browse ? "block" : "label", signal, onPart),
  () => emit("back"),
);

/** The references to the queried key, in document order. */
const {
  answer: uses,
  answering: findingUses,
  reading: usesRead,
} = useTypedSearch<ReferenceOccurrence[]>(
  () => (mode.value === "citing-locations" ? query.value : undefined),
  async (key, signal, onPart) => await props.occurrencesOf(key, signal, onPart),
  () => emit("back"),
);

const answering = computed(() => searching.value || findingUses.value);
/** Whether files are still being read, so that the rows can lack some. */
const reading = computed(() => searchReads.value || usesRead.value);

/** Until the answer to the typed text comes, those of the last answer that match it. */
const matches = computed<ListedDefinition[]>(() => {
  const listed = found.value?.found.definitions ?? [];
  if (!searching.value) {
    return listed;
  }
  const search = new DefinitionSearch(listed.map(({ definition }) => definition));
  const matching = new Set(
    props.browse ? search.byBlock(query.value) : search.byLabel(query.value),
  );
  return listed.filter(({ definition }) => matching.has(definition));
});
const citingLocations = computed<ReferenceOccurrence[]>(
  () => uses.value?.found.filter(({ key }) => key === query.value) ?? [],
);

const { highlightedKey, noteMove, highlightFirstRow } = useRowHighlight(
  combobox,
  () => query.value,
  () =>
    mode.value === "citing-locations"
      ? citingLocations.value.map(occurrenceKey)
      : matches.value.map(({ definition }) => rowKey(definition)),
);

const emptyLabel = computed(() => {
  if (answering.value) {
    return trans("Loading…");
  }
  if (reading.value) {
    return trans("Files are still being read. Nothing matches so far.");
  }
  if (mode.value === "citing-locations") {
    return trans("No uses of this reference were found");
  }
  return props.browse ? trans("No matching document blocks") : trans("No matching references");
});

/** Says that more definitions match than the list shows, or can match. */
const notice = computed(() => {
  const { definitions, total } = found.value?.found ?? { definitions: [], total: 0 };
  if (found.value?.reading === true || uses.value?.reading === true) {
    return definitions.length + citingLocations.value.length === 0
      ? ""
      : trans("Files are still being read, so more can match.");
  }
  if (definitions.length === total) {
    return "";
  }
  return props.browse
    ? trans(
        "%s of %s document blocks. Type a word of a block to find the others.",
        definitions.length,
        total,
      )
    : trans(
        "%s of %s references. Type a part of a label to find the others.",
        definitions.length,
        total,
      );
});

/**
 * The matches with the Project status that their row shows (review A3,
 * US-16): a definition of the current Project shows none.
 */
const markedMatches = computed(() =>
  matches.value.map((listed) => ({
    definition: listed.definition,
    projectStatus: isCurrentProjectDefinition(listed) ? undefined : listed.projectStatus,
  })),
);

const activeDefinition = computed(() => {
  const highlighted = matches.value.find(
    ({ definition }) => rowKey(definition) === highlightedKey.value,
  );
  return (highlighted ?? matches.value.at(0))?.definition ?? null;
});

watch(
  activeDefinition,
  (definition) => {
    if (!props.browse || definition === null) {
      return;
    }
    void nextTick().then(() => {
      if (previewElement.value !== null) {
        renderReferencePreview(previewElement.value, definition, configStore.config.zkn.linkFormat);
      }
    });
  },
  { immediate: true },
);

/**
 * Returns the row headline: `Type — title`, or just the type when nothing
 * was authored as a title. The type comes from the shared family-display
 * authority (referenceFamilyDisplayName), never from a label table local to
 * this view: a family added to the reference registry must reach this row
 * with its display name, not as an undefined lookup.
 *
 * @param   {ReferenceDefinition}  definition  The definition
 *
 * @return  {string}                           The row headline
 */
function typeAndTitle(definition: ReferenceDefinition): string {
  const type = referenceFamilyDisplayName(definition.family);
  return definition.title === undefined ? type : `${type} — ${definition.title}`;
}

/**
 * Emits the jump intent for a definition as a plain (non-reactive) object.
 *
 * @param   {ReferenceDefinition}  definition  The chosen definition
 */
function emitJump(definition: ReferenceDefinition): void {
  emit("jump", {
    key: definition.key,
    documentPath: definition.documentPath,
    range: { from: definition.range.from, to: definition.range.to },
  });
}

/**
 * Emits the jump intent for a citing location: the occurrence's own authored
 * range — reverse lookup navigates to usages, never to the definition.
 *
 * @param   {ReferenceOccurrence}  occurrence  The chosen citing location
 */
function emitOccurrenceJump(occurrence: ReferenceOccurrence): void {
  emit("jump", {
    key: occurrence.key,
    documentPath: occurrence.documentPath,
    range: { from: occurrence.range.from, to: occurrence.range.to },
  });
}

const holdEnter = useHeldEnter(
  {
    answering: () => answering.value,
    reading: () => reading.value,
    hasRows: () => matches.value.length + citingLocations.value.length > 0,
  },
  () => query.value,
  () => {
    if (mode.value === "citing-locations") {
      const first = citingLocations.value.at(0);
      if (first !== undefined) {
        emitOccurrenceJump(first);
      }
      return;
    }
    const first = matches.value.at(0);
    if (first !== undefined) {
      emitJump(first.definition);
    }
  },
);

function onBackspace(): void {
  if (query.value === "") {
    emit("back");
  }
}

function onEscape(event: Event): void {
  event.preventDefault();
  emit("close");
}
</script>

<style lang="less">
.reference-search-view {
  // `body … button.…` outweighs the platform button rules in generic.css.
  body & button.reference-search-help {
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    width: 26px;
    height: 26px;
    padding: 0;
    color: var(--chrome-text-muted);
    background: transparent;
    border: 1px solid var(--chrome-border);
    border-radius: 50%;
    font: 600 var(--chrome-font-size)/1 system-ui, sans-serif;
    cursor: pointer;

    &:hover, &:focus-visible {
      color: var(--chrome-text);
      border-color: var(--chrome-row-accent);
      outline: none;
    }
  }

  // A reference row stacks its type line, key and path.
  .reference-row {
    min-height: 0;
    padding-top: 6px;
    padding-bottom: 6px;

    .chrome-row-label {
      display: grid;
      gap: 1px;
      white-space: normal;
    }
  }

  .project-marker {
    margin-left: 6px;
    padding: 1px 6px;
    color: var(--chrome-row-accent);
    background: var(--chrome-row-active-bg);
    border-radius: 999px;
    font-size: 10px;
  }

  .type-title, .path {
    overflow: hidden;
    color: var(--chrome-text-muted);
    font-size: var(--chrome-section-font-size);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .key {
    overflow: hidden;
    font: 500 12.5px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .document-block-preview {
    flex: 0 0 auto;
    max-height: min(240px, 38vh);
    padding: 12px 16px;
    overflow: auto;
    border-top: 1px solid var(--chrome-border);
  }

  .document-block-preview-heading {
    margin-bottom: 8px;
    font-weight: 600;
  }

  .document-block-preview-body {
    line-height: 1.5;
  }

  .document-block-preview-path {
    margin-top: 8px;
    color: var(--chrome-text-muted);
    font-size: var(--chrome-section-font-size);
    overflow-wrap: anywhere;
  }
}
</style>
