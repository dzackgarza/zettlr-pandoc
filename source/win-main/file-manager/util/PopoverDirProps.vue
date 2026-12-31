<template>
  <PopoverWrapper v-bind:target="target" v-on:close="emit('close')">
    <div id="dir-props">
      <h4>{{ props.directory.name }}</h4>
      <ul v-if="metadataProblems.length > 0" class="metadata-problems">
        <li v-for="sentence, idx in metadataProblems" v-bind:key="idx">
          <cds-icon shape="warning-standard" solid role="presentation"></cds-icon>
          <span>{{ sentence }}</span>
        </li>
      </ul>
      <div class="properties-info-container">
        <div><span>{{ createdLabel }}: {{ creationTime }}</span></div>
        <div>
          <span>{{ filesLabel }}: {{ formattedFiles }}</span>
        </div>
      </div>
      <div class="properties-info-container">
        <div><span>{{ modifiedLabel }}: {{ modificationTime }}</span></div>
        <div><span>{{ foldersLabel }}: {{ formattedDirs }}</span></div>
      </div>
      <div class="properties-info-container">
        <div>
          <!--
            We display the outer div always as a placeholder to have the word
            count flush right, even if we don't have a git repository
          -->
          <span v-if="props.directory.isGitRepository">
            <cds-icon shape="git"></cds-icon> Git Repository
          </span>
        </div>
        <div><span>{{ formattedWordCount }}</span></div>
      </div>
      <hr>
      <div style="display: flex; justify-content: space-between;">
        <!-- Sorting options -->
        <SelectControl
          v-model="sortingType"
          v-bind:inline="true"
          v-bind:options="sortOptions"
        ></SelectControl>
        <SelectControl
          v-model="sortingDirection"
          v-bind:inline="true"
          v-bind:options="{
            up: ascendingLabel,
            down: descendingLabel
          }"
        ></SelectControl>
      </div>
      <TextControl
        v-if="sortingType === 'metadata'"
        v-model="metadataKey"
        name="dir-props-metadata-key"
        v-bind:label="metadataFieldLabel"
        placeholder="date"
        v-on:confirm="commitMetadataKey"
      ></TextControl>
      <ButtonControl
        v-if="sortingType === 'metadata'"
        id="dir-props-metadata-apply"
        v-bind:label="applyLabel"
        v-on:click="commitMetadataKey"
      ></ButtonControl>
      <hr>
      <div id="dir-props-project">
        <!-- Project options -->
        <!--
          A binding whose manifest gives no book is still a binding: the
          author removes it here.
        -->
        <template v-if="isQuartoProject || boundManifest !== null">
          <span>{{ quartoProjectLabel }}: {{ boundManifest ?? DIRECTORY_MANIFEST }}</span>
          <ButtonControl
            v-if="boundManifest !== null"
            id="unbind-quarto-manifest"
            v-bind:label="unbindManifestLabel"
            v-on:click="unbindManifest"
          ></ButtonControl>
        </template>
        <template v-else>
          <SwitchControl
            v-model="isProject"
            v-bind:label="projectToggleLabel"
          ></SwitchControl>
          <ButtonControl
            v-if="isProject"
            v-bind:label="projectPropertiesLabel"
            v-on:click="openProjectPreferences"
          ></ButtonControl>
          <template v-else>
            <!--
              The manifest of a Quarto book need not sit in the directory it
              describes: a book assembled from symlinks keeps its manifest
              beside the machinery that renders it. Naming it here binds this
              directory to that book.
            -->
            <TextControl
              v-model="manifestBinding"
              name="quarto-manifest"
              v-bind:label="bindManifestLabel"
              v-bind:placeholder="DIRECTORY_MANIFEST"
              v-on:confirm="bindManifest"
            ></TextControl>
            <ButtonControl
              id="select-quarto-manifest"
              v-bind:label="selectManifestLabel"
              v-on:click="selectManifest"
            ></ButtonControl>
          </template>
        </template>
      </div>
      <hr style="clear: both;">
      <!-- Color selector -->
      <div class="color-selector">
        <div
          v-for="color, i in AVAILABLE_DIRECTORY_COLORS"
          v-bind:key="i"
          v-bind:class="{
            'color-swatch': true,
            [color ?? 'null']: true,
            active: directory.settings.color === color
          }"
          v-bind:title="COLOR_SWATCH_LABELS[color ?? 'null'] ?? ''"
          v-on:click="updateColor(color)"
        ></div>
      </div>
      <hr>
      <!-- Directory icon -->
      <div class="icon-selector">
        <div
          v-for="iconElement, idx in icons"
          v-bind:key="idx"
          v-bind:class="{
            active: iconElement.shape === props.directory.settings.icon
          }"
          v-bind:title="iconElement.title"
          v-on:click="updateIcon(iconElement.shape)"
        >
          <cds-icon
            v-if="iconElement.shape !== null"
            v-bind:shape="iconElement.shape"
          ></cds-icon>
        </div>
      </div>
    </div>
  </PopoverWrapper>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DirProps Popover
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Contains a component to display and manage directory properties
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import formatDate from "@common/util/format-date";
import localiseNumber from "@common/util/localise-number";
import showToast from "@common/util/show-toast";
import ButtonControl from "@common/vue/form/elements/ButtonControl.vue";
import SelectControl from "@common/vue/form/elements/SelectControl.vue";
import SwitchControl from "@common/vue/form/elements/SwitchControl.vue";
import TextControl from "@common/vue/form/elements/TextControl.vue";
import PopoverWrapper from "@common/vue/PopoverWrapper.vue";
import type { AnyDescriptor, DirDescriptor, MDFileDescriptor } from "@dts/common/fsal";
import type {
  DirBindQuartoManifestAPI,
  DirBindQuartoManifestOutcome,
} from "source/app/service-providers/commands/dir-bind-quarto-manifest";
import type { DirSettingsCommandAPI } from "source/app/service-providers/commands/dir-settings";
import type { RequestFilesIPCAPI } from "source/app/service-providers/windows";
import { useConfigStore } from "source/pinia";
import { computed, ref, toRef, watch } from "vue";
import {
  choiceForDirectory,
  type Direction,
  directionForDirectory,
  type SortChoice,
  setDirection,
  setMetadataKey,
  setSort,
  sortChoiceLabels,
} from "./explorer-view-menu";
import { metadataProblemSentence, metadataProblemsOf } from "./read-error";

