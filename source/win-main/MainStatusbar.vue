<template>
  <div
    id="main-statusbar"
    class="main-statusbar"
    v-on:mousedown.prevent
  >
    <div
      v-if="info !== undefined"
      class="main-statusbar-group main-statusbar-left"
    >
      <button
        v-if="info.project !== undefined"
        type="button"
        class="main-statusbar-item"
        data-statusbar-item="project"
        v-bind:title="projectTitle"
        v-on:click="openProjectMenu($event)"
      >
        <cds-icon
          shape="blocks-group"
          role="presentation"
        ></cds-icon>
        <span>{{ projectCountLabel }}</span>
      </button>
      <button
        v-if="isMarkdown"
        type="button"
        class="main-statusbar-item"
        data-statusbar-item="magic-quotes"
        v-bind:data-autocorrect="autoCorrectActive ? 'on' : 'off'"
        v-bind:title="magicQuotesTitle"
        v-on:click="openMagicQuotesMenu($event)"
      >
        <span class="main-statusbar-chip">{{ magicQuotes.primary }}</span>
        <span class="main-statusbar-chip">{{ magicQuotes.secondary }}</span>
      </button>
      <button
        v-if="isMarkdown"
        type="button"
        class="main-statusbar-item"
        data-statusbar-item="rendering-mode"
        v-bind:title="renderingModeTitle"
        v-on:click="toggleRenderingMode()"
      >
        {{ renderingModeLabel }}
      </button>
      <button
        v-if="isMarkdown"
        type="button"
        class="main-statusbar-item"
        data-statusbar-item="readability"
        v-bind:title="readabilityTitle"
        v-bind:aria-pressed="info.readabilityMode"
        v-on:click="emit('toggle-readability')"
      >
        <cds-icon
          v-bind:shape="info.readabilityMode ? 'eye' : 'eye-hide'"
          role="presentation"
        ></cds-icon>
      </button>
      <span
        class="main-statusbar-text"
        data-statusbar-item="cursor"
      >{{ cursorLabel }}</span>
      <span
        class="main-statusbar-text"
        data-statusbar-item="words"
      >{{ wordsLabel }}</span>
      <span
        class="main-statusbar-text"
        data-statusbar-item="chars"
      >{{ charsLabel }}</span>
      <button
        v-if="encoding !== undefined && encoding !== 'utf-8'"
        type="button"
        class="main-statusbar-item"
        data-statusbar-item="encoding"
        v-bind:title="encodingTitle"
        v-on:click="openEncodingMenu($event)"
      >
        {{ ENCODING_NAMES[encoding] }}
      </button>
      <span
        v-if="inputMode !== 'default'"
        class="main-statusbar-text"
        data-statusbar-item="input-mode"
      >{{ inputModeLabel }}</span>
      <button
        v-if="info.languageTool.state === 'idle'"
        type="button"
        class="main-statusbar-item"
        data-statusbar-item="language-tool"
        v-bind:title="languageToolTitle"
        v-on:click="openLanguageToolMenu($event)"
      >
        LanguageTool: <cds-icon
          shape="check"
          role="presentation"
        ></cds-icon> {{ languageToolLanguage }}
      </button>
      <span
        v-else-if="info.languageTool.state === 'running'"
        class="main-statusbar-text"
        data-statusbar-item="language-tool"
      >
        LanguageTool: <cds-icon
          shape="hourglass"
          role="presentation"
        ></cds-icon>
      </span>
      <span
        v-else-if="info.languageTool.state === 'error'"
        class="main-statusbar-text"
        data-statusbar-item="language-tool"
      >
        LanguageTool: <cds-icon
          shape="exclamation-triangle"
          role="presentation"
        ></cds-icon> ({{ info.languageTool.message }})
      </span>
      <button
        type="button"
        class="main-statusbar-item"
        data-statusbar-item="diagnostics"
        v-bind:title="diagnosticsTitle"
        v-on:click="emit('toggle-lint-panel')"
      >
        <span :class="{ 'has-errors': info.diagnostics.error > 0 }">
          <cds-icon
            shape="times-circle"
            role="presentation"
          ></cds-icon> {{ info.diagnostics.error }}
        </span>
        <cds-icon
          shape="warning-standard"
          role="presentation"
        ></cds-icon> {{ info.diagnostics.warning }}
        <cds-icon
          shape="help-info"
          role="presentation"
        ></cds-icon> {{ info.diagnostics.info }}
      </button>
    </div>
    <div class="main-statusbar-group main-statusbar-right">
      <NotificationCenter></NotificationCenter>
      <button
        id="statusbar-pomodoro"
        type="button"
        class="main-statusbar-item"
        v-bind:title="pomodoroLabel"
        v-bind:aria-label="pomodoroLabel"
        v-on:click="emit('pomodoro')"
      >
        <RingProgress
          v-bind:ratio="props.pomodoroRatio"
          v-bind:color="props.pomodoroColour"
          v-bind:circle-size="14"
          v-bind:line-width="2"
        ></RingProgress>
      </button>
      <span
        v-if="tasks.length > 0"
        class="main-statusbar-tasks"
        data-statusbar-item="tasks"
      >
        <button
          v-if="newestTask !== undefined"
          type="button"
          class="main-statusbar-item"
          data-statusbar-item="running-task"
          v-bind:title="runningTitle"
          v-on:click="emit('tasks')"
        >
          <span>{{ runningLabel }}</span>
          <TaskProgressIndicator
            :label="newestTask.title"
            :percentage="newestTask.currentTaskPercentage"
            compact
          />
        </button>
        <IrisIndicator
          id="long-running-tasks"
          v-bind:tasks-in-progress="taskCount(TaskStatus.ongoing)"
          v-bind:tasks-success="taskCount(TaskStatus.finished)"
          v-bind:tasks-failed="taskCount(TaskStatus.error)"
          v-bind:tasks-aborted="taskCount(TaskStatus.aborted)"
          v-on:click="emit('tasks')"
        ></IrisIndicator>
      </span>
      <button
        v-if="props.updateAvailable"
        id="statusbar-update"
        type="button"
        class="main-statusbar-item main-statusbar-update"
        v-bind:title="updateLabel"
        v-on:click="emit('update')"
      >
        <cds-icon
          shape="download"
          role="presentation"
        ></cds-icon>
        <span>{{ updateLabel }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        MainStatusbar
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The main window's one status bar, spanning the window
 *                  bottom. Its left group shows the active editor from the
 *                  document info the editor publishes to the window state
 *                  store (project, MagicQuotes, rendering mode, readability,
 *                  cursor, counts, encoding, input mode, LanguageTool, diagnostics);
 *                  its right group carries the window-level items: the
 *                  notification center, the Pomodoro ring, the
 *                  long-running-task indicator with the progress of the
 *                  newest running task and, when an update
 *                  exists, the update item. The bar computes
 *                  nothing about the document; it renders and emits.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { navigationMenuItems } from "@common/modules/markdown-editor/plugins/project-info-field";
import showPopupMenu, {
  type AnyMenuItem,
} from "@common/modules/window-register/application-menu-helper";
import { saveAsUtf8Action } from "@common/util/disk-version-actions";
import { ENCODING_NAMES } from "@common/util/encoding-names";
import localiseNumber from "@common/util/localise-number";
import IrisIndicator from "@common/vue/IrisIndicator.vue";
import TaskProgressIndicator from "@common/vue/TaskProgressIndicator.vue";
import RingProgress from "@common/vue/window/toolbar-controls/RingProgress.vue";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  useConfigStore,
  useDocumentTreeStore,
  useLRTStore,
  useWindowStateStore,
} from "source/pinia";
import { TaskStatus } from "source/pinia/lrt-store";
import { computed } from "vue";
import NotificationCenter from "./NotificationCenter.vue";
import { languageToolMenuItems, magicQuotesMenuItems, magicQuotesPairFor } from "./statusbar-menus";

