<template>
  <div
    ref="paneElement"
    :class="{
      'editor-pane': true,
      'distraction-free': distractionFree
    }"
    :style="styleOfRect(rect)"
    @dragenter="handleDragEnter($event, 'editor')"
    @dragleave="handleDragLeave($event)"
  >
    <!-- We have a leaf: Default DocumentTabs/Editor combo -->
    <DocumentTabs
      v-show="!distractionFree"
      :leaf-id="leafId"
      :window-id="windowId"
    />
    <div
      class="editor-container"
      @drop="handleDrop($event, 'editor')"
    >
      <!--
        Teleport the file of the active tab outside the DOM structure in
        distraction free mode, to have it render on top of everything else.
      -->
      <Teleport
        to="div#window-content"
        :disabled="!distractionFree"
      >
        <!-- The image viewer displays one file; it holds no leaf, window or
             editor-command state, so the pane hands it only the file. -->
        <ImageViewer
          v-if="activeFile !== null && hasImageExt(activeFile.path)"
          :key="activeFile.path"
          :file="activeFile"
        />
        <PDFViewer
          v-else-if="activeFile !== null && hasPDFExt(activeFile.path)"
          :key="activeFile.path"
          :file="activeFile"
          :leaf-id="leafId"
          :active-file="activeFile"
          :window-id="windowId"
          :editor-commands="editorCommands"
        />
        <!-- The pane has one editor for all of its tabs with text. It stays
             while a tab with an image or a PDF is active, because it holds
             the state of each document. -->
        <MainEditor
          v-if="openFiles.some(file => isTextFile(file.path))"
          v-show="activeFile !== null && isTextFile(activeFile.path)"
          :open-files="openFiles"
          :active-file="activeFile"
          :distraction-free="distractionFree"
          :leaf-id="leafId"
          :window-id="windowId"
          :editor-commands="editorCommands"
          @global-search="emit('globalSearch', $event)"
          @reference-search="emit('referenceSearch', $event)"
          @create-reference-label="emit('createReferenceLabel', $event)"
          @open-pandoc-quick-help="emit('openPandocQuickHelp')"
        />
      </Teleport>

      <!-- Show empty pane if there are no files -->
      <div
        v-if="hasNoOpenFiles"
        class="empty-pane"
      />

      <!-- Implement dropzones for editor pane splitting -->
      <div
        v-if="documentTabDrag"
        :class="{
          dropzone: true,
          top: true,
          dragover: documentTabDragWhere === 'top'
        }"
        @drop="handleDrop($event, 'top')"
        @dragenter="handleDragEnter($event, 'top')"
        @dragleave="handleDragLeave($event)"
      >
        <cds-icon
          v-if="documentTabDragWhere === 'top'"
          shape="angle"
          size="xl"
          direction="up"
        />
      </div>
      <div
        v-if="documentTabDrag"
        :class="{
          dropzone: true,
          left: true,
          dragover: documentTabDragWhere === 'left'
        }"
        @drop="handleDrop($event, 'left')"
        @dragenter="handleDragEnter($event, 'left')"
        @dragleave="handleDragLeave($event)"
      >
        <cds-icon
          v-if="documentTabDragWhere === 'left'"
          shape="angle"
          size="xl"
          direction="left"
        />
      </div>
      <div
        v-if="documentTabDrag"
        :class="{
          dropzone: true,
          bottom: true,
          dragover: documentTabDragWhere === 'bottom'
        }"
        @drop="handleDrop($event, 'bottom')"
        @dragenter="handleDragEnter($event, 'bottom')"
        @dragleave="handleDragLeave($event)"
      >
        <cds-icon
          v-if="documentTabDragWhere === 'bottom'"
          shape="angle"
          size="xl"
          direction="down"
        />
      </div>
      <div
        v-if="documentTabDrag"
        :class="{
          dropzone: true,
          right: true,
          dragover: documentTabDragWhere === 'right'
        }"
        @drop="handleDrop($event, 'right')"
        @dragenter="handleDragEnter($event, 'right')"
        @dragleave="handleDragLeave($event)"
      >
        <cds-icon
          v-if="documentTabDragWhere === 'right'"
          shape="angle"
          size="xl"
          direction="right"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ReferenceSearchRequest } from "@common/modules/markdown-editor/plugins/reference-search-effect";