/** Where Quarto looks for a book's manifest when nothing says otherwise. */
const DIRECTORY_MANIFEST = "_quarto.yml";

// Currently defined directory colors
const AVAILABLE_DIRECTORY_COLORS = [
  null,
  "blue",
  "purple",
  "rose",
  "red",
  "orange",
  "yellow",
  "green",
] as const; // Necessary so that we can use it to index the labels

// Labels/titles for the swatches
const COLOR_SWATCH_LABELS = {
  null: trans("Remove the custom color"),
  blue: trans("Assign a blue accent color"),
  purple: trans("Assign a purple accent color"),
  rose: trans("Assign a rose accent color"),
  red: trans("Assign a red accent color"),
  orange: trans("Assign a orange accent color"),
  yellow: trans("Assign a yellow accent color"),
  green: trans("Assign a green accent color"),
} as const;

const ipcRenderer = window.ipc;

const foldersLabel = trans("Directories");
const modifiedLabel = trans("Modified");
const createdLabel = trans("Created");
const filesLabel = trans("Files");
const projectPropertiesLabel = trans("Project Settings…");
const projectToggleLabel = trans("Enable Project");
const quartoProjectLabel = trans("Quarto book");
const bindManifestLabel = trans("Quarto book file");
const selectManifestLabel = trans("Select book file…");
const unbindManifestLabel = trans("Unbind");
const metadataFieldLabel = trans("Metadata field");
const applyLabel = trans("Apply");
const ascendingLabel = trans("ascending");
const descendingLabel = trans("descending");

