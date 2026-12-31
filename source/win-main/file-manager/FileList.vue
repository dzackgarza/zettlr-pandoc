<template>
  <div
    id="file-list"
    ref="rootElement"
    tabindex="1"
    role="region"
    aria-label="File List"
    :class="{ hidden: !isVisible }"
    :aria-hidden="!isVisible"
    @blur="activePath = undefined"
  >
    <template v-if="listedRows.length > 1">
      <div
        v-if="shownRows.length === 0"
        class="empty-file-list"
      >
        {{ noResultsMessage }}
      </div>
      <template v-else>
        <!--
        For the "real" file list, we need the virtual scroller to maintain
        performance, because it may contain thousands of elements.
        Provide the virtual scroller with the correct size of the list
        items (60px in mode with meta-data, 30 in cases without).
        NOTE: The page-mode MUST be true, because it will speed up
        performance incredibly!
        -->
        <RecycleScroller
          v-slot="{ item: row }"
          key-field="key"
          :items="shownRows"
          :item-size="itemHeight"
          :emit-update="true"
          :page-mode="true"
          @update="updateDynamics"
        >
          <FileItem
            v-bind="itemProps(row)"
            @begin-dragging="emit('lock-file-tree')"
          />
        </RecycleScroller>
      </template>
    </template>
    <template v-else-if="listedRows.length === 1">
      <!--
        We don't need the mock item here, because if any operation is started
        the actual directory contents will be larger than 1.
      -->
      <FileItem v-bind="itemProps(listedRows[0])" />
      <div class="empty-directory">
        {{ emptyDirectoryMessage }}
      </div>
    </template>
    <template v-else-if="folder === undefined || directory === null">
      <!-- Same as above: Detect combined file manager mode -->
      <div class="empty-file-list">
        {{ emptyFileListMessage }}
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FileList
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This component renders the contents of a single directory as
 *                  a flat list.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import { effectiveExplorerDisplayForDirectory } from "@common/util/explorer-ordering";
import matchQuery from "@common/util/match-query";
import { isInWorkspaces } from "@common/util/workspace-membership";
import {
  useConfigStore,
  useDescriptor,
  useDocumentTreeStore,
  useFolderTree,
  useWindowStateStore,
  useWorkspaceStore,
} from "source/pinia";
import tippy, { type Instance } from "tippy.js";
import { computed, nextTick, onBeforeUnmount, onUpdated, ref, watch } from "vue";
import { RecycleScroller } from "vue-virtual-scroller";
import FileItem from "./FileItem.vue";
import { type ExplorerRow, explorerRows, ownerOf, useExplorerOrder } from "./util/explorer-rows";
import { closeFieldsWithoutRow, isShown, nameFieldsOf, setRowRevealer } from "./util/name-fields";

const ipcRenderer = window.ipc;

const props = defineProps<{
  isVisible: boolean;
  filterQuery: string;
  filePickerActive: boolean;
  windowId: string;
}>();

const emit = defineEmits<(e: "lock-file-tree") => void>();

const activePath = ref<string | undefined>(undefined); // Can contain the path of the active ("focused") item

const documentTreeStore = useDocumentTreeStore();
const windowStateStore = useWindowStateStore();
const workspaceStore = useWorkspaceStore();
const configStore = useConfigStore();

/** The folder that the list shows; the combined mode has no list */
const folder = computed(() => {
  const { openDirectory, fileManagerMode, app } = configStore.config;
  return fileManagerMode !== "combined" &&
    openDirectory !== null &&
    isInWorkspaces(openDirectory, app)
    ? openDirectory
    : undefined;
});
const directory = useDescriptor(() => folder.value);
const content = useFolderTree(() => folder.value);

const noResultsMessage = trans("No results");
const emptyFileListMessage = trans("No directory selected");
const emptyDirectoryMessage = trans("Empty directory");
const selectedFile = computed(() => documentTreeStore.lastLeafActiveFile);
const displayMode = computed(() => {
  const dir = directory.value;
  return dir?.type === "directory"
    ? effectiveExplorerDisplayForDirectory(
        dir,
        workspaceStore.projectDirectories,
        configStore.config.fileNameDisplay,
      )
    : configStore.config.fileNameDisplay;
});
const useH1 = computed(() => displayMode.value.includes("heading"));
const useTitle = computed(() => displayMode.value.includes("title"));
const itemHeight = computed(() => (configStore.config.fileMeta ? 70 : 30));
const rootElement = ref<HTMLDivElement | null>(null);

