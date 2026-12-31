<template>
  <div
    id="file-tree"
    ref="rootElement"
    role="region"
    aria-label="File Tree"
    :class="{ 'hidden': !isVisible }"
    :aria-hidden="!isVisible"
    @scroll="readScrollPosition"
    @dragstart="dragging = true"
    @dragend="dragging = false"
  >
    <template v-if="rootDescriptors.length > 0">
      <div
        v-if="pathMatches?.complete === false"
        class="search-state"
        role="status"
      >
        {{ searchingMessage }}
      </div>
      <div
        v-else-if="pathMatches?.matches.length === 0"
        class="empty-tree"
      >
        <div class="info">
          {{ noResultsMessage }}
        </div>
      </div>

      <template v-if="getFiles.length > 0">
        <div
          id="directories-files-header"
          :title="showFilesSection ? hideFilesLabel : showFilesLabel"
          @click="toggleSection('fileManagerShowFiles')"
          @contextmenu="fileRootContextMenu"
        >
          <cds-icon
            role="presentation"
            shape="angle"
            :direction="showFilesSection ? 'down' : 'right'"
          />

          <cds-icon
            v-if="platform !== 'darwin'"
            shape="file"
            role="presentation"
          />

          {{ fileSectionHeading }}

          <cds-icon
            role="presentation"
            shape="ellipsis-horizontal"
            class="root-settings"
            @click.stop="fileRootContextMenu"
          />
        </div>

        <template v-if="showFilesSection">
          <RecycleScroller
            ref="fileScroller"
            v-slot="{ item: row, active }"
            key-field="key"
            :items="fileRows"
            :item-size="rowHeight"
            :page-mode="true"
            :disable-transform="true"
          >
            <TreeItem
              v-if="active || dragging"
              v-bind="itemProps(row)"
              @toggle-file-list="emit('toggle-file-list')"
            />
          </RecycleScroller>
        </template>
      </template>

      <template v-if="hasWorkspaceRoots">
        <div
          id="directories-dirs-header"
          :title="showWorkspacesSection ? hideWorkspacesLabel : showWorkspacesLabel"
          @click="toggleSection('fileManagerShowWorkspaces')"
          @contextmenu="workspaceRootContextMenu"
        >
          <cds-icon
            role="presentation"
            shape="angle"
            :direction="showWorkspacesSection ? 'down' : 'right'"
          />

          <cds-icon
            v-if="platform !== 'darwin'"
            shape="tree-view"
            role="presentation"
          />

          {{ workspaceSectionHeading }}

          <cds-icon
            ref="workspacesContextMenuButton"
            role="presentation"
            shape="ellipsis-horizontal"
            class="root-settings"
            @click.stop="workspaceRootContextMenu"
          />
        </div>

        <template v-if="showWorkspacesSection">
          <!-- The folder of the rows on top stays in view, in place of its own
          row, while the author scrolls through its content. -->
          <div v-if="pinnedItem !== undefined" v-show="pinnedRow !== undefined" class="pinned-folder">
            <TreeItem
              v-bind="itemProps(pinnedItem)"
              @toggle-file-list="emit('toggle-file-list')"
            />
          </div>
          <RecycleScroller
            ref="workspaceScroller"
            v-slot="{ item: row, active }"
            key-field="key"
            :items="workspaceRows"
            :item-size="rowHeight"
            :page-mode="true"
            :disable-transform="true"
          >
            <TreeItem
              v-if="(active || dragging) && (dragging || row.key !== pinnedRow?.key)"
              v-bind="itemProps(row)"
              @toggle-file-list="emit('toggle-file-list')"
            />
          </RecycleScroller>
        </template>
      </template>
    </template>
    <template v-else-if="workspaceStore.rootsAreRead">
      <div
        class="empty-tree"
        @click="requestOpenRoot"
      >
        <div class="info">
          {{ noRootsMessage }}
        </div>
      </div>
    </template>
  </div>

  <PopoverWrapper
    v-if="workspacesContextMenuButton !== null && showSortingPopover"
    :target="workspacesContextMenuButton"
    :placement-priorities="[ 'right', 'below' ]"
    @close="showSortingPopover = false"
  >
    <h4>Sort workspaces</h4>
    <p>Drag and drop to sort workspaces manually.</p>
    <ul id="workspaces-drag-list">
      <li
        v-for="ws in getDirectories"
        :key="ws.path"
        :data-path="ws.path"
        draggable="true"
        @dragstart="startDragging"
        @dragover="dragOver"
        @drop="drop"
      >
        <cds-icon shape="bars" />
        {{ ws.name }}
      </li>
    </ul>
    <p v-if="configStore.config.fileManager.sortWorkspacesManually">
      <ButtonControl
        :label="autoSortButtonLabel"
        @click="configStore.setConfigValue('fileManager.sortWorkspacesManually', false)"
      />
    </p>
  </PopoverWrapper>

  <PopoverWrapper
    v-if="metadataKeyRequest !== null && metadataDirectory !== undefined"
    :target="metadataKeyRequest.anchor"
    :placement-priorities="[ 'right', 'below' ]"
    @close="closeMetadataKeyEditor"
  >
    <div class="explorer-metadata-popover">
      <h4>{{ metadataFieldHeading }}</h4>
      <TextControl
        v-model="metadataKeyDraft"
        name="explorer-metadata-key"
        :label="metadataFieldLabel"
        placeholder="date"
        @confirm="commitMetadataKey"
      />
      <ButtonControl
        :label="applyLabel"
        @click="commitMetadataKey"
      />
    </div>
  </PopoverWrapper>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FileTree
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Displays the open files and workspaces as a tree. The tree
 *                  reads the children of the open folders and renders the
 *                  rows in view.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { isInWorkspaces } from "@common/util/workspace-membership";
import { isAtOrInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import showPopupMenu, {
  type AnyMenuItem,
} from "source/common/modules/window-register/application-menu-helper";
import ButtonControl from "source/common/vue/form/elements/ButtonControl.vue";
import TextControl from "source/common/vue/form/elements/TextControl.vue";
import PopoverWrapper from "source/common/vue/PopoverWrapper.vue";
import {
  useConfigStore,
  useDescriptors,
  useDocumentTreeStore,
  useFolderChildren,
  useIgnoreRulesStore,
  usePathMatches,
  useWindowStateStore,
  useWorkspaceStore,
} from "source/pinia";
import type { AnyDescriptor, DirDescriptor } from "source/types/common/fsal";
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { RecycleScroller } from "vue-virtual-scroller";
import TreeItem from "./TreeItem.vue";
import { type ExplorerRow, explorerRows, ownerOf, useExplorerOrder } from "./util/explorer-rows";
import {
  explorerViewItems,
  handleExplorerMenuChoice,
  metadataKeyRequest,
  setMetadataKey,
} from "./util/explorer-view-menu";
import { closeRoots, openNameField } from "./util/item-composable";
import { closeFieldsWithoutRow, isShown, nameFieldsOf, setRowRevealer } from "./util/name-fields";
import { newDirectoryRequest } from "./util/new-directory-request";

const ipcRenderer = window.ipc;

const props = defineProps<{
  isVisible: boolean;
  filterQuery: string;
  filePickerActive: boolean;
  windowId: string;
}>();

const emit = defineEmits<(e: "toggle-file-list") => void>();

// The height of a row and of the bar on top of the workspaces, in pixels:
// --chrome-row-height and --chrome-section-height of the theme
const ROW_HEIGHT = 30;
const SECTION_HEIGHT = 28;

// The key of the row that the keyboard navigation is on
const activeKey = ref<string | undefined>(undefined);
const rootElement = ref<HTMLDivElement | null>(null);

/** What the tree uses of a virtual scroller */
interface Scroller {
  $el: HTMLElement;
  findItemIndex: (offset: number) => number;
  getItemOffset: (index: number) => number;
}
const fileScroller = shallowRef<Scroller | null>(null);
const workspaceScroller = shallowRef<Scroller | null>(null);
// The rows of a drag movement stay in the document until it ends: without its
// source element the end of the movement would reach no listener.
const dragging = ref(false);

const workspacesContextMenuButton = ref<HTMLElement | null>(null);
const showSortingPopover = ref(false);
const metadataKeyDraft = ref("date");

const workspaceStore = useWorkspaceStore();
const windowStateStore = useWindowStateStore();
const documentTreeStore = useDocumentTreeStore();
const configStore = useConfigStore();
const ignoreRulesStore = useIgnoreRulesStore();

const rootDescriptors = computed(() => workspaceStore.rootDescriptors);
const hasWorkspaceRoots = computed(() => {
  return rootDescriptors.value.some((desc) => desc.type === "directory");
});

const lastLeafId = computed(() => documentTreeStore.lastLeafId);
const selectedFile = computed(() => documentTreeStore.lastLeafActiveFile);
const selectedDir = computed(() => configStore.config.openDirectory);

const platform = process.platform;
const fileSectionHeading = trans("Files");
const workspaceSectionHeading = trans("Workspaces");
const noRootsMessage = trans("No open files or folders");
const noResultsMessage = trans("No results");
const searchingMessage = trans("Searching…");
const hideFilesLabel = trans("Hide files");
const showFilesLabel = trans("Show files");
const hideWorkspacesLabel = trans("Hide workspaces");
const showWorkspacesLabel = trans("Show workspaces");
const autoSortButtonLabel = trans("Switch to automatic sorting");
const metadataFieldHeading = trans("Sort by metadata field");
const metadataFieldLabel = trans("Metadata field");
const applyLabel = trans("Apply");

// The paths that the filter or the file picker shows; undefined without both
const pathMatches = usePathMatches(() => {
  const query = props.filterQuery.trim().toLowerCase();
  return query === "" && !props.filePickerActive
    ? undefined
    : { query, filesOnly: props.filePickerActive };
});
const matchingPaths = computed(() =>
  pathMatches.value === undefined ? undefined : new Set(pathMatches.value.matches),
);
/** The matches and the folders on the way to them, by their folder */
const matchingChildren = computed(() => {
  if (pathMatches.value === undefined) {
    return undefined;
  }
  const byFolder = new Map<string, AnyDescriptor[]>();
  for (const descriptor of pathMatches.value.descriptors) {
    const siblings = byFolder.get(descriptor.dir);
    if (siblings === undefined) {
      byFolder.set(descriptor.dir, [descriptor]);
    } else {
      siblings.push(descriptor);
    }
  }
  return byFolder;
});

// A search opens both sections, as it opens each folder on the way to a match.
const isSearching = computed(() => pathMatches.value !== undefined);
const showFilesSection = computed(
  () => configStore.config.fileManagerShowFiles || isSearching.value,
);
const showWorkspacesSection = computed(
  () => configStore.config.fileManagerShowWorkspaces || isSearching.value,
);

function toggleSection(section: "fileManagerShowFiles" | "fileManagerShowWorkspaces"): void {
  if (!isSearching.value) {
    configStore.setConfigValue(section, !configStore.config[section]);
  }
}

// The folders that the author selected or asked to change
const namedFolders = useDescriptors(() =>
  [selectedDir.value, metadataKeyRequest.value?.path].filter(
    (path): path is string =>
      typeof path === "string" && isInWorkspaces(path, configStore.config.app),
  ),
);

/**
 * The folder that the view items of the Workspaces menu change: the selected
 * folder, or the workspace when only one is open. The menu names it.
 */
const selectedFolder = computed<DirDescriptor | undefined>(() => {
  const selected = namedFolders.value.get(selectedDir.value ?? "");
  if (selected?.type === "directory") {
    return selected;
  }
  const roots = getDirectories.value;
  return roots.length === 1 ? roots[0] : undefined;
});

const metadataDirectory = computed<DirDescriptor | undefined>(() => {
  const request = metadataKeyRequest.value;
  if (request === null) return undefined;
  const descriptor = namedFolders.value.get(request.path);
  return descriptor?.type === "directory" ? descriptor : undefined;
});

// Each request starts from the field of its folder.
watch([metadataKeyRequest, () => metadataDirectory.value?.path], () => {
  const directory = metadataDirectory.value;
  if (directory !== undefined) {
    const key = directory.settings.explorer.sortMetadataKey;
    metadataKeyDraft.value = key === "" || key === "zettlr-order_" ? "date" : key;
  }
});

const getFiles = computed(() => {
  // NOTE: These are the root files. We'll only allow Markdown and code files here.
  return rootDescriptors.value.filter(
    (desc) =>
      (desc.type === "file" || desc.type === "code") &&
      matchingPaths.value?.has(desc.path) !== false,
  );
});

const getDirectories = computed(() => {
  const roots = rootDescriptors.value.filter((desc) => desc.type === "directory");
  const matches = pathMatches.value;
  if (matches === undefined) {
    return roots;
  }
  // The index gives each folder on the way to a match, a workspace too.
  const shown = new Set(matches.descriptors.map((descriptor) => descriptor.path));
  return roots.filter((root) => shown.has(root.path));
});

function nameCounts(descriptors: AnyDescriptor[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const descriptor of descriptors) {
    counts.set(descriptor.name, (counts.get(descriptor.name) ?? 0) + 1);
  }
  return counts;
}

const fileNameCounts = computed(() => nameCounts(getFiles.value));
const directoryNameCounts = computed(() => nameCounts(getDirectories.value));

const uncollapsed = computed(() => new Set(windowStateStore.uncollapsedDirectories));
// The thin and expanded modes list only folders in the tree.
const order = useExplorerOrder(() => configStore.config.fileManagerMode !== "combined");

/** The folders whose children the tree shows and therefore reads */
const openFolders = shallowRef<readonly string[]>([]);
const folderChildren = useFolderChildren(() => openFolders.value);

function childrenOf(directory: DirDescriptor): readonly AnyDescriptor[] | undefined {
  if (matchingChildren.value !== undefined) {
    return matchingChildren.value.get(directory.path) ?? [];
  }
  return uncollapsed.value.has(directory.path)
    ? (folderChildren.value.get(directory.path) ?? [])
    : undefined;
}

const fileRows = computed(() => explorerRows(getFiles.value, childrenOf, order.value));
const workspaceRows = computed(() => explorerRows(getDirectories.value, childrenOf, order.value));

// A folder is read when its row is open, so a folder that the author closed
// together with its parent costs nothing.
watch(
  workspaceRows,
  (rows) => {
    if (pathMatches.value === undefined) {
      openFolders.value = rows.filter((row) => row.open).map((row) => row.item.path);
    }
  },
  { immediate: true },
);

/** Every row that the tree shows, from top to bottom */
const shownRows = computed(() => [
  ...(showFilesSection.value ? fileRows.value : []),
  ...(showWorkspacesSection.value ? workspaceRows.value : []),
]);

// A root file takes the name display of its folder when that one is listed.
const rootFileFolders = useDescriptors(() =>
  getFiles.value
    .map((file) => file.dir)
    .filter((folder) => isInWorkspaces(folder, configStore.config.app)),
);

function itemProps(row: ExplorerRow) {
  const { item, depth, open } = row;
  const folder = rootFileFolders.value.get(item.dir);
  const counts = item.type === "directory" ? directoryNameCounts.value : fileNameCounts.value;
  return {
    item,
    depth,
    open,
    owner: ownerOf(row) ?? (folder?.type === "directory" ? folder : undefined),
    matchingChildren: matchingChildren.value === undefined ? undefined : row.children,
    active: activeKey.value === row.key,
    hasDuplicateName: depth === 0 && (counts.get(item.name) ?? 0) > 1,
    windowId: props.windowId,
  };
}

const nameFields = nameFieldsOf("tree");

/** A row with the name field of a new file or folder shows it on a second line. */
function rowHeight(row: ExplorerRow): number {
  const field = nameFields.get(row.item.path);
  return field === undefined || field.kind === "rename" ? ROW_HEIGHT : 2 * ROW_HEIGHT;
}

// A name field belongs to a row of the tree, in view or not.
watch(shownRows, (rows) => {
  if (nameFields.size > 0) {
    const paths = new Set(rows.map((row) => row.item.path));
    closeFieldsWithoutRow("tree", (path) => paths.has(path));
  }
});

// "New directory…" opens the name field of the selected folder only.
watch(
  newDirectoryRequest,
  (directoryPath) => {
    const row = shownRows.value.find((candidate) => candidate.item.path === directoryPath);
    if (row?.item.type === "directory") {
      openNameField("tree", row.item, "createDir");
      reveal(row);
    }
  },
  { flush: "sync" },
);

setRowRevealer("tree", (path) => {
  if (!props.isVisible || rootElement.value === null || !isShown(rootElement.value)) {
    return false;
  }
  const row = shownRows.value.find((candidate) => candidate.item.path === path);
  if (row !== undefined) {
    reveal(row);
  }
  return row !== undefined;
});
onBeforeUnmount(() => setRowRevealer("tree", undefined));

/** The distance from the first workspace row to the lower edge of the Workspaces bar */
const scrolledPast = ref(0);
function readScrollPosition(): void {
  const tree = rootElement.value;
  const scroller = workspaceScroller.value;
  scrolledPast.value =
    tree === null || scroller === null ? 0 : tree.scrollTop + SECTION_HEIGHT - startOf(scroller);
}
watch([shownRows, workspaceScroller], readScrollPosition, { flush: "post" });

/** The distance from the start of the tree to the first row of a list */
function startOf(scroller: Scroller): number {
  return scroller.$el.offsetTop;
}

/**
 * The open folder of the first row below the Workspaces bar, if its own row
 * is scrolled out of view.
 */
const pinnedRow = computed<ExplorerRow | undefined>(() => {
  const scroller = workspaceScroller.value;
  const position = scrolledPast.value;
  if (scroller === null || position <= 0 || workspaceRows.value.length === 0) {
    return undefined;
  }
  const first = workspaceRows.value.at(scroller.findItemIndex(position));
  const folder = first?.open === true ? first : first?.parent;
  if (folder === undefined) {
    return undefined;
  }
  const isAbove = scroller.getItemOffset(workspaceRows.value.indexOf(folder)) < position;
  return isAbove ? folder : undefined;
});

/** The last pinned folder stays in the document during a drag, like the other rows. */
const pinnedItem = computed<ExplorerRow | undefined>(
  (last) => pinnedRow.value ?? (dragging.value ? last : undefined),
);

/** Scrolls the tree as far as necessary to show a row. */
function reveal(row: ExplorerRow): void {
  // The lists take their new rows in the next update of the document.
  nextTick()
    .then(() => {
      const tree = rootElement.value;
      const index = [fileRows.value, workspaceRows.value].map((rows) =>
        rows.findIndex((candidate) => candidate.key === row.key),
      );
      const isFile = index[0] > -1;
      const scroller = isFile ? fileScroller.value : workspaceScroller.value;
      if (tree === null || scroller === null || (index[0] < 0 && index[1] < 0)) {
        return;
      }
      const top = startOf(scroller) + scroller.getItemOffset(isFile ? index[0] : index[1]);
      const bottom = top + rowHeight(row);
      // The Workspaces bar and the pinned folder cover the top of the tree.
      const covered = SECTION_HEIGHT + ROW_HEIGHT;
      if (top < tree.scrollTop + covered) {
        tree.scrollTo({ top: top - covered, behavior: "smooth" });
      } else if (bottom > tree.scrollTop + tree.clientHeight) {
        tree.scrollTo({ top: bottom - tree.clientHeight, behavior: "smooth" });
      }
    })
    .catch((err) => reportError(err));
}

const selectedFileRow = computed(() => {
  const file = selectedFile.value;
  return file === undefined
    ? undefined
    : shownRows.value.find((row) => row.item.path === file.path && row.item.type !== "directory");
});
const selectedDirRow = computed(() =>
  shownRows.value.find((row) => row.item.path === selectedDir.value),
);

// The selected row comes into view when the selection changes, and when the
// tree reads the folder that has the row.
watch(
  () => selectedFileRow.value?.key,
  () => {
    if (selectedFileRow.value !== undefined) {
      reveal(selectedFileRow.value);
    }
  },
  { immediate: true },
);
watch(
  () => selectedDirRow.value?.key,
  () => {
    const row = selectedDirRow.value;
    const file = selectedFileRow.value;
    // The selection of a file selects its folder too, and the file is in view.
    if (row !== undefined && !(file && isAtOrInsideRoot(file.item.path, row.item.path))) {
      reveal(row);
    }
  },
  { immediate: true },
);

/**
 * Called whenever the user clicks on the "No open files or folders"
 * message -- it requests to open a new folder from the main process.
 * @param  {MouseEvent} evt The click event.
 * @return {void}     Does not return.
 */
function requestOpenRoot(event: MouseEvent): void {
  const command = event.shiftKey ? "root-open-files" : "root-open-workspaces";

  changeDocuments(() => ipcRenderer.invoke("application", { command })).catch((err) =>
    reportError(err),
  );
}

// Close all open root files, including open tabs
function closeAllFiles(): void {
  // Ask for confirmation before closing
  ipcRenderer
    .invoke("close-all", {
      rootType: "file",
    })
    .then((confirm: boolean) => {
      if (!confirm) {
        return;
      }

      closeRoots(getFiles.value.map((rootFile) => rootFile.path));
    })
    .catch((err) => reportError(err));
}

// Context menu for the `Files` header
function fileRootContextMenu(event: MouseEvent): void {
  const template: AnyMenuItem[] = [
    {
      label: trans("Close all files"),
      type: "normal",
      action() {
        closeAllFiles();
      },
    },
  ];

  showPopupMenu({ x: event.clientX, y: event.clientY }, template);
}

// Close all open workspaces and associated files, including open tabs.
function closeAllWorkspaces(): void {
  // Ask for confirmation before closing
  ipcRenderer
    .invoke("close-all", {
      rootType: "workspace",
    })
    .then((confirm: boolean) => {
      if (!confirm) {
        return;
      }

      closeRoots(getDirectories.value.map((dir) => dir.path));
    })
    .catch((err) => reportError(err));
}

/**
 * Collapse uncollapse folders. If `collapseRoots` is `true`, also collapse root
 * workspace directories.
 *
 * @param   {boolean}  collapseRoots  If true, collapses everything.
 */
function collapseAll(collapseRoots: boolean): void {
  // Collapse all folders and roots.
  if (collapseRoots) {
    windowStateStore.uncollapsedDirectories.splice(0);
    return;
  }

  // Collapse only child folders, leaving roots uncollapsed
  const roots = new Set(rootDescriptors.value.map((r) => r.path));

  const uncollapsed = windowStateStore.uncollapsedDirectories.filter((path) => !roots.has(path));

  for (const filePath of uncollapsed) {
    let idx = windowStateStore.uncollapsedDirectories.indexOf(filePath);
    if (idx > -1) {
      windowStateStore.uncollapsedDirectories.splice(idx, 1);
    }
  }
}

// Context menu for the `Workspaces` header
function workspaceRootContextMenu(event: MouseEvent): void {
  const twoStep = configStore.config.fileManager.twoStepCollapseWorkspaces;
  const roots = new Set(rootDescriptors.value.map((r) => r.path));
  const onlyRoots = windowStateStore.uncollapsedDirectories.every((path) => roots.has(path));

  const collapseRoots = !twoStep || onlyRoots;
  const folder = selectedFolder.value;
  const anchor = event.currentTarget;

  const template: AnyMenuItem[] = [
    {
      label: collapseRoots ? trans("Collapse workspaces") : trans("Collapse subfolders"),
      type: "normal",
      action() {
        collapseAll(collapseRoots);
      },
    },
    {
      id: "explorer-edit-ignore-rules",
      label: trans("Edit filters…"),
      type: "normal",
      action() {
        ignoreRulesStore.editing = true;
      },
    },
    {
      label: trans("Sort workspaces…"),
      type: "normal",
      action() {
        showSortingPopover.value = true;
      },
    },
    { type: "separator" },
    {
      id: "explorer-target",
      label: folder === undefined ? trans("No folder selected") : trans("Folder: %s", folder.name),
      type: "normal",
      enabled: false,
    },
    ...explorerViewItems(folder),
    {
      type: "separator",
    },
    {
      label: trans("Close all workspaces"),
      type: "normal",
      action() {
        closeAllWorkspaces();
      },
    },
  ];

  showPopupMenu({ x: event.clientX, y: event.clientY }, template, (clickedID) => {
    if (folder !== undefined && anchor instanceof HTMLElement) {
      handleExplorerMenuChoice(folder, clickedID, anchor);
    }
  });
}

function closeMetadataKeyEditor(): void {
  metadataKeyRequest.value = null;
}

function commitMetadataKey(): void {
  const directory = metadataDirectory.value;
  const key = metadataKeyDraft.value.trim();
  if (directory === undefined || key === "") return;
  setMetadataKey(directory, key);
  closeMetadataKeyEditor();
}

function navigate(event: KeyboardEvent): void {
  // The user requested to navigate into the file tree with the keyboard
  // Only capture arrow movements
  if (event.key === "Escape" && activeKey.value === undefined) {
    return; // Nothing to leave here: the window gives the keyboard to the document
  }
  if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Enter", "Escape"].includes(event.key)) {
    return;
  }

  event.stopPropagation();
  event.preventDefault();

  if (event.key === "Escape") {
    activeKey.value = undefined;
    return;
  }

  const rows = shownRows.value;
  if (rows.length === 0) {
    return; // Nothing to navigate
  }

  let index = rows.findIndex((row) => row.key === activeKey.value);
  const current = rows.at(index === -1 ? rows.length : index);

  switch (event.key) {
    case "Enter":
      if (current?.item.type === "directory") {
        configStore.setConfigValue("openDirectory", current.item.path);
      } else if (current !== undefined) {
        changeDocuments(() =>
          ipcRenderer.invoke("documents-provider", {
            command: "open-file",
            payload: {
              path: current.item.path,
              windowId: props.windowId,
              leafId: lastLeafId.value,
              newTab: false,
            },
          }),
        ).catch((e) => reportError(e));
      }
      break;
    case "ArrowDown":
      index++;
      break;
    case "ArrowUp":
      index--;
      break;
    case "ArrowLeft":
      // Close a directory if applicable
      if (current?.item.type === "directory") {
        collapse(current.item.path);
        return; // The cursor stays
      } else if (current?.parent !== undefined) {
        // Close the containing directory, and go to it
        collapse(current.parent.item.path);
        index = rows.indexOf(current.parent);
      }
      break;
    case "ArrowRight":
      // Open a directory if applicable
      if (current?.item.type === "directory" && !uncollapsed.value.has(current.item.path)) {
        windowStateStore.uncollapsedDirectories.push(current.item.path);
      }
      return; // The cursor stays
  }

  // The rows above the one that ArrowLeft goes to stay the same.
  const next = rows[Math.min(Math.max(index, 0), rows.length - 1)];
  activeKey.value = next.key;
  windowStateStore.desktopFocusPath = next.item.path;
  reveal(next);
}

