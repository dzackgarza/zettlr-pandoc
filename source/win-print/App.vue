<template>
  <WindowChrome
    v-bind:title="windowTitle"
    v-bind:titlebar="true"
    v-bind:menubar="false"
    v-bind:show-toolbar="true"
    v-bind:toolbar-controls="toolbarControls"
    v-bind:disable-vibrancy="true"
    v-on:toolbar-click="handleClick($event)"
  >
    <iframe
      v-if="page !== undefined"
      id="print-page"
      v-bind:src="page"
      v-bind:title="windowTitle"
    ></iframe>
  </WindowChrome>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Print
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This component displays the print window: the HTML export
 *                  of the document, as `exporter/document-html.ts` writes it.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import WindowChrome from "@common/vue/window/WindowChrome.vue";
import { type ToolbarControl } from "@common/vue/window/WindowToolbar.vue";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { computed, onMounted, ref } from "vue";

const ipcRenderer = window.ipc;

const toolbarControls: ToolbarControl[] = [
  {
    type: "spacer",
    id: "spacer-one",
    size: "5x",
  },
  {
    type: "button",
    label: "",
    id: "print",
    icon: "printer",
  },
];

const searchParams = new URLSearchParams(window.location.search);
const filePath = searchParams.get("file") ?? "";

const windowTitle = computed(() => {
  if (filePath !== "") {
    document.title = pathBasename(filePath);
    return pathBasename(filePath);
  } else {
    document.title = trans("Print…");
    return trans("Print…");
  }
});

/** The address of the exported page, when the export has written it. */
const page = ref<string | undefined>(undefined);

onMounted(() => {
  if (filePath === "") {
    return;
  }
  ipcRenderer
    .invoke("application", { command: "print-page", payload: filePath })
    .then((address: string) => {
      page.value = address;
    })
    // The dispatcher showed the failure of the command in this window.
    .catch((failure: Error) => reportError(failure));
});

function handleClick(buttonID?: string): void {
  if (buttonID === "print") {
    ipcRenderer
      .invoke("application", { command: "print-send" })
      .catch((failure: Error) => reportError(failure));
  }
}
</script>

<style lang="less">
#print-page {
  display: block;
  width: 100%;
  height: 100%;
  border: none;
  // The page of an export is made for paper.
  background-color: white;
}
</style>