const order = useExplorerOrder(() => false);

/** The folder and everything below it; empty until both are read */
const listedRows = computed<ExplorerRow[]>(() => {
  const root = directory.value;
  const tree = content.value;
  return root?.type === "directory" && tree !== undefined
    ? explorerRows([root], (dir) => tree.get(dir.path) ?? [], order.value)
    : [];
});

/** The rows that match the filter */
const shownRows = computed(() => {
  const query = props.filterQuery.trim().toLowerCase();
  if (query === "" && !props.filePickerActive) {
    return listedRows.value;
  }

  const matches = matchQuery(query, useTitle.value, useH1.value);
  return listedRows.value.filter(
    ({ item }) => !(props.filePickerActive && item.type === "directory") && matches(item),
  );
});

function itemProps(row: ExplorerRow) {
  return {
    item: row.item,
    owner: ownerOf(row),
    children: row.children,
    active: row.item.path === activePath.value,
    index: 0,
    windowId: props.windowId,
  };
}

// A name field belongs to a row of the list, in view or not.
watch(shownRows, (rows) => {
  if (nameFieldsOf("list").size > 0) {
    const paths = new Set(rows.map((row) => row.item.path));
    closeFieldsWithoutRow("list", (path) => paths.has(path));
  }
});

setRowRevealer("list", (path) => {
  if (!props.isVisible || rootElement.value === null || !isShown(rootElement.value)) {
    return false;
  }
  const index = shownRows.value.findIndex((row) => row.item.path === path);
  if (index > -1) {
    scrollToRow(index);
  }
  return index > -1;
});
onBeforeUnmount(() => setRowRevealer("list", undefined));

onUpdated(() => {
  nextTick()
    .then(updateDynamics)
    .catch((err) => reportError(err));
});

watch(shownRows, (rows) => {
  // Whenever the directory contents change, reset the active file if it's
  // no longer in the list
  if (!rows.some((row) => row.item.path === activePath.value)) {
    activePath.value = undefined;
  }
});

watch(selectedFile, () => {
  scrollIntoView();
  const path = selectedFile.value?.path;
  activePath.value = shownRows.value.some((row) => row.item.path === path) ? path : undefined;
});

// A change of one file gives new rows; only another row to show scrolls.
watch(
  () => listedRows.value.map((row) => row.key).join("\n"),
  () => {
    nextTick()
      .then(() => {
        scrollIntoView();
      })
      .catch((err) => reportError(err));
  },
);

/**
 * Navigates the filelist to the next/prev file or directory.
 * Hold Shift for moving by 10 files, Command or Control to
 * jump to the very end.
 */
function navigate(evt: KeyboardEvent): void {
  // Only capture arrow movements
  if (!["ArrowDown", "ArrowUp", "Enter"].includes(evt.key)) {
    return;
  }

  evt.stopPropagation();
  evt.preventDefault();

  const shift = evt.shiftKey;
  const cmd = evt.metaKey && process.platform === "darwin";
  const ctrl = evt.ctrlKey && process.platform !== "darwin";
  const cmdOrCtrl = cmd || ctrl;

  const list = shownRows.value.map((row) => row.item);

  // On pressing enter, that's the same as clicking
  const active = list.find((item) => item.path === activePath.value);
  if (evt.key === "Enter" && active !== undefined) {
    if (active.type === "directory") {
      configStore.setConfigValue("openDirectory", active.path);
    } else {
      // Select the active file (if there is one)
      ipcRenderer
        .invoke("documents-provider", {
          command: "open-file",
          payload: {
            path: active.path,
            newTab: false,
          },
        })
        .catch((e) => reportError(e));
    }
    return; // Stop handling
  }

  const descriptor = list.find(
    (item) => item.path === (activePath.value ?? selectedFile.value?.path),
  );

  switch (evt.key) {
    case "ArrowDown": {
      let index = descriptor !== undefined ? list.indexOf(descriptor) : 0;
      index++;
      if (shift) {
        index += 9; // Fast-scrolling
      }
      if (index >= list.length) {
        index = list.length - 1;
      }
      if (cmdOrCtrl) {
        // Select the last file
        activePath.value = list.at(-1)?.path;
      } else if (index < list.length) {
        activePath.value = list.at(index)?.path;
      }
      break;
    }
    case "ArrowUp": {
      let index = descriptor !== undefined ? list.indexOf(descriptor) : list.length;
      index--;
      if (shift) {
        index -= 9; // Fast-scrolling
      }
      if (index < 0) {
        index = 0;
      }
      if (cmdOrCtrl) {
        // Select the first file
        activePath.value = list.at(0)?.path;
      } else if (index >= 0) {
        activePath.value = list.at(index)?.path;
      }
      break;
    }
  }

  if (activePath.value !== undefined) {
    windowStateStore.desktopFocusPath = activePath.value;
  }

  scrollIntoView();
}