const props = defineProps<{
  /** The Pomodoro phase's progress, 0 to 1. */
  pomodoroRatio: number;
  pomodoroColour: string;
  updateAvailable: boolean;
}>();

const emit = defineEmits<{
  (e: "pomodoro"): void;
  (e: "tasks"): void;
  (e: "update"): void;
  (e: "toggle-readability"): void;
  (e: "toggle-lint-panel"): void;
  (e: "set-language-tool-language", language: string): void;
  (e: "open-file", path: string): void;
}>();

const configStore = useConfigStore();
const documentTreeStore = useDocumentTreeStore();
const lrtStore = useLRTStore();
const windowStateStore = useWindowStateStore();

const pomodoroLabel = trans("Pomodoro timer");
const updateLabel = trans("Update available");
const diagnosticsTitle = trans("Show or hide diagnostics");
const renderingModeTitle = trans("Toggle Markdown preview");

const info = computed(() => windowStateStore.activeDocumentInfo);
const activePath = computed(() => documentTreeStore.lastLeafActiveFile?.path);
const isMarkdown = computed(
  () => activePath.value !== undefined && hasMarkdownExt(activePath.value),
);

const countChars = computed(() => configStore.config.editor.countChars);
const inputMode = computed(() => configStore.config.editor.inputMode);
const magicQuotes = computed(() => configStore.config.editor.autoCorrect.magicQuotes);
const autoCorrectActive = computed(() => configStore.config.editor.autoCorrect.active);
const magicQuotesTitle = computed(() =>
  autoCorrectActive.value ? "MagicQuotes" : trans("MagicQuotes require Autocorrect, which is off"),
);
const renderingMode = computed(() => configStore.config.display.renderingMode);