import { sendPlaces } from "@common/modules/markdown-editor/util/place-sender";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { hasImageExt, hasPDFExt, isTextFile } from "@common/util/file-extention-checks";
import { type LeafNodeJSON, type OpenDocument } from "@dts/common/documents";
import { useDocumentTreeStore, useWindowStateStore } from "source/pinia";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { CreateReferenceLabelDialogPrompt, EditorCommands } from "./component-contracts";
import DocumentTabs from "./DocumentTabs.vue";
import ImageViewer from "./file-viewers/ImageViewer.vue";
import PDFViewer from "./file-viewers/PDFViewer.vue";
import MainEditor from "./MainEditor.vue";
import { type PaneRect, styleOfRect } from "./util/pane-layout";

const ipcRenderer = window.ipc;

const windowStateStore = useWindowStateStore();
const documentTreeStore = useDocumentTreeStore();

const props = defineProps<{
  leafId: string;
  windowId: string;
  /** The place of the pane in the element that holds the panes. */
  rect: PaneRect;
  editorCommands: EditorCommands;
}>();

type DragTargetAreas = "editor" | "top" | "left" | "right" | "bottom";

const emit = defineEmits<{
  (e: "globalSearch", query: string): void;
  (e: "referenceSearch", request: ReferenceSearchRequest): void;
  (e: "createReferenceLabel", prompt: CreateReferenceLabelDialogPrompt): void;
  (e: "openPandocQuickHelp"): void;
}>();

const documentTabDrag = ref<boolean>(false);
const documentTabDragWhere = ref<DragTargetAreas | undefined>(undefined);

const paneElement = ref<HTMLDivElement | null>(null);
const distractionFree = computed<boolean>(
  () => windowStateStore.distractionFreeMode === props.leafId,
);
const node = computed<LeafNodeJSON | undefined>(() =>
  documentTreeStore.paneData.find((leaf: LeafNodeJSON) => leaf.id === props.leafId),
);
const activeFile = computed<OpenDocument | null>(() => node.value?.activeFile ?? null);
const openFiles = computed<OpenDocument[]>(() => node.value?.openFiles ?? []);
const hasNoOpenFiles = computed<boolean>(() => openFiles.value.length === 0);

// An image or a PDF has no editor that could take the keyboard. A new pane has
// no tabs until the message with them arrives, and the request waits for them.
watch(
  [() => documentTreeStore.focusRequest, activeFile],
  ([request, file]) => {
    if (request?.leafId === props.leafId && file !== null && !isTextFile(file.path)) {
      documentTreeStore.focusRequest = undefined;
    }
  },
  { immediate: true },
);

onMounted(() => {
  // Global drag end listener to ensure the split-view indicators always disappear
  document.addEventListener("dragend", finishDrag, true);
});

onBeforeUnmount(() => {
  document.removeEventListener("dragend", finishDrag, true);
});

function handleDrop(
  event: DragEvent,
  where: "editor" | "top" | "left" | "right" | "bottom",
): boolean | undefined {
  const DELIM = process.platform === "win32" ? ";" : ":";
  const documentTab = event.dataTransfer?.getData("zettlr/document-tab");
  if (documentTab?.includes(DELIM) === true) {
    documentTabDrag.value = false;
    event.stopPropagation();
    event.preventDefault();
    // At this point, we have received a drop we need to handle it. There
    // are two possibilities: Either the user has dropped the file onto the
    // editor, which means the file should be moved from its origin here.
    // Or, the user has dropped the file onto one of the four edges. In that
    // case, we need to first split this specific leaf, and then move the
    // dropped file there. The drag data contains both the origin and the
    // path, separated by the $PATH delimiter -> window:leaf:absPath
    const [originWindow, originLeaf, ...filePath] = documentTab.split(DELIM);
    if (where === "editor" && props.leafId === originLeaf) {
      // The tab stays where it is
      documentTreeStore.focusPane(props.leafId);
      return false;
    }

    // Now actually perform the act
    sendPlaces();
    if (where === "editor") {
      changeDocuments(async () => {
        await ipcRenderer.invoke("documents-provider", {
          command: "move-file",
          payload: {
            originWindow,
            targetWindow: props.windowId,
            originLeaf,
            targetLeaf: props.leafId,
            path: filePath.join(DELIM),
          },
        });
        documentTreeStore.focusPane(props.leafId);
      }).catch((err) => reportError(err));
    } else {
      const dir = ["left", "right"].includes(where) ? "horizontal" : "vertical";
      const ins = ["top", "left"].includes(where) ? "before" : "after";
      changeDocuments(async () => {
        const leafId = await ipcRenderer.invoke("documents-provider", {
          command: "split-leaf",
          payload: {
            originWindow: props.windowId,
            originLeaf: props.leafId,
            direction: dir,
            insertion: ins,
            path: filePath.join(DELIM),
            fromWindow: originWindow,
            fromLeaf: originLeaf,
          },
        });
        if (leafId !== undefined) {
          documentTreeStore.focusPane(leafId);
        }
      }).catch((err) => reportError(err));
    }
  }
}

