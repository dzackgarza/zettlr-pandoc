<template>
  <div class="tree-item-container">
    <div
      v-bind:class="{
        'tree-item': true,
        'chrome-row': true,
        'chrome-row-active': isSelected,
        'collapsed': !open && item.type === 'directory',
        [item.type]: true,
        [item.type === 'directory' ? item.settings.color ?? '' : '']: true,
        selected: isSelected,
        active: active,
        project: item.type === 'directory' && item.settings.project != null,
        'is-ignored': isIgnored,
        'is-unreadable': readError !== undefined,
        'has-metadata-problem': metadataProblems.length > 0,
        root: isRoot
      }"
      v-bind:data-id="item.type === 'file' ? item.id : ''"
      v-bind:data-path="item.path"
      v-bind:data-read-error="readError?.code"
      v-bind:data-metadata-problem="metadataProblemSources(item)"
      v-bind:style="{
        'padding-left': `calc(${depth} * var(--chrome-indent) + var(--chrome-inset))`
      }"
      v-on:click.stop="sel"
      v-on:auxclick.stop="sel"
      v-on:contextmenu="handleContextMenu"
      v-on:dragover="acceptDrags"
      v-on:dragenter="enterDragging"
      v-on:dragleave="leaveDragging"
      v-on:drop="handleDrop"
    >
      <!-- First: Secondary icon (if its a directory and it has children) -->
      <span
        class="item-icon"
        aria-hidden="true"
        v-on:click.stop="maybeUncollapse"
        v-on:auxclick.stop.prevent="maybeUncollapse"
      >
        <cds-icon
          v-if="secondaryIcon !== false"
          v-bind:shape="secondaryIcon"
          role="presentation"
          v-bind:direction="angleDirection"
          v-bind:class="{
            'is-solid': typeof secondaryIcon !== 'boolean' && [ 'disconnect', 'blocks-group' ].includes(secondaryIcon),
            'special': typeof secondaryIcon !== 'boolean'
          }"
        />
      </span>
      <!-- Second: Primary icon (The folder, file, or custom icon) -->
      <span class="toggle-icon" aria-hidden="true">
        <!-- If the customIcon is set to 'writing-target' we need to display our
        custom progress ring, instead of a regular icon -->
        <RingProgress
          v-if="primaryIcon === 'writing-target'"
          v-bind:ratio="writingTargetPercent"
        ></RingProgress>
        <!-- Otherwise, display whatever the secondary Icon is -->
        <cds-icon
          v-else
          v-bind:shape="primaryIcon"
          role="presentation"
          v-bind:class="{
            'special': typeof primaryIcon !== 'boolean' && ![ 'right', 'down' ].includes(primaryIcon)
          }"
          v-bind:solid="typeof primaryIcon !== 'boolean' && [ 'disconnect', 'blocks-group', 'warning-standard' ].includes(primaryIcon)"
        ></cds-icon>
      </span>
      <span
        ref="displayText"
        v-bind:class="{
          'display-text': true,
          'highlight': canAcceptDraggable
        }"
        role="button"
        v-bind:aria-label="`Select ${item.name}`"
        v-bind:draggable="!isRoot && !nameEditing"
        v-bind:title="rowTitle"
        v-on:dragstart="beginDragging"
        v-on:drag="onDragHandler"
      >
        <template v-if="!nameEditing">
          <DocumentName
            class="display-name"
            :label="label"
          />
        </template>
        <template v-else>
          <input
            ref="nameEditingInput"
            data-rename-field
            type="text"
            class="filename-input"
            v-bind:placeholder="filenameInputPlaceholder"
            v-model="fieldText"
            v-on:keydown.enter.prevent="finishNameEditing(($event.target as HTMLInputElement).value)"
            v-on:keydown.esc.prevent="nameEditing = false"
            v-on:keydown.stop=""
            v-on:blur="onNameFieldBlur($event, () => (nameEditing = false))"
            v-on:click.stop=""
          >
        </template>
        <span
          v-if="hasDuplicateName"
          class="dir"
        >
          &nbsp;({{ dirname }})
        </span>
        <span
          v-if="projectMembership !== undefined"
          v-bind:class="[
            'project-membership',
            projectMembership.status,
            projectMembership.manifestKind
          ]"
          v-bind:title="projectMembershipTitle"
          v-bind:aria-label="projectMembershipTitle"
        >
          <span class="membership-icon" aria-hidden="true">
            <cds-icon
              v-bind:shape="projectMembership.manifestKind === 'quarto' ? 'book' : 'blocks-group'"
              role="presentation"
            ></cds-icon>
          </span>
          <span
            v-if="projectMembership.status === 'included' && projectMembership.position !== undefined"
            class="membership-position"
            aria-hidden="true"
          >{{ projectMembership.position }}</span>
        </span>
      </span>
    </div>
    <div
      v-if="operationType !== undefined"
      v-bind:style="{
        'padding-left': `${(depth + 2) * 15 + 10}px`
      }"
    >
      <input
        ref="newObjectInput"
        class="filename-input"
        type="text"
        v-model="fieldText"
        v-bind:placeholder="filenameInputPlaceholder"
        v-on:keydown.enter.prevent="finishOperation(($event.target as HTMLInputElement).value)"
        v-on:keydown.esc.prevent="operationType = undefined"
        v-on:keydown.stop=""
        v-on:blur="onNameFieldBlur($event, () => (operationType = undefined))"
        v-on:click.stop=""
      >
    </div>
  </div>

  <!-- Popovers -->
  <PopoverDirProps
    v-if="showPopover && displayText !== null && item.type === 'directory'"
    v-bind:target="displayText"
    v-bind:directory="item"
    v-bind:children="children ?? []"
    v-on:close="showPopover = false"
  ></PopoverDirProps>
  <PopoverFileProps
    v-if="showPopover && displayText !== null && item.type !== 'directory'"
    v-bind:target="displayText"
    v-bind:file="item"
    v-on:close="showPopover = false"
  ></PopoverFileProps>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TreeItem Vue Component
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Controls a single row of the file tree. The tree gives an
 *                  instance another item when it scrolls.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import {
  effectiveExplorerDisplayForDirectory,
  projectMembershipForPath,
} from "@common/util/explorer-ordering";
import DocumentName from "@common/vue/DocumentName.vue";
import RingProgress from "@common/vue/window/toolbar-controls/RingProgress.vue";
import type { AnyDescriptor, DirDescriptor } from "@dts/common/fsal";
import { hasExt } from "@dzack/pandoc-editor/util/file-extension";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import {
  hasDataExt,
  hasImageExt,
  hasMSOfficeExt,
  hasOpenOfficeExt,
  hasPDFExt,
} from "source/common/util/file-extention-checks";
import {
  useConfigStore,
  useFolderChildren,
  useIgnoreRulesStore,
  useWindowStateStore,
  useWorkspaceStore,
  useWritingTargetsStore,
} from "source/pinia";
import { computed, onUnmounted, ref, watch } from "vue";
import getDocumentLabel from "../util/document-labels";
import { useItemComposable } from "./util/item-composable";
import { onNameFieldBlur } from "./util/name-field-blur";
import PopoverDirProps from "./util/PopoverDirProps.vue";
import PopoverFileProps from "./util/PopoverFileProps.vue";
import {
  metadataProblemSentence,
  metadataProblemSources,
  metadataProblemsOf,
  readErrorOf,
  readErrorSentence,
} from "./util/read-error";

