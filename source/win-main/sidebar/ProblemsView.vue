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
      <div v-if="grouping === 'document'">
        <details
          v-for="document in visibleDocuments"
          :key="document.path"
          :open="visibleDocuments.length <= 30"
          class="problems-group"
        >
          <summary>{{ document.name }} <span>{{ document.counts.error }} errors · {{ document.counts.warning }} warnings · {{ document.counts.info }} info</span><span v-if="document.state === 'stale'"> · Stale</span></summary>
          <div
            v-for="finding in filtered(document.diagnostics)"
            :key="`${finding.rule}:${finding.from}:${finding.to}:${finding.message}`"
            class="problems-finding"
            :data-severity="finding.severity"
          >
            <button
              type="button"
              class="problems-jump"
              @click="emit('navigate', { path: document.path, from: finding.from, to: finding.to })"
            >
              <strong>{{ finding.severity }}</strong> {{ finding.message }}
              <small>{{ finding.rule }} · {{ finding.line }}:{{ finding.column }}</small>
            </button>
            <button
              v-if="finding.fix !== null && document.state === 'current'"
              type="button"
              class="problems-fix"
              :title="finding.fix.title"
              @click="applyFix(document, finding)"
            >
              Fix
            </button>
          </div>
        </details>
      </div>
      <div v-else>
        <details
          v-for="group in ruleGroups"
          :key="group.rule"
          open
          class="problems-group"
        >
          <summary>{{ group.rule }} <span>{{ group.findings.length }}</span></summary>
          <div
            v-for="entry in group.findings"
            :key="`${entry.document.path}:${entry.finding.from}:${entry.finding.message}`"
            class="problems-finding"
            :data-severity="entry.finding.severity"
          >
            <button
              type="button"
              class="problems-jump"
              @click="emit('navigate', { path: entry.document.path, from: entry.finding.from, to: entry.finding.to })"
            >
              <strong>{{ entry.finding.severity }}</strong> {{ entry.finding.message }}
              <small>{{ entry.document.name }} · {{ entry.finding.line }}:{{ entry.finding.column }}<span v-if="entry.document.state === 'stale'"> · Stale</span></small>
            </button>
            <button
              v-if="entry.finding.fix !== null && entry.document.state === 'current'"
              type="button"
              class="problems-fix"
              :title="entry.finding.fix.title"
              @click="applyFix(entry.document, entry.finding)"
            >
              Fix
            </button>
          </div>
        </details>
      </div>
      <details
        v-if="failed.length"
        open
        class="problems-group"
        data-problems-failed
      >
        <summary>{{ failed.length }} not linted</summary>
        <div class="problems-not-run">
          <button
            type="button"
            data-problems-retry
            @click="retry"
          >
            Try again
          </button>
        </div>
        <div
          v-for="document in failed"
          :key="document.path"
          class="problems-finding"
        >
          <button
            type="button"
            class="problems-jump problems-unlinted"
            :title="document.path"
            @click="emit('navigate', { path: document.path, from: 0, to: 0 })"
          >
            {{ document.name }}
            <small>{{ document.cause }}</small>
          </button>
        </div>
      </details>
      <details
        v-if="pending.length"
        open
        class="problems-group"
        data-problems-pending
      >
        <summary>{{ pending.length }} pending</summary>
        <div
          v-for="document in pending"
          :key="document.path"
          class="problems-state"
          :title="document.path"
        >
          {{ document.name }}
        </div>
      </details>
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
import { useDocumentTreeStore, useWorkspaceStore } from "source/pinia";
import { computed, onMounted, onUnmounted, ref, shallowReactive, watch } from "vue";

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

const weight: Record<ProblemSeverity, number> = { info: 0, warning: 1, error: 2 };
function filtered(findings: ProblemFinding[]): ProblemFinding[] {
  return findings.filter((finding) => weight[finding.severity] >= weight[minimumSeverity.value]);
}
const visibleDocuments = computed(() =>
  documents.value.filter((document) => filtered(document.diagnostics).length > 0),
);
/** A workspace with a document that was not linted is not without problems. */
const nothingToReport = computed(
  () =>
    visibleDocuments.value.length === 0 &&
    pending.value.length === 0 &&
    failed.value.length === 0 &&
    queueStopped.value === null,
);
const ruleGroups = computed(() => {
  const groups = new Map<string, { document: ProblemDocument; finding: ProblemFinding }[]>();
  for (const document of visibleDocuments.value) {
    for (const finding of filtered(document.diagnostics)) {
      const list = groups.get(finding.rule) ?? [];
      list.push({ document, finding });
      groups.set(finding.rule, list);
    }
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([rule, findings]) => ({ rule, findings }));
});
const count = computed(() =>
  documents.value.reduce((total, document) => total + document.diagnostics.length, 0),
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
#problems-view { height: 100%; overflow: auto; color: var(--chrome-text); }
.problems-controls { display: flex; flex-wrap: wrap; gap: 4px; padding: 8px; }
.problems-controls select, .problems-controls button { max-width: 100%; font: inherit; }
.problems-state { padding: 8px; color: var(--chrome-text-muted); }
.problems-not-run { padding: 8px; }
.problems-not-run p { margin: 4px 0 8px; color: var(--chrome-text-muted); overflow-wrap: anywhere; }
.problems-not-run button { font: inherit; }
.problems-group { border-top: 1px solid var(--chrome-border); }
.problems-group summary { padding: 7px 8px; cursor: pointer; overflow-wrap: anywhere; }
.problems-group summary span { color: var(--chrome-text-muted); }
.problems-finding { display: flex; align-items: start; gap: 4px; padding: 3px 8px 3px 16px; }
.problems-jump { flex: 1; min-width: 0; text-align: left; border: 0; background: none; color: inherit; cursor: pointer; overflow-wrap: anywhere; }
.problems-jump small { display: block; color: var(--chrome-text-muted); }
.problems-fix { flex: none; }
.problems-finding[data-severity="error"] strong { color: var(--fg-error); }
.problems-finding[data-severity="warning"] strong { color: var(--orange-2); }
:global(body.dark) .problems-finding[data-severity="error"] strong { color: var(--bg-error); }
:global(body.dark) .problems-finding[data-severity="warning"] strong { color: var(--orange-0); }
</style>