function collapse(directoryPath: string): void {
  const index = windowStateStore.uncollapsedDirectories.indexOf(directoryPath);
  if (index > -1) {
    windowStateStore.uncollapsedDirectories.splice(index, 1);
  }
}

function stopNavigate(): void {
  activeKey.value = undefined;
}

function getRootElement(): HTMLDivElement | null {
  return rootElement.value;
}

// Dragging for the manual workspaces sort popover
function startDragging(event: DragEvent): void {
  if (event.currentTarget === null || !(event.currentTarget instanceof HTMLLIElement)) {
    return;
  }

  const dragPath = event.currentTarget.dataset.path;
  if (dragPath !== undefined && event.dataTransfer !== null) {
    event.dataTransfer.dropEffect = "move";
    event.dataTransfer.setData("x-zettlr/workspaces-drag-source", dragPath);
  }
}

function dragOver(event: DragEvent): void {
  const lis = document.querySelectorAll("ul#workspaces-drag-list li");
  lis.forEach((li) => li.classList.remove("drag-over"));

  if (event.target === null || !(event.target instanceof HTMLLIElement)) {
    return;
  }

  event.preventDefault();
  event.target.classList.add("drag-over");
}

function drop(event: DragEvent): void {
  const lis = document.querySelectorAll<HTMLLIElement>("ul#workspaces-drag-list li");
  const targetLi = lis
    .entries()
    .map(([_idx, li]) => li)
    .find((li) => li.classList.contains("drag-over"));
  lis.forEach((li) => li.classList.remove("drag-over"));

  if (
    targetLi === undefined ||
    event.currentTarget === null ||
    event.dataTransfer === null ||
    !(event.currentTarget instanceof HTMLLIElement)
  ) {
    return;
  }

  const sourcePath = event.dataTransfer.getData("x-zettlr/workspaces-drag-source");
  const targetPath = targetLi.dataset.path;

  if (sourcePath === "" || targetPath === undefined) {
    return;
  }

  if (sourcePath === targetPath) {
    return;
  }

  // Now we have to perform the sorting. The animation indicates that the source
  // path will be moved BEFORE the target path, and that is how splice works.
  const wsPaths = getDirectories.value.map((ws) => ws.path);
  const sourceIdx = wsPaths.findIndex((ws) => ws === sourcePath);
  const targetIdx = wsPaths.findIndex((ws) => ws === targetPath);

  if (sourceIdx < 0 || targetIdx < 0) {
    return;
  }

  wsPaths.splice(sourceIdx, 1);
  wsPaths.splice(targetIdx, 0, sourcePath); // NOTE: Inserts *before* targetIdx

  // Finally, emit a config setting
  ipcRenderer
    .invoke("application", { command: "sort-workspaces", payload: wsPaths })
    .catch((e) => reportError(e));
}

