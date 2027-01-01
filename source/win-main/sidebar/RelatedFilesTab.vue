<template>
  <div class="related-files-panel">
    <div class="related-files-container">
      <div v-if="message !== undefined" class="related-files-message">
        {{ message }}
      </div>
      <div v-if="relatedFiles.length > 0">
        <RecycleScroller
          v-slot="{ item, index }"
          v-bind:items="scrollerRelatedFiles"
          v-bind:item-size="43"
          v-bind:emit-update="true"
          v-bind:page-mode="true"
          v-bind:disable-transform="true"
        >
          <div
            v-bind:key="index"
            v-bind:class="{
              'related-file': true,
              'tags': item.props.tags.length > 0,
              'inbound': item.props.link === 'inbound',
              'outbound': item.props.link === 'outbound',
              'bidirectional': item.props.link === 'bidirectional'
            }"
            v-bind:title="item.props.path"
            v-on:click.stop="requestFile($event, item.props.path)"
            v-on:dragstart="beginDragRelatedFile($event, item.props.path)"
          >
            <span
              class="filename"
              draggable="true"
            ><DocumentName :label="labelOf(item.props.path)" /></span>
            <span class="icons">
              <cds-icon
                v-if="item.props.tags.length > 0"
                shape="tag"
                v-bind:title="getTagsLabel(item.props.tags)"
              ></cds-icon>
              <cds-icon
                v-if="item.props.link === 'inbound'"
                shape="arrow"
                direction="left"
                v-bind:title="inboundLinkLabel"
              ></cds-icon>
              <cds-icon
                v-else-if="item.props.link === 'outbound'"
                shape="arrow"
                direction="right"
                v-bind:title="outboundLinkLabel"
              ></cds-icon>
              <cds-icon
                v-else-if="item.props.link === 'bidirectional'"
                shape="two-way-arrows"
                v-bind:title="bidirectionalLinkLabel"
              ></cds-icon>
            </span>
          </div>
        </RecycleScroller>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { trans } from "@common/i18n-renderer";
import { workspaceService } from "@common/modules/workspace-service";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { mainWindowId } from "@common/util/main-window-id";
import DocumentName from "@common/vue/DocumentName.vue";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { useDocumentTreeStore } from "source/pinia";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { RecycleScroller } from "vue-virtual-scroller";
import { useDocumentTitles } from "../util/document-labels";

export interface RelatedFile {
  file: string;
  path: string;
  tags: string[];
  link: "inbound" | "outbound" | "bidirectional" | "none";
}

const ipcRenderer = window.ipc;

const documentTreeStore = useDocumentTreeStore();

const windowId = mainWindowId();

const relatedFiles = ref<RelatedFile[]>([]);
const { label: labelOf } = useDocumentTitles(() => relatedFiles.value.map(({ path }) => path));

/** Whether files are still being read, so that a related one can be missing. */
const reading = ref(false);
/** The document that `relatedFiles` is about; the answer about another one comes later. */
const answeredPath = ref<string>();

const message = computed(() => {
  if (answeredPath.value !== lastActiveFile.value?.path) {
    return undefined;
  }
  if (relatedFiles.value.length > 0) {
    return reading.value ? trans("Files are still being read, so more can be related.") : undefined;
  }
  return reading.value ? trans("Files are still being read.") : trans("No related files");
});

const bidirectionalLinkLabel = trans("This relation is based on a bidirectional link.");
const outboundLinkLabel = trans("This relation is based on an outbound link.");
const inboundLinkLabel = trans("This relation is based on a backlink.");

/**
 * The Vue Virtual Scroller component expects an array of objects which
 * expose two properties: id and "props". The latter contains the actual
 * object (i.e. the RelatedFile). We may want to merge this functionality
 * into the RelatedFiles generation later on, but this is the safest way
 * for now.
 *
 * @return  {{ id: number, props: RelatedFile }}  The data for the scroller
 */
const scrollerRelatedFiles = computed(() => {
  return relatedFiles.value.map((elem, idx) => {
    return { id: idx, props: elem };
  });
});