const ipcRenderer = window.ipc;

const emit = defineEmits<(e: "toggle-file-list") => void>();

const props = defineProps<{
  // How deep is this tree item nested?
  depth: number;
  hasDuplicateName: boolean;
  item: AnyDescriptor;
  // The folder that holds the item, if the app lists it
  owner: DirDescriptor | undefined;
  // Whether the tree shows the children of this folder below it
  open: boolean;
  // The children that match the filter; undefined without a filter
  matchingChildren: readonly AnyDescriptor[] | undefined;
  // Whether the row is the cursor of the keyboard navigation
  active: boolean;
  windowId: string;
}>();

// const collapsed = ref<boolean>(true) // Initial: collapsed list (if there are children)
const collapsed = computed(
  () => !windowStateStore.uncollapsedDirectories.includes(props.item.path),
);
const canAcceptDraggable = ref<boolean>(false); // Helper var set to true while something hovers over this element
const uncollapseTimeout = ref<undefined | ReturnType<typeof setTimeout>>(undefined); // Used to uncollapse directories during drag&drop ops
const nameEditingInput = ref<HTMLInputElement | null>(null);
const displayText = ref<HTMLDivElement | null>(null);
const newObjectInput = ref<HTMLInputElement | null>(null);

// A closed folder shows whether it has children, and its properties count them.
const childrenByFolder = useFolderChildren(() =>
  props.item.type === "directory" ? [props.item.path] : [],
);
const children = computed(() => childrenByFolder.value.get(props.item.path));

