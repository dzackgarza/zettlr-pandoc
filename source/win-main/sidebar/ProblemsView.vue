<template>
  <div id="problems-view">
    <div class="problems-controls">
      <select
        v-model="scope"
        aria-label="Problem scope"
      >
        <option value="workspace">
          This workspace
        </option>
        <option value="all">
          All workspaces
        </option>
      </select>
      <select
        v-model="minimumSeverity"
        aria-label="Minimum severity"
      >
        <option value="hint">
          All severities and suggestions
        </option>
        <option value="info">
          All severities
        </option>
        <option value="warning">
          Warnings and errors
        </option>
        <option value="error">
          Errors
        </option>
      </select>
      <select
        v-model="grouping"
        aria-label="Group problems"
      >
        <option value="document">
          By document
        </option>
        <option value="rule">
          By rule
        </option>
      </select>
      <button
        type="button"
        aria-label="Refresh problems"
        @click="refreshForAuthor"
      >
        Refresh
      </button>
    </div>
    <div
      v-if="notLoaded !== ''"
      class="problems-not-run"
      role="alert"
      data-problems-not-loaded
    >
      <strong>The problems could not be read</strong>
      <p>{{ notLoaded }}</p>
      <button
        type="button"
        data-problems-retry
        @click="retry"
      >
        Try again
      </button>
    </div>
    <p
      v-else-if="!loaded"
      class="problems-state"
    >
      Loading problems…
    </p>
    <template v-else>
      <div
        v-if="queueStopped !== null"
        class="problems-not-run"
        role="alert"
        data-problems-stopped
      >
        <strong>The documents are not linted</strong>
        <p>{{ queueStopped }}</p>
        <button
          type="button"
          data-problems-retry
          @click="retry"
        >
          Try again
        </button>
      </div>
      <p
        v-if="fixRefused !== ''"
        class="problems-state"
        role="status"
        data-problems-fix-refused
      >
        {{ fixRefused }}
      </p>
      <p
        v-if="nothingToReport"
        class="problems-state"
      >
        No problems
      </p>
      <div
        ref="scroller"
        class="problems-list"
      >
        <div
          class="problems-rows"
          :style="{ height: `${virtualizer.getTotalSize()}px` }"
        >
          <div
            v-for="{ row, index, start } in visibleRows"
            :key="row.key"
            :ref="measure"
            class="problems-row"
            :data-index="index"
            :style="{ transform: `translateY(${start}px)` }"
          >
            <button
              v-if="row.kind === 'group'"
              type="button"
              class="problems-group"
              :aria-expanded="row.open"
              :data-problems-failed="row.group === 'failed' ? '' : undefined"
              :data-problems-pending="row.group === 'pending' ? '' : undefined"
              @click="toggle(row.key)"
            >
              <cds-icon
                shape="angle"
                :direction="row.open ? 'down' : 'right'"
              />
              <span class="problems-title">{{ row.title }}</span>
              <span
                v-if="row.document !== undefined"
                class="problems-directory"
                dir="rtl"
                :title="row.document.path"
              ><bdi>{{ directoryOf(row.document.path) }}</bdi></span>
              <span class="problems-detail">{{ row.detail }}</span>
            </button>
            <div
              v-else-if="row.kind === 'finding'"
              class="problems-finding"
              :data-severity="row.finding.severity"
              :data-group="row.group"
            >
              <button
                type="button"
                class="problems-jump"
                :title="row.document.path"
                @click="emit('navigate', { path: row.document.path, from: row.finding.from, to: row.finding.to })"
              >
                <strong>{{ row.finding.severity }}</strong> {{ row.finding.message }}
                <small v-if="grouping === 'document'">{{ row.finding.rule }} · {{ row.finding.line }}:{{ row.finding.column }}</small>
                <small v-else>{{ row.document.name }} · {{ row.finding.line }}:{{ row.finding.column }}<span v-if="row.document.state === 'stale'"> · Stale</span> {{ directoryOf(row.document.path) }}</small>
              </button>
              <button
                v-if="row.finding.fix !== null && row.document.state === 'current'"
                type="button"
                class="problems-fix"
                :title="row.finding.fix.title"
                @click="applyFix(row.document, row.finding)"
              >
                Fix
              </button>
            </div>
            <div
              v-else-if="row.kind === 'retry'"
              class="problems-not-run"
            >
              <button
                type="button"
                data-problems-retry
                @click="retry"
              >
                Try again
              </button>
            </div>
            <div
              v-else-if="row.kind === 'failed'"
              class="problems-finding"
            >
              <button
                type="button"
                class="problems-jump problems-unlinted"
                :title="row.document.path"
                @click="emit('navigate', { path: row.document.path, from: 0, to: 0 })"
              >
                {{ row.document.name }}
                <small>{{ directoryOf(row.document.path) }}</small>
                <small>{{ row.document.cause }}</small>
              </button>
            </div>
            <div
              v-else
              class="problems-state"
              :title="row.document.path"
            >
              {{ row.document.name }} <small>{{ directoryOf(row.document.path) }}</small>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { WorkspaceLintPartialResult } from "@common/language-server/diagnostics";