const projectTitle = computed(() =>
  info.value?.project === undefined
    ? ""
    : trans('This file is part of project "%s"', info.value.project.name),
);
const projectCountLabel = computed(() => {
  const project = info.value?.project;
  if (project === undefined) {
    return "";
  }
  return countChars.value
    ? trans("%s characters", localiseNumber(project.charCount))
    : trans("%s words", localiseNumber(project.wordCount));
});
const renderingModeLabel = computed(() =>
  renderingMode.value === "preview" ? trans("Preview") : trans("Raw"),
);
const readabilityTitle = computed(() =>
  trans("Readability mode (%s)", configStore.config.editor.readabilityAlgorithm),
);
const cursorLabel = computed(() =>
  info.value === undefined ? "" : `Ln ${info.value.cursor.line}, Col ${info.value.cursor.ch}`,
);
const wordsLabel = computed(() =>
  info.value?.words === undefined ? "" : trans("%s words", localiseNumber(info.value.words)),
);
const charsLabel = computed(() =>
  info.value?.chars === undefined ? "" : trans("%s characters", localiseNumber(info.value.chars)),
);
// Shown when the file is not in UTF-8.
const encoding = computed(() => documentTreeStore.fileEncodings[activePath.value ?? ""]);
const encodingTitle = trans("The encoding of the file");
const inputModeLabel = computed(() => "Mode: " + (inputMode.value === "vim" ? "Vim" : "Emacs"));
const languageToolLanguage = computed(() => {
  const status = info.value?.languageTool;
  if (status === undefined || status.state !== "idle") {
    return "";
  }
  const flag = resolveFlag(status.language);
  return flag === status.language ? `(${status.language})` : flag;
});
const languageToolTitle = computed(() => {
  const status = info.value?.languageTool;
  return status === undefined || status.state !== "idle" ? "" : resolveName(status.language);
});

const tasks = computed(() => lrtStore.tasks);

function taskCount(status: TaskStatus): number {
  return tasks.value.filter((task) => task.status === status).length;
}

// Newest first: the task the user most likely just started.
const runningTasks = computed(() =>
  tasks.value
    .filter((task) => task.status === TaskStatus.ongoing)
    .toSorted((a, b) => b.startTime.localeCompare(a.startTime)),
);
const newestTask = computed(() => runningTasks.value[0]);

const runningLabel = computed(() => {
  const newest = newestTask.value;
  if (newest === undefined) {
    return "";
  }
  const otherCount = runningTasks.value.length - 1;
  return otherCount === 0 ? newest.title : `${newest.title} · ${trans("%s more", otherCount)}`;
});
const runningTitle = computed(() =>
  runningTasks.value
    .map((task) => (task.info === undefined ? task.title : `${task.title}: ${task.info}`))
    .join("\n"),
);