const configStore = useConfigStore();
const windowStateStore = useWindowStateStore();
const writingTargetsStore = useWritingTargetsStore();
const workspaceStore = useWorkspaceStore();
const ignoreRulesStore = useIgnoreRulesStore();

const {
  nameEditing,
  showPopover,
  operationType,
  fieldText,
  beginDragging,
  onDragHandler,
  handleContextMenu,
  requestSelection,
  finishNameEditing,
  finishOperation,
  isDirectory,
  selectedFile,
  selectedDir,
} = useItemComposable(
  () => props.item,
  displayText,
  props.windowId,
  nameEditingInput,
  newObjectInput,
  "tree",
);

const filenameInputPlaceholder = trans("Enter a name");

function sel(event: MouseEvent): void {
  requestSelection(event);
  // We have one problem: We can't emit events from within the composable, so we
  // have to wrap this function for one specific instance: When the user clicks
  // again on the already selected directory, the file manager must toggle to
  // the file list. This doesn't work by implication because the configuration
  // doesn't update if oldValue === newValue.
  if (selectedDir.value === props.item.path) {
    emit("toggle-file-list");
  }
}

/**
 * The secondary icon's shape -- this is the visually FIRST icon to be
 * displayed. Displays either an angle (for directories with children), or
 * nothing.
 *
 * @return  {string|boolean}  False if no secondary icon
 */
const secondaryIcon = computed(() => (hasShownChildren.value ? "angle" : false));

/**
 * The primary icon's shape -- this is the visually SECOND icon to be
 * displayed. Returns an icon appropriate to the item we are representing.
 *
 * @return  {string}  The icon name (as in: cds-shape)
 */
const primaryIcon = computed(() => {
  const { attachmentExtensions } = configStore.config;

  if (readError.value !== undefined || metadataProblems.value.length > 0) {
    return "warning-standard";
  } else if (props.item.type === "file" && writingTarget.value !== undefined) {
    return "writing-target";
  } else if (props.item.type === "file") {
    return "markdown";
  } else if (props.item.type === "code") {
    return "code";
  } else if (props.item.type === "other") {
    if (hasImageExt(props.item.path)) {
      return "image";
    } else if (hasPDFExt(props.item.path)) {
      return "pdf-file";
    } else if (hasMSOfficeExt(props.item.path)) {
      return "file";
    } else if (hasOpenOfficeExt(props.item.path)) {
      return "file";
    } else if (hasDataExt(props.item.path)) {
      return "code";
    } else if (hasExt(props.item.path, attachmentExtensions)) {
      return "file-group";
    } else {
      return "unknown-status";
    }
  } else if (props.item.type === "directory" && props.item.dirNotFoundFlag === true) {
    return "disconnect";
  } else if (props.item.type === "directory" && props.item.settings.project !== null) {
    // Indicate that this directory has a project.
    return "blocks-group";
  } else if (props.item.type === "directory" && props.item.settings.icon != null) {
    // Display the custom icon
    return props.item.settings.icon;
  } else {
    return props.open ? "folder-open" : "folder";
  }
});

