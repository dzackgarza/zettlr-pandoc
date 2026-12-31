<template>
  <div
    ref="rootElement"
    class="editor-panes"
  >
    <EditorPane
      v-for="{ leafId, rect } in layout.panes"
      :key="leafId"
      :leaf-id="leafId"
      :window-id="windowId"
      :editor-commands="editorCommands"
      :rect="rect"
      :class="{
        'border-right': rect.left + rect.width < EDGE,
        'border-bottom': rect.top + rect.height < EDGE
      }"
      @global-search="emit('globalSearch', $event)"
      @reference-search="emit('referenceSearch', $event)"
      @create-reference-label="emit('createReferenceLabel', $event)"
      @open-pandoc-quick-help="emit('openPandocQuickHelp')"
    />
    <!-- A press on a handle leaves the keyboard in the document. -->
    <div
      v-for="handle in layout.handles"
      :key="`${handle.branchId}-${handle.index}`"
      :class="`resizer ${handle.direction}`"
      :style="styleOfRect(handle.rect)"
      @mousedown.prevent
      @pointerdown="beginResizing($event, handle)"
      @pointermove="onResizing"
      @lostpointercapture="endResizing"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor panes
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Displays every editor pane of the window and the handles
 *                  between them. All panes are children of one element and
 *                  keep it for their whole life: see util/pane-layout.ts.
 *
 * END HEADER
 */

import type { ReferenceSearchRequest } from "@common/modules/markdown-editor/plugins/reference-search-effect";
import { reportError } from "@common/util/error-reporting";
import type { BranchNodeJSON, LeafNodeJSON } from "@dts/common/documents";
import { computed, ref, shallowRef, watch } from "vue";
import type { CreateReferenceLabelDialogPrompt, EditorCommands } from "./component-contracts";
import EditorPane from "./EditorPane.vue";
import { layoutPanes, type PaneHandle, resizeAt, styleOfRect } from "./util/pane-layout";

const ipcRenderer = window.ipc;

/** A pane whose edge is nearer to 100 % lies at the edge of the window. */
const EDGE = 99.99;

/** The least width and height of an editor pane in pixels, as in VS Code. */
const MINIMUM = { horizontal: 220, vertical: 70 };

const props = defineProps<{
  node: BranchNodeJSON | LeafNodeJSON;
  windowId: string;
  editorCommands: EditorCommands;
}>();

const emit = defineEmits<{
  (e: "globalSearch", query: string): void;
  (e: "referenceSearch", request: ReferenceSearchRequest): void;
  (e: "createReferenceLabel", prompt: CreateReferenceLabelDialogPrompt): void;
  (e: "openPandocQuickHelp"): void;
}>();

const rootElement = ref<HTMLDivElement | null>(null);

/** The sizes that this window gave to branches since main sent the tree. */
const resized = ref<Record<string, number[]>>({});
watch(
  () => props.node,
  () => {
    resized.value = {};
  },
);

const layout = computed(() => layoutPanes(props.node, resized.value));

/** The handle that the pointer holds, with the state at the press. */
interface Resize {
  handle: PaneHandle;
  origin: number;
  /** The extent of the branch along its direction, in pixels. */
  extent: number;
}
const resize = shallowRef<Resize>();

function beginResizing(event: PointerEvent, handle: PaneHandle): void {
  if (event.button !== 0 || rootElement.value === null || !(event.target instanceof HTMLElement)) {
    return;
  }
  const { width, height } = rootElement.value.getBoundingClientRect();
  const horizontal = handle.direction === "horizontal";
  resize.value = {
    handle,
    origin: horizontal ? event.clientX : event.clientY,
    extent: horizontal
      ? (width * handle.branch.width) / 100
      : (height * handle.branch.height) / 100,
  };
  event.target.setPointerCapture(event.pointerId);
}

function onResizing(event: PointerEvent): void {
  if (resize.value === undefined) {
    return;
  }
  const { handle, origin, extent } = resize.value;
  const pointer = handle.direction === "horizontal" ? event.clientX : event.clientY;
  resized.value = {
    ...resized.value,
    [handle.branchId]: resizeAt(
      handle.sizes,
      handle.index,
      ((pointer - origin) / extent) * 100,
      (MINIMUM[handle.direction] / extent) * 100,
    ),
  };
}

function endResizing(): void {
  const branchId = resize.value?.handle.branchId;
  resize.value = undefined;
  if (branchId === undefined || !(branchId in resized.value)) {
    return; // A press without a move
  }
  // Inform main about the new sizes
  ipcRenderer
    .invoke("documents-provider", {
      command: "set-branch-sizes",
      payload: { windowId: props.windowId, branchId, sizes: [...resized.value[branchId]] },
    })
    .catch((err) => reportError(err));
}
</script>

<style lang="less">
body .editor-panes {
  position: relative;
  width: 100%;
  height: 100%;

  .editor-pane {
    position: absolute;
    box-sizing: border-box;

    &.border-right { border-right: 1px solid #d5d5d5; }
    &.border-bottom { border-bottom: 1px solid #d5d5d5; }
  }

  .resizer {
    position: absolute;
    z-index: 1;
    transition: background-color 0.5s ease;

    &:hover { background-color: rgba(128, 128, 128, .5); }
  }

  .resizer.horizontal {
    // The extent of the handle is set on the element
    min-width: 5px;
    margin-left: -2.5px;
    cursor: ew-resize;
  }

  .resizer.vertical {
    min-height: 5px;
    margin-top: -2.5px;
    cursor: ns-resize;
  }
}

body.dark .editor-panes .editor-pane {
  &.border-right { border-color: #505050; }
  &.border-bottom { border-color: #505050; }
}
</style>
