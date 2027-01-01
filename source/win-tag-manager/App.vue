<template>
  <WindowChrome
    v-bind:title="windowTitle"
    v-bind:titlebar="true"
    v-bind:menubar="false"
    v-bind:show-statusbar="true"
    v-bind:statusbar-controls="statusbarControls"
    v-bind:disable-vibrancy="true"
    v-on:statusbar-click="handleStatusbar($event)"
  >
    <div id="tag-manager">
      <p>
        {{ tagManagerIntro }}
      </p>

      <p>
        <TextControl
          v-model="query"
          v-bind:placeholder="filterPlaceholder"
        ></TextControl>
      </p>

      <hr>

      <p v-if="tags === undefined">
        {{ readingMessage }}
      </p>
      <table v-else>
        <tbody>
          <tr>
            <th style="text-align: left;" v-on:click="changeSorting('name')">
              <cds-icon v-if="sortBy === 'name'" shape="arrow" v-bind:direction="descending ? 'down' : 'up'"></cds-icon>
              {{ tagNameLabel }}
            </th>
            <th style="text-align: left;" v-on:click="changeSorting('color')">
              <cds-icon v-if="sortBy === 'color'" shape="arrow" v-bind:direction="descending ? 'down' : 'up'"></cds-icon>
              {{ colorLabel }}
            </th>
            <th style="text-align: right;" v-on:click="changeSorting('count')">
              {{ countLabel }}
              <cds-icon v-if="sortBy === 'count'" shape="arrow" v-bind:direction="descending ? 'down' : 'up'"></cds-icon>
            </th>
            <th style="text-align: right;" v-on:click="changeSorting('idf')">
              IDF
              <cds-icon v-if="sortBy === 'idf'" shape="arrow" v-bind:direction="descending ? 'down' : 'up'"></cds-icon>
            </th>
            <th>
              Actions <!-- TODO: Translate -->
            </th>
          </tr>
          <tr v-for="tag in filteredTags" v-bind:key="tag.name" class="tag-flex">
            <td style="text-align: left;">
              <span style="flex-shrink: 1;">{{ tag.name }}</span>
            </td>
  
            <td>
              <ColorControl
                v-if="tag.color !== undefined"
                v-model="tag.color"
                v-bind:inline="true"
                v-on:change="hasUnsavedChanges = true"
              ></ColorControl>
  
              <TextControl
                v-if="tag.color !== undefined && tag.desc !== undefined"
                v-model="tag.desc"
                v-bind:inline="true"
                v-bind:placeholder="descriptionPlaceholder"
                v-on:change="hasUnsavedChanges = true"
              ></TextControl>
              <span v-else-if="tag.color !== undefined && tag.desc === undefined">
                No description
              </span>
  
              <ButtonControl
                v-if="tag.color !== undefined"
                v-bind:label="removeColorLabel"
                v-bind:inline="true"
                v-on:click="removeColor(tag.name)"
              ></ButtonControl>
              <ButtonControl
                v-else
                v-bind:label="assignColorLabel"
                v-bind:inline="true"
                v-on:click="assignColor(tag.name)"
              ></ButtonControl>
            </td>
  
            <td style="text-align: right;">
              <span style="flex-shrink: 1;">{{ tag.count }}&times;</span>
            </td>
  
            <!-- IDF shall be displayed rounded to two floating point numbers -->
            <td style="text-align: right;">
              {{ Math.round(tag.idf * 100) / 100 }}
            </td>
  
            <td>
              <TextControl
                v-if="renameActiveFor === tag.name"
                v-model="newTag"
                v-bind:autofocus="true"
                v-bind:placeholder="newTagPlaceholderLabel"
                v-on:confirm="renameTag(tag.name)"
              ></TextControl>
              <ButtonControl
                v-if="renameActiveFor === tag.name"
                v-bind:label="renameTagLabel"
                v-on:click="renameTag(tag.name)"
              ></ButtonControl>
  
              <ButtonControl
                v-else
                v-bind:label="renameTagDefaultLabel"
                v-on:click="renameActiveFor = tag.name"
              ></ButtonControl>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </WindowChrome>
  <WorkspaceEditProposals />
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TagManager
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The tag manager's app entry component.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import ButtonControl from "@common/vue/form/elements/ButtonControl.vue";
import ColorControl from "@common/vue/form/elements/ColorControl.vue";
import TextControl from "@common/vue/form/elements/TextControl.vue";
import WorkspaceEditProposals from "@common/vue/WorkspaceEditProposals.vue";
import WindowChrome from "@common/vue/window/WindowChrome.vue";
import { type StatusbarControl } from "@common/vue/window/WindowStatusbar.vue";
import { useConfigStore } from "source/pinia";
import type { TagUse } from "source/workspace-service/tags/ipc-contract";
import { computed, onBeforeUnmount, ref } from "vue";

const ipcRenderer = window.ipc;

const assignColorLabel = trans("Assign color");
const removeColorLabel = trans("Remove color");
const tagNameLabel = trans("Tag name");
const colorLabel = trans("Color");
const countLabel = trans("Count");
const descriptionPlaceholder = trans("A short description");
const tagManagerIntro = trans(
  "Here you can assign colors to different tags. If a tag is found in a file, its tile in the preview list will receive a colored indicator. The description will be shown on mouse hover.",
);
const windowTitle = trans("Tags Manager");
const filterPlaceholder = trans("Filter tags…");
const newTagPlaceholderLabel = trans("New tag");
const renameTagLabel = trans("Rename");
const renameTagDefaultLabel = trans("Rename tag…");