function stopNavigate(): void {
  activePath.value = undefined;
}

function getRootElement(): HTMLDivElement | null {
  return rootElement.value;
}

function scrollIntoView(): void {
  // In case the file changed, make sure it's in view.
  const path = activePath.value ?? selectedFile.value?.path;
  const index = shownRows.value.findIndex((row) => row.item.path === path);
  if (index > -1) {
    scrollToRow(index);
  }
}

function scrollToRow(index: number): void {
  if (rootElement.value === null) {
    return;
  }

  let scrollTop = rootElement.value.scrollTop;
  let modifier = itemHeight.value;
  let position = index * modifier;
  const fileFilterModifier = 40; // Height of the file filter

  if (position < scrollTop) {
    rootElement.value.scrollTo({ top: position, behavior: "smooth" });
  } else if (position > scrollTop + rootElement.value.offsetHeight - modifier) {
    const top = position - rootElement.value.offsetHeight + modifier + fileFilterModifier;
    rootElement.value.scrollTo({ top, behavior: "smooth" });
  }
}

/**
 * Called everytime when there is an update to the DOM, so that we can
 * dynamically enable all newly rendered tippy instances.
 * @return {void}     Does not return.
 */
function updateDynamics(): void {
  if (rootElement.value === null) {
    return;
  }

  // Tippy.js cannot observe changes within attributes, so because
  // the instances are all created in advance, we have to update
  // the content so that it reflects the current content of
  // the data-tippy-content-property.
  const elements = rootElement.value.querySelectorAll("[data-tippy-content]");
  for (const elem of elements) {
    if (!(elem instanceof HTMLElement)) {
      continue;
    }

    // Either there's already an instance on the element,
    // then only update its contents ...
    if ("_tippy" in elem) {
      (elem._tippy as Instance).setContent(elem.dataset.tippyContent ?? "");
    } else {
      // ... or there is none, so let's add a tippy instance.
      tippy(elem, {
        delay: 100,
        arrow: true,
        duration: 100,
      });
    }
  }
}

defineExpose({ navigate, stopNavigate, getRootElement });
</script>

<style lang="less">
// Import the necessary styles for the virtual scroller
@import '~vue-virtual-scroller/dist/vue-virtual-scroller.css';

body {
  #file-list {
    transition: transform 0.3s ease;
    position: relative;
    width: 100%;
    top: -100%;
    left: 0%;
    transform: translateX(0);
    height: 100%;
    overflow-x: hidden;
    overflow-y: auto;
    outline: none;

    &.hidden { transform: translateX(100%); }

    .empty-file-list, .empty-directory {
      display: block;
      text-align: center;
      padding: 10px;
      margin-top: 50%;
      font-weight: bold;
      font-size: 200%;
    }
  }
}

body.darwin {
  #file-list {
    background-color: white;
  }

  &.dark #file-list {
    background-color: rgb(40, 40, 50);
  }
}

body.win32 {
  #file-list {
    background-color: rgb(230, 230, 230);
  }

  &.dark {
    #file-list {
      background-color: rgb(40, 40, 50);
    }
  }
}
</style>
