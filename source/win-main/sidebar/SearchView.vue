<template>
  <div
    id="search-view"
    role="search"
  >
    <div class="search-view-actions">
      <button
        type="button"
        class="search-icon-button"
        data-search-action="refresh"
        v-bind:title="trans('Refresh')"
        v-bind:aria-label="trans('Refresh')"
        v-on:click="runSearch()"
      >
        <cds-icon
          shape="refresh"
          role="presentation"
        ></cds-icon>
      </button>
      <button
        type="button"
        class="search-icon-button"
        data-search-action="clear"
        v-bind:title="trans('Clear search results')"
        v-bind:aria-label="trans('Clear search results')"
        v-on:click="clearSearch()"
      >
        <cds-icon
          shape="eraser"
          role="presentation"
        ></cds-icon>
      </button>
      <button
        type="button"
        class="search-icon-button"
        data-search-action="collapse-all"
        v-bind:title="trans('Collapse all')"
        v-bind:aria-label="trans('Collapse all')"
        v-on:click="collapseAll()"
      >
        <cds-icon
          shape="minus"
          role="presentation"
        ></cds-icon>
      </button>
      <button
        v-if="undoAvailable"
        type="button"
        class="search-icon-button"
        data-search-action="undo-replace"
        v-bind:title="trans('Undo replace')"
        v-bind:aria-label="trans('Undo replace')"
        v-on:click="undoReplace()"
      >
        <cds-icon
          shape="undo"
          role="presentation"
        ></cds-icon>
      </button>
    </div>

    <div class="search-widget">
      <button
        type="button"
        class="toggle-replace-button"
        data-search-action="toggle-replace"
        v-bind:aria-expanded="replaceShown"
        v-bind:title="trans('Toggle Replace')"
        v-bind:aria-label="trans('Toggle Replace')"
        v-on:click="replaceShown = !replaceShown"
      >
        <cds-icon
          shape="angle"
          v-bind:direction="replaceShown ? 'down' : 'right'"
          role="presentation"
        ></cds-icon>
      </button>
      <div class="search-widget-fields">
        <div class="search-field">
          <input
            ref="queryInput"
            v-model="query.text"
            name="search-input"
            type="text"
            v-bind:placeholder="trans('Search')"
            v-bind:aria-label="trans('Search')"
            v-on:keydown.enter.prevent="runSearch()"
          >
          <button
            v-for="option of MATCH_OPTIONS"
            v-bind:key="option.id"
            type="button"
            class="search-field-toggle"
            v-bind:data-search-toggle="option.id"
            v-bind:aria-pressed="query[option.field]"
            v-bind:title="trans(option.label)"
            v-bind:aria-label="trans(option.label)"
            v-on:click="query[option.field] = !query[option.field]"
          >{{ option.glyph }}</button>
        </div>
        <div
          v-if="replaceShown"
          class="search-field replace-field"
        >
          <input
            v-model="replacement"
            name="replace-input"
            type="text"
            v-bind:placeholder="trans('Replace')"
            v-bind:aria-label="trans('Replace')"
            v-on:keydown.enter.prevent="askToReplaceAll()"
          >
          <button
            type="button"
            class="search-field-toggle"
            data-search-toggle="preserve-case"
            v-bind:aria-pressed="preserveCase"
            v-bind:title="trans('Preserve Case')"
            v-bind:aria-label="trans('Preserve Case')"
            v-on:click="preserveCase = !preserveCase"
          >AB</button>
          <button
            type="button"
            class="search-icon-button"
            data-search-action="replace-all"
            v-bind:disabled="replaceableFiles.length === 0"
            v-bind:title="trans('Replace All')"
            v-bind:aria-label="trans('Replace All')"
            v-on:click="askToReplaceAll()"
          >
            <cds-icon
              shape="switch"
              role="presentation"
            ></cds-icon>
          </button>
        </div>
      </div>
    </div>

    <button
      type="button"
      class="search-details-toggle"
      data-search-action="toggle-details"
      v-bind:aria-expanded="detailsShown"
      v-bind:title="trans('Toggle Search Details')"
      v-bind:aria-label="trans('Toggle Search Details')"
      v-on:click="detailsShown = !detailsShown"
    >…</button>

    <div
      v-if="detailsShown"
      class="query-details"
    >
      <label for="files-to-include">{{ trans('files to include') }}</label>
      <input
        id="files-to-include"
        v-model="query.include"
        name="files-to-include"
        type="text"
        placeholder="*.md, foundations/**"
      >
      <label for="files-to-exclude">{{ trans('files to exclude') }}</label>
      <input
        id="files-to-exclude"
        v-model="query.exclude"
        name="files-to-exclude"
        type="text"
        placeholder="drafts/**"
      >
    </div>

    <div
      v-if="searching"
      class="search-progress"
    >
      <div
        class="search-progress-bar"
        v-bind:style="{ width: `${Math.round(progress * 100)}%` }"
      ></div>
    </div>

    <p
      v-if="message !== ''"
      class="search-message"
      v-bind:class="{ 'search-message-error': searchError !== undefined }"
    >{{ message }}</p>

    <div
      v-if="notSearched.length > 0"
      class="search-not-searched"
      data-search-not-searched
    >
      <p>{{ notSearchedPhrase }}</p>
      <ul>
        <li
          v-for="file of notSearched"
          v-bind:key="file.documentPath"
          v-bind:data-path="file.documentPath"
          v-bind:title="file.cause"
        >
          <span class="not-searched-name">{{ fileName(file.documentPath) }}</span>
          <span class="not-searched-directory">{{ directoryOf(file.documentPath) }}</span>
        </li>
      </ul>
    </div>

    <RecycleScroller
      v-slot="{ item: row }"
      class="search-results"
      key-field="key"
      v-bind:items="visibleRows"
      v-bind:item-size="SEARCH_RESULT_ROW_HEIGHT"
      v-bind:disable-transform="true"
    >
      <div
        v-if="row.kind === 'file'"
        class="file-match"
        v-bind:title="row.file.documentPath"
        v-bind:data-path="row.file.documentPath"
        v-on:click="toggleCollapsed(row.file.documentPath)"
      >
        <cds-icon
          class="file-match-chevron"
          shape="angle"
          v-bind:direction="collapsed.has(row.file.documentPath) ? 'right' : 'down'"
          role="presentation"
        ></cds-icon>
        <span class="file-match-name">{{ fileName(row.file.documentPath) }}</span>
        <span
          class="file-match-path"
          dir="rtl"
        ><bdi>{{ directoryOf(row.file.documentPath) }}</bdi></span>
        <span class="row-actions">
          <button
            v-if="replaceShown && row.file.replaceable"
            type="button"
            class="search-icon-button"
            data-search-action="replace-file"
            v-bind:title="trans('Replace All')"
            v-bind:aria-label="trans('Replace All')"
            v-on:click.stop="replaceFile(row.file)"
          >
            <cds-icon shape="switch" role="presentation"></cds-icon>
          </button>
          <button
            type="button"
            class="search-icon-button"
            data-search-action="dismiss-file"
            v-bind:title="trans('Dismiss')"
            v-bind:aria-label="trans('Dismiss')"
            v-on:click.stop="dismissFile(row.file.documentPath)"
          >
            <cds-icon shape="times" role="presentation"></cds-icon>
          </button>
        </span>
        <span class="file-match-count">{{ row.file.matches.length }}</span>
      </div>
      <div
        v-else
        class="line-match"
        v-bind:data-path="row.file.documentPath"
        v-bind:data-line="row.match.line"
        v-on:click="emit('open-match', { path: row.file.documentPath, ...row.match.range })"
      >
        <span class="line-match-number">{{ row.match.line }}</span>
        <span class="line-match-preview">
          <span class="match-before">{{ row.match.preview.before }}</span>
          <span
            class="match-inside"
            v-bind:class="{ replaced: showsReplacement }"
          >{{ row.match.preview.inside }}</span>
          <span
            v-if="showsReplacement"
            class="match-replace"
          >{{ replacementFor(row.match) }}</span>
          <span class="match-after">{{ row.match.preview.after }}</span>
        </span>
        <span class="row-actions">
          <button
            v-if="replaceShown && row.file.replaceable"
            type="button"
            class="search-icon-button"
            data-search-action="replace-match"
            v-bind:title="trans('Replace')"
            v-bind:aria-label="trans('Replace')"
            v-on:click.stop="replaceMatch(row.file, row.match)"
          >
            <cds-icon shape="switch" role="presentation"></cds-icon>
          </button>
          <button
            type="button"
            class="search-icon-button"
            data-search-action="dismiss-match"
            v-bind:title="trans('Dismiss')"
            v-bind:aria-label="trans('Dismiss')"
            v-on:click.stop="dismissMatch(row.file.documentPath, row.match)"
          >
            <cds-icon shape="times" role="presentation"></cds-icon>
          </button>
        </span>
      </div>
    </RecycleScroller>

    <WorkspaceEditPreviewDialog
      v-if="replacePreview !== undefined"
      v-bind:title="trans('Replace All')"
      v-bind:description="replaceAllDescription"
      v-bind:documents="replacePreview.documents"
      v-on:apply="applyReplacePreview()"
      v-on:cancel="replacePreview = undefined"
    ></WorkspaceEditPreviewDialog>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        SearchView
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The workspace search, on VS Code's search view (M11,
 *                  D11). A widget holds the query with its three matching
 *                  options, a replace field behind a chevron, and the globs
 *                  that scope it behind a details toggle; the search runs as
 *                  the query is typed. Results are a file row per file over
 *                  one row per match, each reading as one line — what
 *                  precedes the match, the match, and the rest of that line
 *                  — with the replacement shown beside a struck-through
 *                  match while a replacement is typed. A row carries Replace
 *                  and Dismiss; the widget carries Replace All, which shows
 *                  the shared preview of an edit of several documents
 *                  first (#6); the view's own actions refresh, clear,
 *                  collapse and undo the last replace. A file that the
 *                  search could not read is named below the count, with the
 *                  cause in its title, and the preview says that such a
 *                  file keeps its text.
 *
 *                  The workspace service finds the matches and makes the
 *                  edits of a replace, and the main process applies them.
 *                  This decides what to ask for and how to draw what comes
 *                  back, and holds one piece of state of its own: which
 *                  rows the owner dismissed, which are then left out of a
 *                  replace.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { showKeptDocuments } from "@common/util/kept-documents";
import { showUnsavedDocuments } from "@common/util/save-refusal-action";
import { holdKeys } from "@common/util/type-ahead";
import WorkspaceEditPreviewDialog from "@common/vue/WorkspaceEditPreviewDialog.vue";
import type { UnsavedTexts } from "@dts/common/documents";
import type { WorkspaceEditPlan } from "@dts/common/workspace-edit";
import type { WorkspaceEditDocumentPreview } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { SearchProviderIPCAPI } from "source/app/service-providers/search";
import { useWindowStateStore, useWorkspaceStore } from "source/pinia";
import type {
  FileSearchResult,
  ReplacePlan,
  ReplaceTarget,
  SearchMatch,
  SearchOutcome,
  SearchQuery,
  UnsearchedFile,
} from "source/workspace-service/search/ipc-contract";
import { compileQuery, expandReplacement } from "source/workspace-service/search/search-query";
import { computed, nextTick, onUnmounted, reactive, ref, shallowRef, watch } from "vue";
import { RecycleScroller } from "vue-virtual-scroller";
import { fileDirectory } from "../launcher/launcher-rows";

const ipcRenderer = window.ipc;

/** How long the query rests before the search runs, as VS Code debounces it. */
const SEARCH_DEBOUNCE_MS = 200;
const SEARCH_RESULT_ROW_HEIGHT = 22;

const MATCH_OPTIONS = [
  { id: "match-case", field: "matchCase", glyph: "Aa", label: "Match Case" },
  { id: "whole-word", field: "wholeWord", glyph: "ab", label: "Match Whole Word" },
  { id: "regex", field: "regex", glyph: ".*", label: "Use Regular Expression" },
] as const satisfies ReadonlyArray<{
  id: string;
  field: "matchCase" | "wholeWord" | "regex";
  glyph: string;
  label: string;
}>;

const emit =
  defineEmits<(e: "open-match", target: { path: string; from: number; to: number }) => void>();

const windowStateStore = useWindowStateStore();
const workspaceStore = useWorkspaceStore();

const query = reactive<SearchQuery>({
  text: "",
  matchCase: false,
  wholeWord: false,
  regex: false,
  include: "",
  exclude: "",
});
const replacement = ref("");
const preserveCase = ref(false);
const replaceShown = ref(false);
const detailsShown = ref(false);
const queryInput = ref<HTMLInputElement | null>(null);

const searching = ref(false);
const progress = ref(0);
const searchError = ref<string | undefined>(undefined);
/** The files that the search of the results did not read. */
const notSearched = ref<UnsearchedFile[]>([]);
const undoAvailable = ref(false);
/** Whether a search has run at all: an untouched view says nothing. */
const searched = ref(false);

/** The rows the owner dismissed: a file path, or a path and a match offset. */
const dismissedFiles = reactive(new Set<string>());
const dismissedMatches = reactive(new Set<string>());
const collapsed = reactive(new Set<string>());

const matchKey = (documentPath: string, match: SearchMatch): string =>
  `${documentPath}:${match.range.from}`;

/** What the results hold after the dismissals are taken out. */
const visibleFiles = computed<FileSearchResult[]>(() => {
  return windowStateStore.searchResults
    .filter((file) => !dismissedFiles.has(file.documentPath))
    .map((file) => ({
      ...file,
      matches: file.matches.filter(
        (match) => !dismissedMatches.has(matchKey(file.documentPath, match)),
      ),
    }))
    .filter((file) => file.matches.length > 0);
});

type SearchResultRow =
  | { kind: "file"; key: string; file: FileSearchResult }
  | { kind: "match"; key: string; file: FileSearchResult; match: SearchMatch };

const visibleRows = computed<SearchResultRow[]>(() => {
  const rows: SearchResultRow[] = [];
  for (const file of visibleFiles.value) {
    rows.push({ kind: "file", key: `file:${file.documentPath}`, file });
    if (collapsed.has(file.documentPath)) {
      continue;
    }
    for (const match of file.matches) {
      rows.push({
        kind: "match",
        key: `match:${file.documentPath}:${match.range.from}`,
        file,
        match,
      });
    }
  }
  return rows;
});

const matchCount = computed(() =>
  visibleFiles.value.reduce((sum, file) => sum + file.matches.length, 0),
);
const replaceableFiles = computed(() => visibleFiles.value.filter((file) => file.replaceable));
const showsReplacement = computed(() => replaceShown.value && replacement.value !== "");

const message = computed<string>(() => {
  if (searchError.value !== undefined) {
    return searchError.value;
  }
  if (searching.value || !searched.value || query.text.trim() === "") {
    return "";
  }
  if (matchCount.value === 0) {
    return notSearched.value.length === 0
      ? trans("No results found.")
      : trans("No results in the files that were searched.");
  }
  return resultsPhrase(matchCount.value, visibleFiles.value.length);
});

const notSearchedFolders = computed(
  () => notSearched.value.filter((entry) => entry.kind === "folder").length,
);

const notSearchedPhrase = computed(() => {
  const count = notSearched.value.length;
  if (notSearchedFolders.value === 0) {
    return count === 1
      ? trans("1 file was not searched:")
      : trans("%s files were not searched:", String(count));
  }
  if (notSearchedFolders.value === count) {
    return count === 1
      ? trans("1 folder was not searched:")
      : trans("%s folders were not searched:", String(count));
  }
  return trans("%s files and folders were not searched:", String(count));
});

const notSearchedKeepText = computed(() => {
  const count = notSearched.value.length;
  if (notSearchedFolders.value === 0) {
    return count === 1
      ? trans("1 file was not searched. It keeps its text.")
      : trans("%s files were not searched. They keep their text.", String(count));
  }
  return trans(
    "%s files and folders were not searched. Their files keep their text.",
    String(count),
  );
});

const replaceAllQuestion = computed(() => {
  const matches = replaceableFiles.value.reduce((sum, file) => sum + file.matches.length, 0);
  const files = replaceableFiles.value.length;
  return replacement.value === ""
    ? trans("Replace %s with nothing?", occurrencesPhrase(matches, files))
    : trans('Replace %s with "%s"?', occurrencesPhrase(matches, files), replacement.value);
});

/** The question of Replace All, and the files that keep their text. */
const replaceAllDescription = computed(() =>
  notSearched.value.length > 0
    ? `${replaceAllQuestion.value} ${notSearchedKeepText.value}`
    : replaceAllQuestion.value,
);

/** "3 results in 2 files", down to "1 result in 1 file". */
function resultsPhrase(matches: number, files: number): string {
  if (matches === 1 && files === 1) {
    return trans("1 result in 1 file");
  }
  return files === 1
    ? trans("%s results in 1 file", String(matches))
    : trans("%s results in %s files", String(matches), String(files));
}

/** The same count, as the confirmation asks it. */
function occurrencesPhrase(matches: number, files: number): string {
  if (matches === 1 && files === 1) {
    return trans("1 occurrence across 1 file");
  }
  return files === 1
    ? trans("%s occurrences across 1 file", String(matches))
    : trans("%s occurrences across %s files", String(matches), String(files));
}

function fileName(documentPath: string): string {
  return pathBasename(documentPath);
}

function directoryOf(documentPath: string): string {
  return fileDirectory(
    documentPath,
    workspaceStore.rootDescriptors.map(({ path }) => path),
  );
}

/**
 * What this match would become. The service expands the same way when it
 * makes the edits of the replace, so a query with capture groups or a
 * preserved case previews what it will actually do rather than the text as
 * typed.
 */
function replacementFor(match: SearchMatch): string {
  const compiled = compileQuery({ ...query });
  if (compiled.status !== "ready") {
    return replacement.value;
  }
  return expandReplacement(
    match.preview.inside,
    compiled.pattern,
    replacement.value,
    preserveCase.value,
  );
}

function toggleCollapsed(documentPath: string): void {
  if (collapsed.has(documentPath)) {
    collapsed.delete(documentPath);
  } else {
    collapsed.add(documentPath);
  }
}

function collapseAll(): void {
  for (const file of visibleFiles.value) {
    collapsed.add(file.documentPath);
  }
}

function dismissFile(documentPath: string): void {
  dismissedFiles.add(documentPath);
}

function dismissMatch(documentPath: string, match: SearchMatch): void {
  dismissedMatches.add(matchKey(documentPath, match));
}

let debounce: ReturnType<typeof setTimeout> | undefined;

/** The search that runs; a newer one, or the end of the view, aborts it. */
let running: AbortController | undefined;

/** The unsaved texts of the documents, which their files do not have. */
async function unsavedTexts(): Promise<UnsavedTexts> {
  return await ipcRenderer.invoke("search-provider", {
    command: "get-unsaved-texts",
  } satisfies SearchProviderIPCAPI);
}

/** Runs the query as it stands, dropping what the last one found. */
function runSearch(): void {
  // A search from Enter or an action is this gesture's search: the one the
  // typing was about to start is not also wanted.
  clearTimeout(debounce);
  running?.abort();
  running = undefined;
  const resultsQuery = { ...query };
  windowStateStore.clearSearchResults(resultsQuery);
  dismissedFiles.clear();
  dismissedMatches.clear();
  collapsed.clear();
  notSearched.value = [];
  searchError.value = undefined;
  progress.value = 0;

  if (query.text.trim() === "") {
    searching.value = false;
    searched.value = false;
    return;
  }

  searched.value = true;
  searching.value = true;
  const search = new AbortController();
  running = search;
  searchFor(resultsQuery, search.signal)
    .then((outcome) => {
      windowStateStore.flushSearchResults();
      searching.value = false;
      progress.value = 1;
      searchError.value = failureMessage(outcome);
    })
    .catch((err) => {
      if (!search.signal.aborted) {
        reportFailure("search", err);
      }
    });
}

/** Runs one search, and lists what it finds as it arrives. */
async function searchFor(searchQuery: SearchQuery, signal: AbortSignal): Promise<SearchOutcome> {
  const texts = await unsavedTexts();
  return await workspaceService.invoke(
    "search",
    { command: "full-text-search", payload: { query: searchQuery, unsavedTexts: texts } },
    signal,
    (found) => {
      progress.value = found.progress;
      for (const result of found.results) {
        windowStateStore.addSearchResult(result);
      }
      if (found.notSearched.length > 0) {
        notSearched.value = [...notSearched.value, ...found.notSearched];
      }
    },
  );
}

function clearSearch(): void {
  query.text = "";
  runSearch();
}

watch(query, () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    runSearch();
  }, SEARCH_DEBOUNCE_MS);
});