const lastActiveFile = computed(() => documentTreeStore.lastLeafActiveFile);
const lastLeafId = computed(() => documentTreeStore.lastLeafId);

function update(): void {
  recomputeRelatedFiles().catch((err) => reportError("Could not recompute related files:", err));
}

watch(() => lastActiveFile.value?.path, update, { immediate: true });

// While files are being read, each of them can change the links. The list is
// read again when all of them are.
onBeforeUnmount(
  workspaceService.onChange(["workspace-links-changed", "workspace-tags-changed"], () => {
    if (!reading.value) {
      update();
    }
  }),
);
onBeforeUnmount(workspaceService.onChange(["workspace-indexed"], update));

/**
 * Lists the linked documents that also share tags first, the ones with most
 * shared tags on top, then the other linked documents, then the documents
 * that share tags only, in the order of the weight of the shared tags.
 */
async function recomputeRelatedFiles(): Promise<void> {
  const filePath = lastActiveFile.value?.path;
  if (filePath === undefined) {
    relatedFiles.value = [];
    reading.value = false;
    answeredPath.value = undefined;
    return;
  }

  const [{ inbound, outbound, reading: isReading }, sharing] = await Promise.all([
    workspaceService.invoke("workspace-links", {
      command: "related-documents",
      payload: { filePath },
    }),
    workspaceService.invoke("workspace-tags", {
      command: "related-documents",
      payload: { filePath },
    }),
  ]);
  // An answer about a document that the author left is no answer any longer.
  if (lastActiveFile.value?.path !== filePath) {
    return;
  }

  answeredPath.value = filePath;
  reading.value = isReading;
  const sharedTags = new Map(sharing.map(({ path, tags }) => [path, tags]));
  const linked = [...new Set([...inbound, ...outbound])].map(
    (path): RelatedFile => ({
      file: pathBasename(path),
      path,
      tags: sharedTags.get(path) ?? [],
      link: !outbound.includes(path)
        ? "inbound"
        : inbound.includes(path)
          ? "bidirectional"
          : "outbound",
    }),
  );
  linked.sort((a, b) => b.tags.length - a.tags.length);

  const linkedPaths = new Set(linked.map(({ path }) => path));
  relatedFiles.value = [
    ...linked,
    ...sharing
      .filter(({ path }) => !linkedPaths.has(path))
      .map(
        ({ path, tags }): RelatedFile => ({ file: pathBasename(path), path, tags, link: "none" }),
      ),
  ];
}

function beginDragRelatedFile(event: DragEvent, filePath: string): void {
  event.dataTransfer?.setData(
    "text/x-zettlr-file",
    JSON.stringify({ type: "file", path: filePath }),
  );
}

function requestFile(event: MouseEvent, filePath: string): void {
  changeDocuments(() =>
    ipcRenderer.invoke("documents-provider", {
      command: "open-file",
      payload: {
        path: filePath,
        windowId,
        leafId: lastLeafId.value,
        newTab: event.type === "mousedown" && event.button === 1,
      },
    }),
  ).catch((e) => reportError(e));
}

function getTagsLabel(tagList: string[]): string {
  return trans("This relation is based on %s shared tags: %s", tagList.length, tagList.join(", "));
}
</script>

<style lang="less">
.related-files-panel {
  height: 100%;
  overflow-y: auto;
  padding: 0 var(--chrome-inset);
  box-sizing: border-box;
  font-size: var(--chrome-font-size);

  div.related-files-container div.related-file {
    // The margin and the height together equal the RecycleScroller's fixed
    // item size of 43.
    margin-bottom: 10px;
    display: flex;
    align-items: center;
    padding: 5px;
    height: 35px;
    overflow: hidden;
    border-radius: 4px;
    cursor: pointer;

    &:hover { background-color: var(--chrome-row-hover-bg); }

    span.filename {
      font-size: var(--chrome-section-font-size);
      flex-grow: 8;
      min-width: 0;
    }

    span.icons {
      display: inline-block;
      border-radius: 4px;
      padding: 2px;
      flex-grow: 2;
      flex-shrink: 0;
      text-align: right;
    }
  }
}
</style>