defineExpose({ navigate, stopNavigate, getRootElement });
</script>

<style lang="less">
// Import the necessary styles for the virtual scroller
@import '~vue-virtual-scroller/dist/vue-virtual-scroller.css';

// @list-item-height: 20px;
ul#workspaces-drag-list {
  margin: 20px;
  padding-left: 0;

  li {
    font-size: 16px;
    list-style-type: none;
    padding: 4px;
    cursor: move;

    &:not(:last-child) {
      border-bottom: 1px solid var(--grey-6);
    }

    &.drag-over {
      /*
        We need a padding here, not margin, because the element needs to
        "contain" the source for drag to work.
      */
      padding-top: 24px;
    }
  }
}

.explorer-metadata-popover {
  min-width: 260px;
  padding: 10px;

  h4 { margin: 0 0 8px; }
}

body {
  #file-tree {
    position: relative;
    width: 100%;
    height: 100%;
    left: 0%;
    overflow-x: hidden;
    overflow-y: auto;
    outline: none;
    transition: left 0.3s ease, background-color 0.2s ease;

    cds-icon {
      width: 18px;
      height: 18px;
      min-height: 18px;
      min-width: 18px;
    }

    &.hidden { left:-100%; }

    #directories-dirs-header, #directories-files-header {
      display: flex;
      gap: 10px;
      align-items: center;

      cds-icon {
        vertical-align: bottom;
      }

      .root-settings {
        margin-inline-start: auto;
        margin-inline-end: 10px;
        border-radius: 4px;
        padding: 2px;
        width: 22px;
      }
    }

    // The Workspaces bar owns the view/filter menus and therefore stays in
    // reach while the tree beneath it scrolls. Directory rows are separately
    // sticky, so reserve one section-header row above them instead of letting
    // both layers fight for top: 0.
    #directories-dirs-header {
      position: sticky;
      top: 0;
      z-index: 5;
      min-height: var(--chrome-section-height);
      box-sizing: border-box;
      background: var(--chrome-surface);
    }

    .pinned-folder {
      position: sticky;
      top: var(--chrome-section-height);
      z-index: 4;
      height: 0;

      .tree-item { background-color: #fafafa; }
    }

    // Above the matches that are known while the index finds more
    .search-state {
        padding: 6px 12px;
        color: var(--chrome-text-muted);
        font-size: 12px;
    }

    .empty-tree {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 0;
        right: 0;
        text-align: center;
        cursor: pointer; // Indicate that the user can click the area

        .info {
            display: block;
            padding: 10px;
            margin-top: 50%;
            font-weight: bold;
            font-size: 200%;
        }
    }
  }

  &.dark {
    #file-tree {
      .pinned-folder .tree-item { background-color: #282832; }

      #directories-dirs-header, #directories-files-header {
        .close-all {
            background-color: var(--grey-4);
          }
        .close-all:hover {
            background-color: var(--grey-3);
          }
      }
    }
  }
}