onUnmounted(() => {
  clearTimeout(debounce);
  running?.abort();
});

/** What the view reads out in place of a count it cannot honestly give. */
function failureMessage(outcome: SearchOutcome): string | undefined {
  switch (outcome.status) {
    case "invalid-query":
      return trans("Not a regular expression: %s", outcome.message);
    case "stopped":
      return trans(
        "The search stopped at %s: %s",
        pathBasename(outcome.documentPath),
        outcome.message,
      );
    case "timeout":
      return trans(
        "The search stopped at %s: the regular expression takes too long there",
        pathBasename(outcome.documentPath),
      );
    case "ok":
    case "empty-query":
      return undefined;
  }
}

/** One file's replace target, or one match's. */
function targetFor(file: FileSearchResult, matches: SearchMatch[]): ReplaceTarget {
  return {
    documentPath: file.documentPath,
    sourceHash: file.sourceHash,
    // Plain objects: the store's reactive proxies cannot cross the IPC boundary.
    ranges: matches.map((match) => ({ from: match.range.from, to: match.range.to })),
  };
}

/** Asks what a replace of the targets changes; nothing changes yet. */
async function planReplace(targets: ReplaceTarget[]): Promise<ReplacePlan> {
  // The replacement expands against the query that found the targets.
  const resultsQuery = windowStateStore.searchResultsQuery;
  if (resultsQuery === null) {
    throw new Error("A replace has targets, but no search ran");
  }
  return await workspaceService.invoke("search", {
    command: "plan-replace",
    payload: {
      query: { ...resultsQuery },
      targets,
      replacement: replacement.value,
      preserveCase: preserveCase.value,
      unsavedTexts: await unsavedTexts(),
    },
  });
}