import { pathOfFileUri } from "@common/language-server/file-uri";
import { languageClient } from "@common/modules/language-client";
import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import { problemRow } from "@common/modules/language-client/problem-row";
import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { askWorkspaceService } from "@common/workspace-connection/workspace-service-client";
import type {
  ProblemDocument,
  ProblemFinding,
  ProblemRow,
  ProblemScope,
  ProblemSeverity,
} from "@dts/common/problems";
import { innermostRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { useVirtualizer } from "@tanstack/vue-virtual";
import { useDocumentTreeStore, useWorkspaceStore } from "source/pinia";
import {
  type ComponentPublicInstance,
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowReactive,
  shallowRef,
  useTemplateRef,
  watch,
} from "vue";
import { fileDirectory } from "../launcher/launcher-rows";
import { problemList } from "./problem-list";

/** The height of a row before it is drawn: one line and its padding. */
const ROW_HEIGHT = 24;

const emit = defineEmits<{
  (event: "navigate", target: { path: string; from: number; to: number }): void;
  (event: "count", count: number): void;
}>();
const ipcRenderer = window.ipc;
const workspaceStore = useWorkspaceStore();

const documentTreeStore = useDocumentTreeStore();
const scope = ref<ProblemScope>("workspace");
const minimumSeverity = ref<ProblemSeverity>("info");
const grouping = ref<"document" | "rule">("document");
/** The groups that the author opened or closed. */
const toggled = shallowReactive(new Set<string>());
/** Each Markdown document of the open workspaces, by path. */
const rows = shallowReactive(new Map<string, ProblemRow>());
/** The result that the view has of each document, by its URI. */
const resultIds = new Map<string, string>();
/** False until the first answer of the workspace service. */
const loaded = ref(false);
/** Why the workspace is not linted; null while it is. */
const queueStopped = ref<string | null>(null);
/** Why the last request for the problems gave none; empty after an answer. */
const notLoaded = ref("");
/** Why the last fix of the author was not applied. */
const fixRefused = ref("");

const workspacePath = computed(() => {
  const activePath = documentTreeStore.lastLeafActiveFile?.path;
  const roots = workspaceStore.rootDescriptors
    .filter((descriptor) => descriptor.type === "directory")
    .map((descriptor) => descriptor.path);
  return (activePath === undefined ? undefined : innermostRoot(activePath, roots)) ?? roots[0];
});

function directoryOf(documentPath: string): string {
  return fileDirectory(
    documentPath,
    workspaceStore.rootDescriptors.map(({ path }) => path),
  );
}

const rowsInScope = computed(() => {
  const root = workspacePath.value;
  return [...rows.values()]
    .filter(
      ({ path }) =>
        scope.value === "all" || (root !== undefined && innermostRoot(path, [root]) !== undefined),
    )
    .sort((a, b) => a.path.localeCompare(b.path));
});
const documents = computed(() =>
  rowsInScope.value.flatMap(({ document }) => (document === null ? [] : [document])),
);
/** The documents whose present text has no result, each with the cause. */
const failed = computed(() => rowsInScope.value.filter(({ cause }) => cause !== null));
/** The documents that wait for their first result. */
const pending = computed(() =>
  rowsInScope.value.filter(({ document, cause }) => document === null && cause === null),
);

const list = computed(() =>
  problemList({
    documents: documents.value,
    failed: failed.value,
    pending: pending.value,
    grouping: grouping.value,
    minimumSeverity: minimumSeverity.value,
    toggled,
  }),
);
/** The rows that the view shows: `list`, once the place of the author is known. */
const shown = shallowRef(list.value);
const scroller = useTemplateRef<HTMLElement>("scroller");
const virtualizer = useVirtualizer(
  computed(() => {
    const rowsShown = shown.value;
    return {
      count: rowsShown.length,
      getScrollElement: () => scroller.value,
      getItemKey: (index: number) => rowsShown[index].key,
      estimateSize: () => ROW_HEIGHT,
      overscan: 10,
      // A measured height that moves other rows in the same frame is a
      // ResizeObserver loop, which the browser reports as an error.
      useAnimationFrameWithResizeObserver: true,
    };
  }),
);
const visibleRows = computed(() =>
  virtualizer.value
    .getVirtualItems()
    .map(({ index, start }) => ({ row: shown.value[index], index, start })),
);
function measure(element: Element | ComponentPublicInstance | null): void {
  if (element instanceof Element) {
    virtualizer.value.measureElement(element);
  }
}
// The row at the top of the view stays there when results arrive above it. An
// author who has not scrolled sees the start of the list.
watch(list, async (next) => {
  const offset = scroller.value?.scrollTop ?? 0;
  const top = offset > 0 ? virtualizer.value.getVirtualItemForOffset(offset) : undefined;
  shown.value = next;
  if (top === undefined) {
    return;
  }
  await nextTick();
  const index = next.findIndex(({ key }) => key === top.key);
  const start = virtualizer.value.getOffsetForIndex(index, "start")?.[0];
  if (index !== -1 && start !== undefined) {
    virtualizer.value.scrollToOffset(start + offset - top.start);
  }
});
/** A workspace with a document that was not linted is not without problems. */
const nothingToReport = computed(() => list.value.length === 0 && queueStopped.value === null);
function toggle(group: string): void {
  if (!toggled.delete(group)) {
    toggled.add(group);
  }
}
/** A hint offers a choice and is no problem. */
const count = computed(() =>
  documents.value.reduce(
    (total, { diagnostics, counts }) => total + diagnostics.length - counts.hint,
    0,
  ),
);

function take(result: WorkspaceLintPartialResult): void {
  for (const report of result.items) {
    const row = problemRow(report);
    if (row === undefined || report.resultId === undefined) {
      rows.delete(pathOfFileUri(report.uri));
      resultIds.delete(report.uri);
    } else {
      rows.set(row.path, row);
      resultIds.set(report.uri, report.resultId);
    }
  }
  queueStopped.value = result.queueStopped;
  notLoaded.value = "";
  loaded.value = true;
}

let following = new AbortController();

/**
 * Shows the problems of the workspace, and from then on each change of them.
 * The language server holds the request, and reports the documents whose
 * result is another one than the view has. The next process of the service
 * gets the request again.
 */
async function follow(): Promise<void> {
  following.abort();
  following = new AbortController();
  const { signal } = following;
  while (!signal.aborted) {
    try {
      await workspaceService.connect();
      await languageClient.workspaceDiagnostics(
        [...resultIds].map(([uri, value]) => ({ uri, value })),
        take,
        signal,
      );
    } catch (failure) {
      if (!signal.aborted && !(failure instanceof LanguageServerEnded)) {
        showNotLoaded("Could not read the problems of the workspace", failure);
        return;
      }
    }
  }
}

/** The service has no lint results until the author starts the lint again. */
function showNotLoaded(message: string, failure: unknown): void {
  notLoaded.value = failure instanceof Error ? failure.message : String(failure);
  reportError(message, failure);
}

async function refreshForAuthor(): Promise<void> {
  fixRefused.value = "";
  await follow();
}

/** The author starts again each lint that gave no result. */
async function retry(): Promise<void> {
  try {
    await askWorkspaceService(workspaceService, "document-lint", { command: "retry" });
  } catch (failure) {
    showNotLoaded("Could not start the lint again", failure);
    return;
  }
  await follow();
}

async function applyFix(document: ProblemDocument, finding: ProblemFinding): Promise<void> {
  if (finding.fix === null || document.state !== "current") {
    return;
  }
  fixRefused.value = "";
  // The window shows the failure of this command (`command-failed`).
  await ipcRenderer
    .invoke("application", {
      command: "apply-lint-fix",
      payload: {
        documentPath: document.path,
        sourceHash: document.sourceHash,
        from: finding.from,
        to: finding.to,
        replacement: finding.fix.replacement,
      },
    })
    .then(
      (result) => {
        if (result.status === "conflict") {
          fixRefused.value = `${document.name} changed after its lint, so the fix was not applied.`;
        }
      },
      (failure: Error) => reportError("Could not apply the fix", failure),
    );
}

watch(count, (total) => emit("count", total));
onMounted(() => {
  void follow();
});
onUnmounted(() => {
  following.abort();
});
</script>

<style lang="less" scoped>
#problems-view { display: flex; flex-direction: column; height: 100%; overflow: hidden; color: var(--chrome-text); }
.problems-list { flex: 1; min-height: 0; overflow: auto; overflow-anchor: none; }
.problems-rows { position: relative; }
.problems-row { position: absolute; top: 0; left: 0; width: 100%; }
.problems-controls { display: flex; flex-wrap: wrap; gap: 4px; padding: 8px; }
.problems-controls select, .problems-controls button { max-width: 100%; font: inherit; }
.problems-state { padding: 8px; color: var(--chrome-text-muted); }
.problems-not-run { padding: 8px; }
.problems-not-run p { margin: 4px 0 8px; color: var(--chrome-text-muted); overflow-wrap: anywhere; }
.problems-not-run button { font: inherit; }
.problems-group { position: relative; display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 5px; width: 100%; padding: 7px 8px 7px 25px; text-align: left; font: inherit; border: 0; border-top: 1px solid var(--chrome-border); background: none; color: inherit; cursor: pointer; overflow-wrap: anywhere; }
.problems-group cds-icon { position: absolute; left: 8px; }
.problems-title { min-width: 0; }
.problems-directory { flex: 1 1 0; min-width: 3em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.problems-directory, .problems-detail { color: var(--chrome-text-muted); }
.problems-directory + .problems-detail { flex: 1 0 100%; }
.problems-finding { display: flex; align-items: start; gap: 4px; padding: 3px 8px 3px 16px; }
.problems-jump { flex: 1; min-width: 0; text-align: left; border: 0; background: none; color: inherit; cursor: pointer; overflow-wrap: anywhere; }
.problems-jump small { display: block; color: var(--chrome-text-muted); }
.problems-fix { flex: none; }
.problems-finding[data-severity="error"] strong { color: var(--fg-error); }
.problems-finding[data-severity="warning"] strong { color: var(--orange-2); }
:global(body.dark) .problems-finding[data-severity="error"] strong { color: var(--bg-error); }
:global(body.dark) .problems-finding[data-severity="warning"] strong { color: var(--orange-0); }
</style>
