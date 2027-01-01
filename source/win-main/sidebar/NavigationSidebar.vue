<template>
  <div
    id="navigation-sidebar"
    ref="sidebar"
    :data-view="view.id"
  >
    <ViewContainer
      v-if="view.id === 'explorer'"
      ref="explorerContainer"
      :sections="explorerSections"
      :counts="explorerCounts"
    >
      <template #files>
        <FileManager
          :window-id="props.windowId"
          @jump-to-line="emit('jump-to-line', $event)"
        />
      </template>
      <template #outline>
        <ToCTab
          @jump-to-line="emit('jump-to-active-line', $event)"
          @move-section="emit('move-section', $event)"
        />
      </template>
      <template #book>
        <QuartoBookOutline
          v-if="book !== undefined"
          :root-path="book.path"
          :navigation="book.navigation"
          :active-item="activeFilePath"
          @jump="emit('jump-to-line', $event)"
        />
      </template>
    </ViewContainer>
    <div
      v-else-if="view.id === 'search'"
      class="sidebar-search-view"
    >
      <SearchView
        ref="globalSearch"
        :window-id="props.windowId"
        @open-match="emit('open-range', $event)"
      />
    </div>
    <ViewContainer
      v-else-if="view.id === 'problems'"
      ref="problemsContainer"
      :sections="problemsSections"
    >
      <template #problems>
        <ProblemsView
          @navigate="emit('open-range', $event)"
          @count="emit('problems-count', $event)"
        />
      </template>
    </ViewContainer>
    <ViewContainer
      v-else
      ref="referencesContainer"
      :sections="referencesSections"
    >
      <template #citations>
        <ReferencesTab />
      </template>
      <template #relatedFiles>
        <RelatedFilesTab />
      </template>
    </ViewContainer>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        NavigationSidebar
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The drawer beside the activity bar (D9): it shows the one
 *                  view the config names (ui.sidebarView) and nothing else.
 *                  The Explorer stacks the file tree with Outline and Book
 *                  as collapsible sections below it; the References view
 *                  stacks the active file's citations with its related
 *                  files; the Search view is the workspace search. Every
 *                  reveal (a shortcut, a menu item, a jump) lands here:
 *                  it opens the drawer, names the view, expands the section
 *                  and focuses what was asked.
 *
 * END HEADER
 */

import type { SectionMove } from "@common/modules/markdown-editor/commands/move-section";
import { holdKeys } from "@common/util/type-ahead";
import type { ProjectNavigationItem } from "@dts/common/fsal";
import type { SidebarSectionId } from "@dts/common/sidebar-views";
import { projectRootForPath } from "source/common/util/explorer-ordering";
import {
  useConfigStore,
  useDocumentTreeStore,
  useWindowStateStore,
  useWorkspaceStore,
} from "source/pinia";
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import FileManager from "../file-manager/FileManager.vue";
import QuartoBookOutline from "../file-manager/QuartoBookOutline.vue";
import ProblemsView from "./ProblemsView.vue";
import ReferencesTab from "./ReferencesTab.vue";
import RelatedFilesTab from "./RelatedFilesTab.vue";
import SearchView from "./SearchView.vue";
import { type RevealTarget, sidebarSection, sidebarView } from "./sidebar-views";
import ToCTab from "./ToCTab.vue";
import ViewContainer from "./ViewContainer.vue";

const props = defineProps<{ windowId: string }>();

const emit = defineEmits<{
  /** A jump into a named document (the tree, the book). */
  (e: "jump-to-line", target: { filePath: string; line: number }): void;
  /** A problem, or a match of the workspace search. */
  (e: "open-range", target: { path: string; from: number; to: number }): void;
  /** A jump within the active document (the outline). */
  (e: "jump-to-active-line", line: number): void;
  (e: "move-section", move: SectionMove): void;
  (e: "problems-count", count: number): void;
}>();

const configStore = useConfigStore();
const documentTreeStore = useDocumentTreeStore();
const windowStateStore = useWindowStateStore();
const workspaceStore = useWorkspaceStore();

interface GlobalSearchHandle {
  focusQueryInput: () => void;
  startSearch: (terms: string) => void;
}
interface ViewContainerHandle {
  setCollapsed: (id: SidebarSectionId, collapsed: boolean) => void;
}

const globalSearch = ref<GlobalSearchHandle | null>(null);
const explorerContainer = ref<ViewContainerHandle | null>(null);
const referencesContainer = ref<ViewContainerHandle | null>(null);
const problemsContainer = ref<ViewContainerHandle | null>(null);