function showConflict(documentPath: string): void {
  searchError.value = trans(
    "%s changed since the search; nothing was replaced. Search again.",
    pathBasename(documentPath),
  );
}

/** Applies the edits of a replace; a document that changed since they were made is refused. */
async function applyReplace(replace: WorkspaceEditPlan): Promise<void> {
  const outcome = await ipcRenderer.invoke("search-provider", {
    command: "replace-in-files",
    payload: replace,
  } satisfies SearchProviderIPCAPI);
  if (outcome.status === "conflict") {
    showConflict(outcome.documentPath);
    return;
  }
  undoAvailable.value = true;
  showUnsavedDocuments(outcome.unsaved);
  runSearch();
}

function runReplace(targets: ReplaceTarget[]): void {
  searchError.value = undefined;
  planReplace(targets)
    .then(async (plan) => {
      if (plan.status === "conflict") {
        showConflict(plan.documentPath);
        return;
      }
      await applyReplace(plan.replace);
    })
    .catch((err) => {
      reportFailure("replace", err);
    });
}

/**
 * The preview of Replace All: the edits, and each document that they change.
 * A `shallowRef`, so the edits cross IPC as the plain objects that arrived.
 */
const replacePreview = shallowRef<
  { replace: WorkspaceEditPlan; documents: WorkspaceEditDocumentPreview[] } | undefined