const icons = [
  { shape: null, title: trans("Reset") },
  { shape: "cog", title: trans("Cog") },
  { shape: "cloud", title: trans("Cloud") },
  { shape: "check", title: trans("Check") },
  { shape: "times", title: trans("Times") },
  { shape: "help-info", title: trans("Help") },
  { shape: "info-standard", title: trans("Info") },
  { shape: "success-standard", title: trans("Success") },
  { shape: "error-standard", title: trans("Error") },
  { shape: "warning-standard", title: trans("Warning") },
  { shape: "bell", title: trans("Bell") },
  { shape: "user", title: trans("Person") },
  { shape: "users", title: trans("People") },
  { shape: "home", title: trans("Home") },
  { shape: "ban", title: trans("Ban") },
  { shape: "image", title: trans("Image") },
  { shape: "eye", title: trans("Eye") },
  { shape: "eye-hide", title: trans("Eye (crossed)") },
  { shape: "calendar", title: trans("Calendar") },
  { shape: "calculator", title: trans("Calculator") },
  { shape: "store", title: trans("Store") },
  { shape: "shopping-bag", title: trans("Shopping bag") },
  { shape: "shopping-cart", title: trans("Shopping cart") },
  { shape: "factory", title: trans("Factory") },
  { shape: "heart", title: trans("Heart") },
  { shape: "heart-broken", title: trans("Heart (broken)") },
  { shape: "talk-bubbles", title: trans("Bubbles") },
  { shape: "chat-bubble", title: trans("Bubble") },
  { shape: "bubble-exclamation", title: trans("Bubble (exclamation)") },
  { shape: "color-palette", title: trans("Colour Palette") },
  { shape: "bars", title: trans("Bars") },
  { shape: "thermometer", title: trans("Thermometer") },
  { shape: "book", title: trans("Book") },
  { shape: "library", title: trans("Library") },
  { shape: "bug", title: trans("Bug") },
  { shape: "note", title: trans("Note") },
  { shape: "lightbulb", title: trans("Lightbulb") },
  { shape: "trash", title: trans("Trash") },
  { shape: "snowflake", title: trans("Snowflake") },
  { shape: "asterisk", title: trans("Asterisk") },
  { shape: "key", title: trans("Key") },
  { shape: "bolt", title: trans("Bolt") },
  { shape: "wrench", title: trans("Wrench") },
  { shape: "flame", title: trans("Flame") },
  { shape: "hourglass", title: trans("Hourglass") },
  { shape: "briefcase", title: trans("Briefcase") },
  { shape: "tools", title: trans("Tools") },
  { shape: "moon", title: trans("Moon") },
  { shape: "sun", title: trans("Sun") },
  { shape: "tree", title: trans("Tree") },
  { shape: "dot-circle", title: trans("Circle (dot)") },
  { shape: "circle", title: trans("Circle") },
  { shape: "video-camera", title: trans("Video camera") },
  { shape: "film-strip", title: trans("Film strip") },
  { shape: "microphone", title: trans("Microphone") },
  { shape: "crown", title: trans("Crown") },
  { shape: "star", title: trans("Star") },
  { shape: "flag", title: trans("Flag") },
  { shape: "envelope", title: trans("Envelope") },
  { shape: "airplane", title: trans("Airplane") },
  { shape: "happy-face", title: trans("Happy emoji") },
  { shape: "neutral-face", title: trans("Neutral emoji") },
  { shape: "sad-face", title: trans("Sad emoji") },
  { shape: "thumbs-up", title: trans("Thumbs up") },
  { shape: "thumbs-down", title: trans("Thumbs down") },
  { shape: "map", title: trans("Map") },
  { shape: "compass", title: trans("Compass") },
  { shape: "map-marker", title: trans("Map marker") },
  { shape: "flask", title: trans("Flask") },
  { shape: "cd-dvd", title: trans("CD/DVD") },
];

const configStore = useConfigStore();

const props = defineProps<{
  target: HTMLElement;
  directory: DirDescriptor;
  children: readonly AnyDescriptor[];
}>();

const emit = defineEmits<(e: "close") => void>();

const sortingType = ref<SortChoice>(choiceForDirectory(props.directory));
const sortingDirection = ref<Direction>(directionForDirectory(props.directory));
const sortOptions = computed(() => Object.fromEntries(sortChoiceLabels(props.directory)));
const metadataKey = ref<string>(metadataKeyOf(props.directory));
const isProject = ref<boolean>(props.directory.settings.project !== null);
const isQuartoProject = computed(
  () => props.directory.settings.project?.manifest.kind === "quarto",
);
const boundManifest = computed(() => props.directory.settings.quartoManifest);
/** The settings file or the manifest of the folder that could not be used. */
const metadataProblems = computed(() =>
  metadataProblemsOf(props.directory).map(metadataProblemSentence),
);
const manifestBinding = ref<string>(props.directory.settings.quartoManifest ?? "");

const creationTime = computed(() => {
  return formatDate(new Date(props.directory.creationtime), configStore.config.appLang, true);
});

const modificationTime = computed(() => {
  return formatDate(new Date(props.directory.modtime), configStore.config.appLang, true);
});

const formattedFiles = computed(() => {
  return localiseNumber(props.children.filter((x) => x.type !== "directory").length);
});