/**
 * The direction of the folder's angle icon: Right if collapsed, down if
 * uncollapsed. Can be undefined.
 *
 * @return  {string}  Either 'right' or 'down'
 */
const angleDirection = computed(() => (props.open ? "down" : "right"));

const writingTarget = computed<
  undefined | { path: string; mode: "words" | "chars"; count: number }
>(() => {
  if (props.item.type !== "file") {
    return undefined;
  } else {
    return writingTargetsStore.targets.find((x) => x.path === props.item.path);
  }
});

const writingTargetPercent = computed(() => {
  if (writingTarget.value !== undefined && props.item.type === "file") {
    const count =
      writingTarget.value.mode === "words" ? props.item.wordCount : props.item.charCount;

    let ratio = count / writingTarget.value.count;
    return Math.min(1, ratio);
  } else {
    return 0.0;
  }
});

/**
 * Returns true if this item is a root item
 */
const isRoot = computed(() => workspaceStore.openPaths.includes(props.item.path));

/**
 * Returns true if an ignore rule matches this item. The app lists such an
 * item only while the reveal toggle is on.
 */
const isIgnored = computed(() => {
  return (
    ignoreRulesStore.sources.showIgnored &&
    ignoreRulesStore.filter.matches(props.item.path, props.item.type === "directory")
  );
});

/** Why the text of this file could not be read; undefined for a file that was read. */
const readError = computed(() => readErrorOf(props.item));

/** The settings file or the manifest of this folder that could not be used. */
const metadataProblems = computed(() => metadataProblemsOf(props.item));

/** The path of the item and each cause that the application could not read it for. */
const rowTitle = computed(() =>
  [
    props.item.path,
    ...(readError.value === undefined ? [] : [readErrorSentence(readError.value)]),
    ...metadataProblems.value.map(metadataProblemSentence),
  ].join("\n"),
);

/**
 * Returns true if the file manager mode is set to "combined"
 */
const combined = computed(() => configStore.config.fileManagerMode === "combined");

/**
 * Returns the (containing) directory name.
 */
const dirname = computed(() => pathBasename(props.item.dir));

/**
 * Whether the folder has children that the tree can show. A folder that is not
 * read yet can be opened, and its children come below it when they are known.
 */
const hasShownChildren = computed(() => {
  const known = props.matchingChildren ?? children.value;
  if (known === undefined) {
    return props.item.type === "directory";
  }
  // The thin and expanded modes list only folders in the tree.
  return known.some((child) => combined.value || child.type === "directory");
});

const label = computed(() => {
  const display =
    props.owner === undefined
      ? configStore.config.fileNameDisplay
      : effectiveExplorerDisplayForDirectory(
          props.owner,
          workspaceStore.projectDirectories,
          configStore.config.fileNameDisplay,
        );
  return getDocumentLabel(props.item, display);
});

const projectMembership = computed(() =>
  props.item.type === "directory"
    ? undefined
    : projectMembershipForPath(props.item.path, workspaceStore.projectDirectories),
);

const projectMembershipTitle = computed(() => {
  const membership = projectMembership.value;
  if (membership === undefined) return "";
  if (membership.status === "omitted") {
    return membership.manifestKind === "quarto"
      ? trans("This document is not included in the Quarto book")
      : trans("This document is not included in the Project");
  }
  return membership.manifestKind === "quarto"
    ? trans("Book chapter %s", String(membership.position ?? ""))
    : trans("Project file %s", String(membership.position ?? ""));
});