>(undefined);

/** Shows what Replace All changes; nothing changes yet. */
function askToReplaceAll(): void {
  const targets = replaceableFiles.value.map((file) => targetFor(file, file.matches));
  if (targets.length === 0) {
    return;
  }
  searchError.value = undefined;
  planReplace(targets)
    .then((plan) => {
      if (plan.status === "conflict") {
        showConflict(plan.documentPath);
        return;
      }
      replacePreview.value = plan;
    })
    .catch((err) => {
      reportFailure("replace", err);
    });
}

/** Replaces what the preview showed. */
function applyReplacePreview(): void {
  const preview = replacePreview.value;
  replacePreview.value = undefined;
  if (preview !== undefined) {
    searchError.value = undefined;
    applyReplace(preview.replace).catch((err) => {
      reportFailure("replace", err);
    });
  }
}

function replaceFile(file: FileSearchResult): void {
  runReplace([targetFor(file, file.matches)]);
}

function replaceMatch(file: FileSearchResult, match: SearchMatch): void {
  runReplace([targetFor(file, [match])]);
}

/**
 * Takes the last replace back, then searches again. As with the undo in an
 * editor, a document whose text changed since keeps it and is named.
 */
function undoReplace(): void {
  searchError.value = undefined;
  ipcRenderer
    .invoke("search-provider", {
      command: "undo-last-replace",
      payload: undefined,
    } satisfies SearchProviderIPCAPI)
    .then((outcome) => {
      undoAvailable.value = false;
      runSearch();
      if (outcome.status === "undone") {
        showUnsavedDocuments(outcome.unsaved);
        showKeptDocuments(outcome.kept);
      }
    })
    .catch((err) => {
      reportFailure("replace", err);
    });
}