function toggleRenderingMode(): void {
  configStore.setConfigValue(
    "display.renderingMode",
    renderingMode.value === "preview" ? "raw" : "preview",
  );
}

function openProjectMenu(event: MouseEvent): void {
  const project = info.value?.project;
  if (project === undefined) {
    return;
  }
  const items: AnyMenuItem[] = [
    { id: "none", label: project.name, type: "normal", enabled: false },
    ...navigationMenuItems(project.navigation),
  ];
  showPopupMenu({ x: event.clientX, y: event.clientY }, items, (clickedId) => {
    emit("open-file", clickedId);
  });
}

function openEncodingMenu(event: MouseEvent): void {
  const filePath = activePath.value;
  if (filePath === undefined) {
    return;
  }
  event.stopPropagation();
  const { label, onAction } = saveAsUtf8Action(filePath);
  showPopupMenu(
    { x: event.clientX, y: event.clientY },
    [{ id: "utf-8", label, type: "normal", enabled: true }],
    onAction,
  );
}

function openMagicQuotesMenu(event: MouseEvent): void {
  // Stopped here so the document's context-menu handler does not close it again.
  event.stopPropagation();
  showPopupMenu(
    { x: event.clientX, y: event.clientY },
    magicQuotesMenuItems(magicQuotes.value, autoCorrectActive.value),
    (clickedId) => {
      const pair = magicQuotesPairFor(clickedId);
      configStore.setConfigValue("editor.autoCorrect.magicQuotes.primary", pair.primary);
      configStore.setConfigValue("editor.autoCorrect.magicQuotes.secondary", pair.secondary);
    },
  );
}

function openLanguageToolMenu(event: MouseEvent): void {
  const status = info.value?.languageTool;
  if (status === undefined || status.state !== "idle") {
    return;
  }
  event.stopPropagation();
  const items = languageToolMenuItems(
    status.supportedLanguages,
    status.overrideLanguage,
    configStore.config.appLang,
  );
  showPopupMenu({ x: event.clientX, y: event.clientY }, items, (clickedId) => {
    emit("set-language-tool-language", clickedId);
  });
}
</script>

<script lang="ts">
import { resolveLangCode } from '@common/util/map-lang-code'

function resolveFlag (code: string): string {
  return resolveLangCode(code, 'flag')
}

function resolveName (code: string): string {
  return resolveLangCode(code, 'name')
}
</script>

<style lang="less">
body .main-statusbar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  height: 26px;
  padding: 0 var(--chrome-inset);
  box-sizing: border-box;
  border-top: 1px solid var(--chrome-border);
  background-color: var(--chrome-surface);
  color: var(--chrome-text-muted);
  font-size: var(--chrome-section-font-size);
  user-select: none;

  .main-statusbar-group {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 100%;
    min-width: 0;
  }

  .main-statusbar-left > * + * {
    border-left: 1px solid var(--chrome-border);
    padding-left: 8px;
  }

  .main-statusbar-text {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }

  .main-statusbar-tasks {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 100%;
  }

  .main-statusbar-chip {
    border: 1px solid currentColor;
    border-radius: 4px;
    padding: 0 4px;
  }

  // A pair that typing does not use while autocorrect is off.
  [data-autocorrect="off"] .main-statusbar-chip {
    border-style: dashed;
    opacity: 0.55;
  }

  button.main-statusbar-item {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    margin: 0;
    padding: 0 4px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font: inherit;
    white-space: nowrap;
    cursor: pointer;

    &:hover {
      background-color: var(--chrome-row-hover-bg);
    }

    &[aria-pressed="true"] {
      color: var(--chrome-text);
    }

    cds-icon {
      width: 14px;
      height: 14px;
    }
  }

  .has-errors {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--chrome-danger-text);
    font-weight: 600;
  }

  .main-statusbar-left button.main-statusbar-item {
    border-radius: 0;
  }

  button.iris-indicator {
    height: 22px;
    margin: 0;
    padding: 0 4px;
    border: none;
    background: transparent;
    cursor: pointer;

    canvas {
      width: 16px;
      height: 16px;
    }
  }
}
</style>