const configStore = useConfigStore();

/** A tag, with a colour and a description when the author gave it any. */
interface ManagedTag extends TagUse {
  color?: string;
  desc?: string;
}

/** The tags, which are read once all files of the workspaces are. */
const tags = ref<ManagedTag[]>();
const readingMessage = trans("The tags are still being read from the files.");
const hasUnsavedChanges = ref(false);
const renameActiveFor = ref("");
const sortBy = ref<"name" | "idf" | "count" | "color">("name");
const descending = ref(false);
const query = ref("");
const newTag = ref("");

const filteredTags = computed(() => {
  const q = query.value.toLowerCase();
  const copy = (tags.value ?? []).filter((x) => x.name.toLowerCase().includes(q));

  const languagePreferences = [configStore.config.appLang, "en"];
  const coll = new Intl.Collator(languagePreferences, { numeric: true });
  copy.sort((a, b) => {
    if (sortBy.value === "name") {
      return coll.compare(a.name, b.name);
    } else if (sortBy.value === "color") {
      const aCol = a.color !== undefined;
      const bCol = b.color !== undefined;
      if (!aCol && bCol) {
        return 1;
      } else if (aCol && !bCol) {
        return -1;
      } else {
        return 0;
      }
    } else if (sortBy.value === "count") {
      return a.count - b.count;
    } else {
      return a.idf - b.idf;
    }
  });

  if (descending.value) {
    copy.reverse();
  }

  return copy;
});

const statusbarControls = computed<StatusbarControl[]>(() => {
  return [
    {
      type: "button",
      label: trans("Save"),
      id: "save",
      buttonClass: "primary", // It's a primary button
      disabled: tags.value === undefined,
    },
    {
      type: "text",
      label: hasUnsavedChanges.value ? trans("Unsaved changes") : "",
    },
    {
      type: "button",
      label: trans("Close"),
      id: "close",
    },
  ];
});

/** Reads the tags. A tag that the window shows already keeps what the author typed. */
async function readTags(): Promise<void> {
  const [uses, coloredTags] = await Promise.all([
    workspaceService.invoke("workspace-tags", { command: "tags" }),
    workspaceService.invoke("workspace-tags", { command: "get-colored-tags" }),
  ]);
  tags.value = uses.map((use) => {
    const shown = hasUnsavedChanges.value
      ? tags.value?.find(({ name }) => name === use.name)
      : undefined;
    const { color, desc } = shown ?? coloredTags.find(({ name }) => name === use.name) ?? {};
    return { ...use, color, desc };
  });
}

function updateTags(): void {
  readTags().catch((err) => reportError("Could not read the tags", err));
}

updateTags();
onBeforeUnmount(workspaceService.onChange(["workspace-tags-changed"], updateTags));

function handleStatusbar(controlID: string): void {
  if (controlID === "save" && tags.value !== undefined) {
    workspaceService
      .invoke("workspace-tags", {
        command: "set-colored-tags",
        payload: tags.value.flatMap(({ name, color, desc }) =>
          color === undefined || desc === undefined ? [] : [{ name, color, desc }],
        ),
      })
      .then(() => {
        ipcRenderer.send("window-controls", { command: "win-close" });
      })
      .catch((e) => reportError(e));
  } else if (controlID === "close") {
    ipcRenderer.send("window-controls", { command: "win-close" });
  }
}

function removeColor(tagName: string): void {
  const found = tags.value?.find((tag) => tag.name === tagName);
  if (found !== undefined) {
    found.color = undefined;
    found.desc = undefined;
    hasUnsavedChanges.value = true;
  } else {
    reportError(`Could not remove color for tag ${tagName}: Tag not found`);
  }
}

function assignColor(tagName: string): void {
  const found = tags.value?.find((tag) => tag.name === tagName);
  if (found !== undefined) {
    found.color = "#1cb27e";
    found.desc = "";
    hasUnsavedChanges.value = true;
  } else {
    reportError(`Could not assign color to tag ${tagName}: Tag not found`);
  }
}

/**
 * Asks for the rename of a tag. The application shows its edit in this
 * window, and each file changes when the author applies it.
 */
async function renameTag(tagName: string): Promise<void> {
  // The application shows a failure of the command in this window.
  const renamed = await ipcRenderer
    .invoke("application", {
      command: "rename-tag",
      payload: { oldName: tagName, newName: newTag.value },
    })
    .then(
      () => true,
      (err: Error) => {
        reportError(err);
        return false;
      },
    );
  if (!renamed) {
    return;
  }

  newTag.value = "";
  renameActiveFor.value = "";
}

function changeSorting(which: "name" | "color" | "count" | "idf"): void {
  if (sortBy.value === which) {
    descending.value = !descending.value;
  } else {
    sortBy.value = which;
    descending.value = false;
  }
}
</script>

<style lang="less">
div#tag-manager {
  padding: 10px;
  margin-top: 10px;

  cds-icon {
    width: 18px;
    height: 18px;
  }

  p:first-child { margin-bottom: 10px; }

  table {
    width: 100%;
    margin-top: 10px;
    border-collapse: collapse;

    td, th {
      padding: 5px;
      text-align: left;
    }

    tr:nth-child(2n) {
      background-color: rgb(200, 200, 200);
    }
  }
}

body.dark div#tag-manager table tr:nth-child(2n) {
  background-color: rgb(40, 40, 40);
}
</style>