/**
 * A request that never reached its receiver ends the operation here, and
 * this view is where the owner is watching it, so this is where it says so
 * — naming the operation that failed and carrying its own
 * reason, not a generic one.
 */
function reportFailure(operation: "search" | "replace", err: unknown): void {
  searching.value = false;
  const reason = err instanceof Error ? err.message : String(err);
  searchError.value =
    operation === "search"
      ? trans("Search failed: %s", reason)
      : trans("Replace failed: %s", reason);
  reportError("[SearchView] A request of the search failed", err);
}

/**
 * The launcher and the Search-all-files menu item reveal this view and
 * focus it in the same breath, so the input may not be in the document yet.
 */
function focusQueryInput(): void {
  holdKeys(async () => {
    await nextTick();
    queryInput.value?.focus();
  }).catch((err) => {
    reportError("[SearchView] Could not focus the query", err);
  });
}

/**
 * Searches for the terms of a link or of a tag that the author followed in the
 * text. The keyboard stays where it is.
 */
function startSearch(terms: string): void {
  query.text = terms;
  runSearch();
}

defineExpose({ focusQueryInput, startSearch });
</script>

<style lang="less">
@import '~vue-virtual-scroller/dist/vue-virtual-scroller.css';
body div#search-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 6px 8px 0 8px;
  font-size: 13px;
  overflow: hidden;

  .search-view-actions {
    display: flex;
    justify-content: flex-end;
    gap: 2px;
    min-height: 22px;
  }

  button.search-icon-button {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 4px;
    background-color: transparent;
    color: inherit;
    cursor: pointer;
    opacity: 0.75;

    &:hover:not(:disabled) {
      background-color: var(--chrome-row-hover-bg);
      opacity: 1;
    }

    &:disabled { opacity: 0.35; cursor: default; }

    cds-icon { width: 14px; height: 14px; }
  }

  .search-widget {
    display: flex;
    align-items: flex-start;
    gap: 2px;
  }

  button.toggle-replace-button {
    appearance: none;
    flex: 0 0 auto;
    width: 16px;
    align-self: stretch;
    margin: 0;
    padding: 0;
    border: none;
    background-color: transparent;
    color: inherit;
    cursor: pointer;

    cds-icon { width: 12px; height: 12px; }
  }

  .search-widget-fields {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .search-field {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0 2px 0 6px;
    border: 1px solid var(--chrome-border);
    border-radius: 4px;
    background-color: var(--chrome-input-bg, var(--chrome-surface));

    &:focus-within { border-color: var(--chrome-row-accent); }

    input {
      flex: 1 1 auto;
      min-width: 0;
      height: 24px;
      margin: 0;
      padding: 0;
      border: none;
      background-color: transparent;
      color: inherit;
      font: inherit;

      &:focus { outline: none; }
    }
  }

  button.search-field-toggle {
    appearance: none;
    flex: 0 0 auto;
    min-width: 20px;
    height: 20px;
    margin: 0;
    padding: 0 3px;
    border: none;
    border-radius: 3px;
    background-color: transparent;
    color: inherit;
    font: inherit;
    font-size: 11px;
    line-height: 1;
    cursor: pointer;
    opacity: 0.7;

    &:hover { background-color: var(--chrome-row-hover-bg); opacity: 1; }

    &[aria-pressed="true"] {
      background-color: var(--chrome-row-accent);
      color: var(--chrome-row-accent-contrast, white);
      opacity: 1;
    }
  }

  button.search-details-toggle {
    appearance: none;
    align-self: flex-end;
    height: 16px;
    margin: 2px 0;
    padding: 0 6px;
    border: none;
    background-color: transparent;
    color: inherit;
    line-height: 1;
    cursor: pointer;
    opacity: 0.7;

    &:hover { opacity: 1; }
  }

  .query-details {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-left: 18px;

    label {
      font-size: 11px;
      opacity: 0.7;
    }

    input {
      height: 24px;
      margin-bottom: 2px;
      padding: 0 6px;
      border: 1px solid var(--chrome-border);
      border-radius: 4px;
      background-color: var(--chrome-input-bg, var(--chrome-surface));
      color: inherit;
      font: inherit;

      &:focus { outline: none; border-color: var(--chrome-row-accent); }
    }
  }

  .search-progress {
    height: 2px;
    margin: 4px 0;
    background-color: var(--chrome-border);
  }

  .search-progress-bar {
    height: 100%;
    background-color: var(--chrome-row-accent);
    transition: width 120ms linear;
  }

  .search-message {
    margin: 6px 0;
    padding-left: 18px;
    opacity: 0.8;

    &.search-message-error {
      color: var(--annotation-danger, rgb(196, 60, 60));
      opacity: 1;
    }
  }

  // The files that the search did not read. The list has a height limit,
  // so a workspace with many such files leaves room for the results.
  .search-not-searched {
    flex: 0 0 auto;
    max-height: 30%;
    margin: 0 0 6px;
    padding-left: 18px;
    overflow-y: auto;
    color: var(--annotation-danger, rgb(196, 60, 60));

    p { margin: 0; }

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    li {
      display: flex;
      align-items: baseline;
      gap: 4px;
      height: 22px;
      line-height: 22px;
      white-space: pre;
      // The smaller text of the directory has a lower baseline box: without
      // this the row is higher than 22px and the list scrolls by one pixel.
      overflow: hidden;
    }

    .not-searched-name { flex: 0 0 auto; font-weight: 600; }

    .not-searched-directory {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 11px;
      opacity: 0.7;
    }
  }

  .search-results {
    flex: 1 1 auto;
    min-height: 0;
    margin: 0 -8px;
    overflow-y: auto;
  }

  .file-match, .line-match {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 8px;
    cursor: pointer;
    white-space: pre;

    &:hover {
      background-color: var(--chrome-row-hover-bg);

      .row-actions { display: inline-flex; }
      .file-match-count { display: none; }
    }
  }

  .file-match-chevron { flex: 0 0 auto; width: 12px; height: 12px; }

  // The path gives way first, and the count stays visible.
  .file-match-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
  }

  .file-match-path {
    flex: 1 10000 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    // The end of the path tells two files of one name apart: `dir` cuts the start.
    text-align: left;
    font-size: 11px;
    opacity: 0.6;
  }

  .file-match-count {
    flex: 0 0 auto;
    min-width: 16px;
    padding: 0 4px;
    border-radius: 8px;
    background-color: var(--chrome-border);
    font-size: 11px;
    text-align: center;
  }

  .line-match { padding-left: 26px; }

  .line-match-number {
    flex: 0 0 auto;
    min-width: 18px;
    text-align: right;
    font-size: 11px;
    opacity: 0.5;
  }

  .line-match-preview {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .match-inside {
    background-color: var(--chrome-search-match-bg, rgba(234, 92, 0, 0.33));

    &.replaced { text-decoration: line-through; }
  }

  .match-replace { background-color: var(--chrome-search-replace-bg, rgba(40, 140, 90, 0.33)); }

  .row-actions {
    display: none;
    flex: 0 0 auto;
    gap: 0;
  }
}
</style>