const formattedDirs = computed(() => {
  return localiseNumber(props.children.filter((x) => x.type === "directory").length);
});

const formattedWordCount = computed(() => {
  const totalWords = props.children
    .filter((x): x is MDFileDescriptor => x.type === "file")
    .map((x) => x.wordCount)
    .reduce((prev, cur) => {
      return prev + cur;
    }, 0);

  return trans("%s words", localiseNumber(totalWords));
});

watch(sortingType, updateSort);
watch(sortingDirection, updateDirection);
watch(isProject, updateProject);
watch(toRef(props, "directory"), () => {
  showSavedSorting();
  metadataKey.value = metadataKeyOf(props.directory);
  isProject.value = props.directory.settings.project !== null;
  manifestBinding.value = props.directory.settings.quartoManifest ?? "";
});

/**
 * The front matter field that orders the folder, or the field that the editor
 * suggests when the folder has none.
 */
function metadataKeyOf(directory: DirDescriptor): string {
  return choiceForDirectory(directory) === "metadata"
    ? directory.settings.explorer.sortMetadataKey
    : "date";
}

/**
 * Shows the sorting that the folder has. A change that the application
 * refused leaves the folder as it was, and the controls show that.
 */
function showSavedSorting(): void {
  sortingType.value = choiceForDirectory(props.directory);
  sortingDirection.value = directionForDirectory(props.directory);
}

function openProjectPreferences(): void {
  changeDocuments(() =>
    ipcRenderer.invoke("application", {
      command: "open-project-preferences",
      payload: props.directory.path,
    }),
  ).catch((err) => reportError(err));
  emit("close");
}

function updateIcon(iconShape: string | null): void {
  ipcRenderer
    .invoke("application", {
      command: "set-directory-setting",
      payload: {
        path: props.directory.path,
        settings: { icon: iconShape },
      } satisfies DirSettingsCommandAPI,
    })
    .catch((e) => reportError(e));
}

function updateColor(color: string | null): void {
  ipcRenderer
    .invoke("application", {
      command: "set-directory-setting",
      payload: {
        path: props.directory.path,
        settings: { color },
      } satisfies DirSettingsCommandAPI,
    })
    .catch((e) => reportError(e));
}

/**
 * Sorts the folder by the choice of the control. The controls of a folder
 * that already has that sorting ask for nothing: they show a state, and only
 * a choice of the author is a change. The metadata choice waits for its
 * field.
 */
function updateSort(choice: SortChoice): void {
  if (choice === choiceForDirectory(props.directory) || choice === "metadata") {
    return;
  }
  setSort(props.directory, choice).then(showSavedSorting);
}

/** Reverses the folder. Its sort and its metadata field stay. */
function updateDirection(direction: Direction): void {
  if (direction === directionForDirectory(props.directory)) {
    return;
  }
  setDirection(props.directory, direction).then(showSavedSorting);
}

/** Sorts the folder by the front matter field of the editor. */
function commitMetadataKey(): void {
  const key = metadataKey.value.trim();
  if (key === "") {
    return;
  }
  setMetadataKey(props.directory, key).then(showSavedSorting);
}

/**
 * Binds this directory to the manifest named in the field, so that the book it
 * describes becomes this directory's project.
 */
function bindManifest(): void {
  const manifest = manifestBinding.value.trim();
  if (manifest === "") {
    return;
  }

  sendBinding(manifest);
}

/** Opens a picker on the manifest, and binds this directory to what it names. */
function selectManifest(): void {
  const payload: RequestFilesIPCAPI = {
    filters: [{ name: trans("Quarto manifest"), extensions: ["yml", "yaml"] }],
    multiSelection: false,
  };

  ipcRenderer
    .invoke("request-files", payload)
    .then((chosen: string[]) => {
      if (chosen.length > 0 && chosen[0].trim() !== "") {
        sendBinding(chosen[0]);
      }
    })
    .catch((err) => surfaceBindingFailure(err));
}

/** Removes the binding, and the project derived from the manifest it named. */
function unbindManifest(): void {
  manifestBinding.value = "";
  sendBinding(null);
}

/**
 * Asks the application to bind this directory to a manifest, or to unbind it,
 * and reports a binding it would not make.
 *
 * @param  {string|null}  manifest  The manifest, or null to unbind
 */