const sidebar = useTemplateRef<HTMLElement>("sidebar");
const view = computed(() => sidebarView(configStore.config.ui.sidebarView));

// A view that goes away with the keyboard in it gives it to the document, as
// the whole side bar does. A reveal of the search then takes it from there.
watch(
  () => view.value.id,
  () => {
    const leafId = documentTreeStore.lastLeafId;
    if (leafId !== undefined && sidebar.value?.contains(document.activeElement) === true) {
      documentTreeStore.focusPane(leafId);
    }
  },
);

const activeFilePath = computed(() => documentTreeStore.lastLeafActiveFile?.path);

/** The Project of the active document, when that Project is a Quarto book. */
const book = computed<{ path: string; navigation: ProjectNavigationItem[] } | undefined>(() => {
  const activePath = activeFilePath.value;
  if (activePath === undefined) {
    return undefined;
  }
  const directory = projectRootForPath(activePath, workspaceStore.projectDirectories);
  const manifest = directory?.settings.project?.manifest;
  if (directory === undefined || manifest?.kind !== "quarto") {
    return undefined;
  }
  return { path: directory.path, navigation: manifest.navigation };
});

/** The Explorer's sections; Book only while the active file is in a Quarto book. */
const explorerSections = computed(() =>
  sidebarView("explorer")
    .sections.filter((id) => id !== "book" || book.value !== undefined)
    .map(sidebarSection),
);

const referencesSections = computed(() => sidebarView("references").sections.map(sidebarSection));
const problemsSections = computed(() => sidebarView("problems").sections.map(sidebarSection));

const explorerCounts = computed<Partial<Record<SidebarSectionId, number>>>(() => {
  const toc = windowStateStore.tableOfContents;
  return toc === undefined ? {} : { outline: toc.length };
});

/** Opens the drawer on the target's view, expands its section, and puts the focus where asked. */
async function reveal(target: RevealTarget): Promise<void> {
  if (target.focus === "none") {
    await show(target);
    return;
  }
  // The keys after this one are for the field that the reveal ends in.
  await holdKeys(async () => {
    await show(target);
    (await searchView()).focusQueryInput();
  });
}

async function show(target: RevealTarget): Promise<void> {
  configStore.setConfigValue("ui.sidebarView", target.view);
  windowStateStore.setPaneVisible("window.fileManagerVisible", true);
  await nextTick();
  if (target.section !== undefined) {
    const container =
      target.view === "explorer"
        ? explorerContainer.value
        : target.view === "problems"
          ? problemsContainer.value
          : referencesContainer.value;
    if (container === null) {
      throw new Error(
        `The ${target.view} view holds no section container after the drawer was revealed, so ` +
          `its ${target.section} section cannot be expanded. The container comes from the ref on ` +
          "ViewContainer in this template; a view that carries sections has to render one.",
      );
    }
    container.setCollapsed(target.section, false);
  }
}

/**
 * The Search view, once it is in the document. Revealing it is a config
 * write, and the view it swaps in mounts over the renders that follow, so
 * the handle is not there the moment the write returns. A view that never
 * arrives is not a search that found nothing: the gesture is dropped, and
 * the person who asked for it is told nothing.
 */
async function searchView(): Promise<GlobalSearchHandle> {
  for (let attempt = 0; attempt < 5 && globalSearch.value === null; attempt++) {
    await nextTick();
  }
  const handle = globalSearch.value;
  if (handle === null) {
    throw new Error(
      "The Search view did not mount within five ticks of the drawer being revealed: " +
        `ui.sidebarView is ${configStore.config.ui.sidebarView} and window.fileManagerVisible is ` +
        `${String(configStore.config.window.fileManagerVisible)}. The handle is the SearchView ref ` +
        "in this component; fix what the reveal writes, or what this template renders for it.",
    );
  }
  return handle;
}

/**
 * Reveals the Search view and runs a search for the terms of a link or of a tag
 * that the author followed in the text. The author types on in the document, as
 * after `gf` in Vim, so the view does not take the keyboard.
 */
async function startSearch(terms: string): Promise<void> {
  await show({ view: "search", focus: "none" });
  (await searchView()).startSearch(terms);
}

defineExpose({ reveal, startSearch });
</script>

<style lang="less">
#navigation-sidebar {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
  color: var(--chrome-text);
  font-size: var(--chrome-font-size);

  .sidebar-search-view {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
  }
}
</style>
