/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useWindowState
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This model manages the state for any given main window, i.e.
 *                  values that represent volatile configuration of the window
 *                  UI or UX without affecting other state managers.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { mergeSortedByDocumentPath } from "@common/util/merge-sorted-by-document-path";
import type { CitationSource } from "@common/util/rendered-citations";
import type { QuickTexCatalogue } from "@dts/common/quicktex";
import type { SnippetCatalogue, SnippetFileDiagnostic, UserSnippet } from "@dts/common/snippets";
import { defineStore } from "pinia";
import type { DocumentInfo } from "source/common/modules/markdown-editor";
import type { ToCEntry } from "source/common/modules/markdown-editor/util/table-of-contents";
import type { PhraseDictionaryEntry } from "source/common/util/phrase-dictionary";
import type { FileSearchResult, SearchQuery } from "source/workspace-service/search/ipc-contract";
import { computed, type Ref, ref, shallowRef, watch } from "vue";
import { useConfigStore } from "./config";

const ipcRenderer = window.ipc;

async function updateSnippets(
  snippets: Ref<UserSnippet[]>,
  diagnostics: Ref<SnippetFileDiagnostic[]>,
): Promise<void> {
  const catalogue: SnippetCatalogue = await ipcRenderer.invoke("assets-provider", {
    command: "list-snippets",
  });
  snippets.value = catalogue.snippets;
  diagnostics.value = catalogue.diagnostics;
}

async function updateQuickTex(quickTex: Ref<QuickTexCatalogue>): Promise<void> {
  quickTex.value = await ipcRenderer.invoke("assets-provider", { command: "get-quicktex" });
}

async function updatePhraseCompletions(phrases: Ref<PhraseDictionaryEntry[]>): Promise<void> {
  phrases.value = await ipcRenderer.invoke("assets-provider", {
    command: "list-phrase-completions",
  });
}

/** The text of a document and the text that its file has. */
export interface DiskComparison {
  filePath: string;
  disk: string;
  editor: string;
}

/** The saved setting that holds whether a pane of the main window is shown. */
export type PaneSetting = "window.fileManagerVisible" | "window.sidebarVisible";