function sendBinding(manifest: string | null): void {
  ipcRenderer
    .invoke("application", {
      command: "dir-bind-quarto-manifest",
      payload: { path: props.directory.path, manifest } satisfies DirBindQuartoManifestAPI,
    })
    .then((outcome: DirBindQuartoManifestOutcome) => {
      if (outcome.kind === "rejected") {
        showToast(describeBindingRejection(outcome.reason), "error");
      }
    })
    .catch((err) => reportError(err));
}

/**
 * Reports a manifest picker that failed. The gesture's whole point is a
 * visible outcome, so a failed call says so where the user is looking, not
 * only in the console.
 *
 * @param  {unknown}  err  The error the call rejected with
 */
function surfaceBindingFailure(err: unknown): void {
  reportError(err);
  showToast(
    trans("Could not change the Quarto book: %s", err instanceof Error ? err.message : String(err)),
    "error",
  );
}

/**
 * Says why a directory was not bound to the manifest the user named.
 *
 * @param   {string}  reason  The reason the application gave
 *
 * @return  {string}          What the user needs to know
 */
function describeBindingRejection(
  reason: "not-a-file" | "outside-directory" | "no-such-directory",
): string {
  switch (reason) {
    case "not-a-file":
      return trans("No Quarto book file exists at that path.");
    case "outside-directory":
      return trans("Choose a Quarto book file inside this folder.");
    case "no-such-directory":
      return trans("The directory %s is no longer open.", props.directory.name);
  }
}

function updateProject(): void {
  const hasProject = props.directory.settings.project !== null;
  if (isProject.value === hasProject) {
    return;
  }

  // NOTE: The toggle describes *wanted* behavior
  if (isProject.value) {
    ipcRenderer
      .invoke("application", {
        command: "dir-new-project",
        payload: { path: props.directory.path },
      })
      .catch((e) => projectChangeRefused(e));
  } else {
    ipcRenderer
      .invoke("application", {
        command: "dir-remove-project",
        payload: { path: props.directory.path },
      })
      .catch((e) => projectChangeRefused(e));
  }
}

/**
 * The dispatcher shows the refusal. The switch shows whether the folder is a
 * Project.
 */
function projectChangeRefused(err: unknown): void {
  reportError(err);
  isProject.value = props.directory.settings.project !== null;
}
</script>

<style lang="less">
// Most styles are defined in the File popover
body {
  #dir-props {
    padding: 10px;

    h4 {
      margin-bottom: 10px;
    }

    select.inline {
      margin: 0;
    }

    .switch-group {
      margin: 10px 0;
    }

    // A binding is a path, and a path has nowhere to wrap.
    #dir-props-project span { overflow-wrap: anywhere; }

    .metadata-problems {
      list-style: none;
      margin: 0 0 10px;
      padding: 0;

      li {
        display: flex;
        gap: 6px;
        align-items: flex-start;
        margin-bottom: 4px;
        // The sentence holds a path and the message of the filesystem.
        overflow-wrap: anywhere;
      }

      cds-icon {
        flex: none;
        color: var(--accent-orange);
      }
    }

    .form-control {
      padding: 5px 0;
    }
  }

  .color-selector {
    display: flex;
    justify-content: space-evenly;

    .color-swatch {
      width: 24px;
      height: 24px;
      border-radius: 12px;
      border: 2px solid var(--grey-2);
      cursor: pointer;

      &.active {
        border-color: #1cb27e;
      }

      &.blue { background-color: var(--accent-blue); }
      &.purple { background-color: var(--accent-purple); }
      &.rose { background-color: var(--accent-rose); }
      &.red { background-color: var(--accent-red); }
      &.orange { background-color: var(--accent-orange); }
      &.yellow { background-color: var(--accent-yellow); }
      &.green { background-color: var(--accent-green); }
    }
  }

  .icon-selector {
    cds-icon {
      width: 18px;
      height: 18px;
    }

    display: grid;
    grid-template-columns: repeat(10, 1fr);

    div {
      display: flex;
      justify-content: center;
      align-items: center;
      width: 24px;
      height: 24px;
      &:hover, &.active { background-color: rgb(180, 180, 180); }
    }
  }

  &.dark .icon-selector div:hover, &.dark .icon-selector div.active {
    background-color: rgb(90, 90, 90);
  }
}

body.darwin {
  .icon-selector div {
    border-radius: 2px;
    &:hover { background-color: rgb(180, 180, 180); }
    &.active { background-color: var(--system-accent-color, --c-primary) }
  }

  &.dark .icon-selector div:hover {
    background-color: rgb(90, 90, 90);
  }
}
</style>