function handleDragEnter(
  event: DragEvent,
  where: "editor" | "top" | "left" | "right" | "bottom",
): void {
  const hasDocumentTab = event.dataTransfer?.types.includes("zettlr/document-tab") ?? false;
  if (hasDocumentTab) {
    event.preventDefault();
    event.stopPropagation();
    documentTabDrag.value = true;
    documentTabDragWhere.value = where;
  }
}

function handleDragLeave(event: DragEvent): void {
  if (paneElement.value === null) {
    return;
  }

  const bounds = paneElement.value.getBoundingClientRect();
  const outX = event.clientX < bounds.left || event.clientX > bounds.right;
  const outY = event.clientY < bounds.top || event.clientY > bounds.bottom;
  if (outX || outY) {
    finishDrag();
  }
}

function finishDrag(): void {
  documentTabDrag.value = false;
  documentTabDragWhere.value = undefined;
}
</script>

<style lang="less">

@dropzone-size: 120px;

@keyframes caretup {
  from { margin-bottom: 0; opacity: 1; }
  50% { opacity: 0; }
  75% { margin-bottom: @dropzone-size; opacity: 0; }
  to { margin-bottom: @dropzone-size; opacity: 0; }
}
@keyframes caretdown {
  from { margin-top: 0; opacity: 1; }
  50% { opacity: 0; }
  75% { margin-top: @dropzone-size; opacity: 0; }
  to { margin-top: @dropzone-size; opacity: 0; }
}
@keyframes caretleft {
  from { margin-right: 0; opacity: 1; }
  50% { opacity: 0; }
  75% { margin-right: @dropzone-size; opacity: 0; }
  to { margin-right: @dropzone-size; opacity: 0; }
}
@keyframes caretright {
  from { margin-left: 0; opacity: 1; }
  50% { opacity: 0; }
  75% { margin-left: @dropzone-size; opacity: 0; }
  to { margin-left: @dropzone-size; opacity: 0; }
}

body {
  .editor-pane {
    // Styles for the editor pane
    height: 100%;
    display: flex;
    flex-direction: column;

    .editor-container {
      position: relative;
      overflow: auto;
      flex-grow: 1;

      div.dropzone {
        position: absolute;
        background-color: rgba(0, 0, 0, 0);
        transition: background-color 0.3s ease, box-shadow 0.3s ease, backdrop-filter 0.3s ease;
        // Display the direction caret centered ...
        display: flex;
        align-items: center;
        // ... and in white (against the dragover background color)
        color: white;

        cds-icon { margin: 0; }

        &.dragover {
          background-color: rgb(94 127 166 / 50%);
          box-shadow: 0px 0px 5px 0px rgba(0, 0, 0, .2);
          backdrop-filter: blur(2px);
        }

        &.top {
          top: 0;
          width: 100%;
          height: @dropzone-size;
          flex-direction: column-reverse;
          cds-icon { animation: 1s ease-out infinite running caretup; }
        }

        &.left {
          top: 0;
          left: 0;
          height: 100%;
          width: @dropzone-size;
          flex-direction: row-reverse;
          cds-icon { animation: 1s ease-out infinite running caretleft; }
        }

        &.right {
          top: 0;
          right: 0;
          height: 100%;
          width: @dropzone-size;
          flex-direction: row;
          cds-icon { animation: 1s ease-out infinite running caretright; }
        }

        &.bottom {
          bottom: 0;
          width: 100%;
          height: @dropzone-size;
          justify-content: center;
          align-items: flex-start;
          cds-icon { animation: 1s ease-out infinite running caretdown; }
        }
      }

      .empty-pane {
        width: 100%;
        height: 100%;
        // If the editor is empty, display a nice background image
        // The tail of the letter runs out of its tile (see the window icon), so
        // the letter stands on the lower edge of the pane; the view ends where
        // the letter does.
        background-position: center bottom;
        background-size: contain;
        background-repeat: no-repeat;
        background-image: url("../common/img/logo.svg#svgView(viewBox(0,0,512,411))");
        background-color: white;
        padding-top: 5em;
      }
    }
  }

  &.dark .editor-pane .editor-container .empty-pane {
    background-color: rgb(40, 40, 40);
  }
}
</style>