body.darwin {
  #file-tree {
    // On macOS, a file-tree will be a sidebar, cf.:
    // https://developer.apple.com/design/human-interface-guidelines/macos/windows-and-views/sidebars/

    #directories-dirs-header, #directories-files-header {
      border: none; // TODO: This comes from a theme
      color: rgb(160, 160, 160);
      font-weight: bold;
      font-size: inherit;
      margin: 20px 0px 5px 10px;

      clr-icon { display: none; }
    }

    .pinned-folder .tree-item { background-color: #f5f5f5; }
  }

  &.dark #file-tree .pinned-folder .tree-item { background-color: #1e1e1e; }
}

body.win32 {
  #file-tree {
    #directories-dirs-header, #directories-files-header {
      border-bottom: 1px solid rgb(160, 160, 160);
      font-size: 11px;
      padding: 5px 0px 5px 10px;
      margin: 0px 0px 5px 0px;
    }
  }

  &.dark {
    #file-tree {
      .pinned-folder .tree-item { background-color: #1e1e28; }

      background-color: rgb(30, 30, 40);
    }
  }
}

body.linux {
  #file-tree {
    #directories-dirs-header, #directories-files-header {
      border-bottom: 1px solid rgb(160, 160, 160);
      font-size: 11px;
      padding: 5px 0px 5px 10px;
      margin: 0px 0px 5px 0px;
    }
  }

  &.dark {
    #file-tree {
      background-color: rgb(rgb(40, 40, 50));
    }
  }
}
</style>