export const useWindowStateStore = defineStore("window-state", () => {
  const configStore = useConfigStore();
  const isFullscreen = ref(false);
  const uncollapsedDirectories = ref<string[]>([
    ...configStore.config.fileManager.expandedDirectories,
  ]);
  const distractionFreeMode = ref<undefined | string>(undefined);
  // Distraction-free mode is a state of this window. The saved pane settings
  // are the arrangement of the author: the mode hides the panes without a
  // change of them, so a quit in the mode saves the panes of the author.
  const navigationSidebarShown = computed(
    () => configStore.config.window.fileManagerVisible && distractionFreeMode.value === undefined,
  );
  const annotationPanelShown = computed(
    () => configStore.config.window.sidebarVisible && distractionFreeMode.value === undefined,
  );

  /** Shows or hides a pane of the window. A pane that is shown ends distraction-free mode. */
  function setPaneVisible(setting: PaneSetting, visible: boolean): void {
    if (visible) {
      distractionFreeMode.value = undefined;
    }
    configStore.setConfigValue(setting, visible);
  }
  const activeDocumentInfo = ref<undefined | DocumentInfo>(undefined);
  /** The document that the window compares with its file, while it does. */
  const diskComparison = shallowRef<DiskComparison | undefined>(undefined);
  // The row of the file manager that the author went to last; undefined when
  // the author worked in the editor after it. It says what "here" means for the
  // desktop actions and for a new file. The focus of the window does not count:
  // the command launcher takes it, and it comes back to the editor by itself.
  const desktopFocusPath = ref<string | undefined>(undefined);
  const tableOfContents = ref<ToCEntry[] | undefined>(undefined);
  /** What renders the citations in the headings of the active document. */
  const citationSource = shallowRef<CitationSource | undefined>(undefined);
  const snippets = ref<UserSnippet[]>([]);
  const snippetDiagnostics = ref<SnippetFileDiagnostic[]>([]);
  const quickTex = ref<QuickTexCatalogue>({
    prose: {},
    math: {},
    excludeChars: ["{", "(", "["],
    sourceFile: "",
    problem: undefined,
  });
  const phraseCompletions = ref<PhraseDictionaryEntry[]>([]);

  // Expanded Explorer rows are view state, but unlike transient search text
  // they are part of how the user arranged the workspace and should survive a
  // relaunch. Persist the exact absolute paths the tree already uses as its
  // identity; stale paths are harmless and naturally disappear from the view.
  watch(
    uncollapsedDirectories,
    (paths) => {
      configStore.setConfigValue("fileManager.expandedDirectories", [...paths]);
    },
    { deep: true },
  );

  /**
   * The workspace search's results, one entry per file that matched, in the
   * order the provider read them. The Search view fills this and draws from
   * it. The editor marks the matches of the query in a document of the results.
   */
  const searchResults = shallowRef<FileSearchResult[]>([]);
  /** The query that found the results, or finds them now. */
  const searchResultsQuery = shallowRef<SearchQuery | null>(null);
  let pendingSearchResults: FileSearchResult[] = [];
  let searchPublishFrame: number | undefined;

  function mergeSearchResults(incoming: FileSearchResult[]): void {
    searchResults.value = mergeSortedByDocumentPath(searchResults.value, incoming);
  }

  function flushSearchResults(): void {
    if (searchPublishFrame !== undefined) {
      cancelAnimationFrame(searchPublishFrame);
      searchPublishFrame = undefined;
    }
    const incoming = pendingSearchResults;
    pendingSearchResults = [];
    mergeSearchResults(incoming);
  }

  function addSearchResult(result: FileSearchResult): void {
    pendingSearchResults.push(result);
    if (searchPublishFrame === undefined) {
      searchPublishFrame = requestAnimationFrame(() => {
        searchPublishFrame = undefined;
        const incoming = pendingSearchResults;
        pendingSearchResults = [];
        mergeSearchResults(incoming);
      });
    }
  }

  /** Drops the results of the last search, for those of another query. */
  function clearSearchResults(query: SearchQuery): void {
    if (searchPublishFrame !== undefined) {
      cancelAnimationFrame(searchPublishFrame);
      searchPublishFrame = undefined;
    }
    pendingSearchResults = [];
    searchResults.value = [];
    searchResultsQuery.value = query;
  }

  // Snippets
  ipcRenderer.on("assets-provider", (event, what) => {
    if (what === "snippets-updated") {
      updateSnippets(snippets, snippetDiagnostics).catch((e) => reportError(e));
    } else if (what === "quicktex-updated") {
      updateQuickTex(quickTex).catch((e) => reportError(e));
    } else if (what === "phrase-completions-updated") {
      updatePhraseCompletions(phraseCompletions).catch((e) => reportError(e));
    }
  });

  updateSnippets(snippets, snippetDiagnostics).catch((e) => reportError(e));
  updateQuickTex(quickTex).catch((e) => reportError(e));
  updatePhraseCompletions(phraseCompletions).catch((e) => reportError(e));

  ipcRenderer.on("window-controls", (event, { command, payload }) => {
    if (command === "fullscreen") {
      isFullscreen.value = payload;
    }
  });

  return {
    diskComparison,
    uncollapsedDirectories,
    distractionFreeMode,
    navigationSidebarShown,
    annotationPanelShown,
    setPaneVisible,
    activeDocumentInfo,
    desktopFocusPath,
    tableOfContents,
    citationSource,
    searchResults,
    searchResultsQuery,
    addSearchResult,
    flushSearchResults,
    clearSearchResults,
    snippets,
    snippetDiagnostics,
    quickTex,
    phraseCompletions,
    isFullscreen,
  };
});