const isSelected = computed(() => {
  if (props.item.type === "directory") {
    return selectedDir.value === props.item.path;
  } else {
    return selectedFile.value?.path === props.item.path;
  }
});

// We need to reset the scroll position when exiting editing mode
// so that the filename is displayed within the element correctly.
// It would otherwise be offset to the left edge of the container.
watch(nameEditing, (isEditing) => {
  if (!isEditing && displayText.value !== null) {
    displayText.value.scrollLeft = 0;
  }
});

// A drag movement that waits over a folder belongs to that folder.
watch(
  () => props.item.path,
  () => stopWaitingToUncollapse(),
);
onUnmounted(stopWaitingToUncollapse);

/** Ends the state that a drag movement over this row began. */
function stopWaitingToUncollapse(): void {
  canAcceptDraggable.value = false;
  if (uncollapseTimeout.value !== undefined) {
    clearTimeout(uncollapseTimeout.value);
    uncollapseTimeout.value = undefined;
  }
}

/**
 * Called when a drag operation enters this item; adds a highlight class
 */
function enterDragging(_event: DragEvent): void {
  if (!isDirectory.value) {
    return;
  }

  canAcceptDraggable.value = true;

  if (!collapsed.value) {
    return;
  }

  uncollapseTimeout.value = setTimeout(() => {
    windowStateStore.uncollapsedDirectories.push(props.item.path);
    uncollapseTimeout.value = undefined;
  }, 1000);
}

/**
 * The oppossite of enterDragging; removes the highlight class
 */
function leaveDragging(_event: DragEvent): void {
  if (!isDirectory.value) {
    return;
  }

  stopWaitingToUncollapse();
}

/**
 * Called whenever something is dropped onto the element.
 * Only executes if it's a valid tree-item/file-list object.
 */
function handleDrop(event: DragEvent): void {
  stopWaitingToUncollapse();
  event.preventDefault();

  if (!isDirectory.value) {
    return;
  }

  if (event.dataTransfer === null) {
    return;
  }

  // Now we have to be careful. The user can now ALSO
  // drag and drop files right onto the list. So we need
  // to make sure it's really an element from in here and
  // NOT a file, because these need to be handled by the
  // app itself.
  let data;

  try {
    const eventData = event.dataTransfer.getData("text/x-zettlr-file");
    data = JSON.parse(eventData); // Throws error if eventData === ''
  } catch (err) {
    // Error in JSON stringifying (either b/c malformed or no text)
    return;
  }

  // The user dropped the file onto itself
  if (data.path === props.item.path) {
    return;
  }

  // Finally, request the move!
  ipcRenderer
    .invoke("application", {
      command: "request-move",
      payload: {
        from: data.path,
        to: props.item.path,
      },
    })
    .catch((err) => reportError(err));
}

/**
 * Makes sure the browser doesn't do unexpected stuff when dragging, e.g., external files.
 * @param {DragEvent} event The drag event
 */
function acceptDrags(event: DragEvent): void {
  // We need to constantly preventDefault to ensure
  // that, e.g., a Python or other script file doesn't
  // override the location.href to display.
  event.preventDefault();
}

/**
 * Helper function to toggle the collapsed status on a directory item with children
 */
function maybeUncollapse(): void {
  if (!hasShownChildren.value) {
    return;
  }

  if (collapsed.value) {
    windowStateStore.uncollapsedDirectories.push(props.item.path);
  } else {
    const idx = windowStateStore.uncollapsedDirectories.indexOf(props.item.path);
    if (idx > -1) {
      windowStateStore.uncollapsedDirectories.splice(idx, 1);
    }
  }
}
</script>

<style lang="less">
body {
  div.tree-item-container {
    font-size: 13px;

    .tree-item {
      white-space: nowrap;

      // Available directory colors (the colors are CSS variables specified
      // in WindowChrome.vue and string-values defined in PopoverDirProps.vue)
      &.blue { color: var(--accent-blue); }
      &.purple { color: var(--accent-purple); }
      &.rose { color: var(--accent-rose); }
      &.red { color: var(--accent-red); }
      &.orange { color: var(--accent-orange); }
      &.yellow { color: var(--accent-yellow); }
      &.green { color: var(--accent-green); }
      &.is-ignored { opacity: 0.58; }
      &.is-unreadable .toggle-icon,
      &.has-metadata-problem .toggle-icon { color: var(--accent-orange); }

      .item-icon, .toggle-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        flex-shrink: 0; // Prevent shrinking; only the display text should
      }

      // These inputs should be more or less "invisible"
      input.filename-input {
        border: none;
        border-radius: 0;
        font-family: inherit;
        font-size: inherit;
        background-color: inherit;
        width: auto;
        field-sizing: content;
        padding: 1px 3px;
      }

      .display-text {
        display: flex;
        align-items: center;
        min-width: 0;
        flex: 1 1 auto;
        padding: 3px 5px;
        margin-right: 8px;

        .display-name {
          min-width: 0;
        }

        .dir {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .project-membership {
          flex: 0 0 auto;
          display: inline-flex;
          align-items: center;
          gap: 1px;
          margin-left: 5px;
          color: var(--chrome-text-muted);
          line-height: 1;

          .membership-icon {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 13px;
            height: 13px;

            cds-icon {
              width: 13px;
              height: 13px;
              min-width: 13px;
              min-height: 13px;
            }
          }

          .membership-position {
            min-width: 7px;
            font-size: 9px;
            line-height: 10px;
            font-variant-numeric: tabular-nums;
            text-align: center;
          }

          &.omitted {
            opacity: 0.62;

            .membership-icon::after {
              content: '';
              position: absolute;
              left: -1px;
              top: 6px;
              width: 15px;
              height: 1px;
              background: currentColor;
              transform: rotate(-45deg);
              transform-origin: center;
            }
          }
        }
      }
      // Here, the padding has to be reset in order for
      // the padding around the input element to not change
      // the overall size of the display element.
      .display-text:has(input.filename-input) {
        padding: 2px 2px;

        // This enables selecting and dragging to scroll
        overflow: auto;
        text-overflow: unset;

        // Disable scrollbars
        &::-webkit-scrollbar {
          display: none;
        }
      }

      &.project {
        color: rgb(220, 45, 45);
      }

      // The keyboard-navigation cursor: the row reads as hovered.
      &.active {
        background-color: var(--chrome-row-hover-bg);
      }
    }
  }

  &.dark div.tree-item-container {
    .tree-item {
      &.project {
        color: rgb(240, 98, 98);
      }
    }
  }
}

body.darwin {
  .tree-item {
    color: rgb(53, 53, 53);

    // On macOS, non-standard icons are normally displayed in color
    clr-icon.special { color: var(--system-accent-color, --c-primary); }

    input.filename-input {
      border-radius: 4px;
    }

    .display-text {
      border-radius: 4px;

      &.highlight {
        outline-width: 2px;
        outline-color: var(--system-accent-color, --c-primary);
        outline-style: solid;
      }
    }
  }

  &.dark {
    .tree-item {
      color: rgb(240, 240, 240);
    }
  }
}

body.win32 {
  .tree-item {
    .display-text {
      &.highlight {
        // This class is applied on drag & drop
        background-color: var(--system-accent-color, --c-primary);
        color: var(--system-accent-color-contrast, --c-primary-contrast);
      }
    }
  }
}

body.linux {
  .tree-item {
    .display-text {
      &.highlight {
        // This class is applied on drag & drop
        background-color: var(--system-accent-color, --c-primary);
        color: var(--system-accent-color-contrast, --c-primary-contrast);
      }
    }
  }
}
</style>
