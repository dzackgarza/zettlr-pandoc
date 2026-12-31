<template>
  <WindowChrome
    :title="windowTitle"
    :titlebar="shouldShowTitlebar"
    :menubar="shouldShowMenubar"
    :disable-vibrancy="!hasVibrancy"
  >
    <div
      ref="mainBody"
      class="main-body"
    >
      <!-- The activity bar, then the three panes under one splitter (D8): the
         sidebar's drawer, the editor, the annotation panel. -->
      <ActivityBar
        bar-id="activity-bar"
        side="left"
        :items="SIDEBAR_VIEWS"
        :badges="sidebarActivityBadges"
        :pressed="fileManagerVisible ? configStore.config.ui.sidebarView : ''"
        :label="trans('Sidebar views')"
        @press="pressSidebarView($event)"
      />
      <SplitterGroup
        direction="horizontal"
        class="main-panes"
        :class="{ animating: panesAnimating }"
        :data-editor-anchor="editorSlide.anchor"
        :style="{
          '--annotation-panel-width': mountWidths.annotationPanel + 'px',
          '--navigation-sidebar-width': mountWidths.navigationSidebar + 'px',
          '--editor-slide-width': editorSlide.width
        }"
      >
        <SplitterPanel
          ref="navigationSidebarPanel"
          class="main-pane"
          data-pane="navigation-sidebar"
          size-unit="px"
          :order="0"
          :collapsible="true"
          :collapsed-size="0"
          :min-size="NAVIGATION_SIDEBAR_MINIMUM"
          :default-size="mountSizes.navigationSidebar"
          @resize="draggedWidths.navigationSidebar = $event"
        >
          <NavigationSidebar
            ref="navigationSidebar"
            :window-id="windowId"
            @jump-to-line="jtl($event.filePath, $event.line, false)"
            @jump-to-active-line="genericJtl($event)"
            @move-section="moveSection($event)"
            @open-range="openRange($event)"
            @problems-count="problemsCount = $event"
          />
        </SplitterPanel>
        <SplitterResizeHandle
          class="main-pane-handle"
          :class="{ collapsed: !fileManagerVisible }"
          data-pane-handle="navigation-sidebar"
          @dragging="onPaneDragging('navigationSidebar', $event)"
        />
        <SplitterPanel
          class="main-pane"
          data-pane="editor"
          :order="1"
          :min-size="EDITOR_MINIMUM_PERCENT"
          @focusin="rememberEditorDesktopFocus"
        >
          <div class="editor-frame">
            <EditorPanes
              v-if="paneConfiguration !== undefined"
              :node="paneConfiguration"
              :window-id="windowId"
              :editor-commands="editorCommands"
              @global-search="startGlobalSearch($event)"
              @reference-search="openReferenceSearch($event)"
              @create-reference-label="openCreateReferenceLabel($event)"
              @open-pandoc-quick-help="showPandocQuickHelp = true"
            />
          </div>
        </SplitterPanel>
        <SplitterResizeHandle
          class="main-pane-handle"
          :class="{ collapsed: !sidebarVisible }"
          data-pane-handle="annotation-panel"
          @dragging="onPaneDragging('annotationPanel', $event)"
        />
        <SplitterPanel
          ref="annotationPanelPanel"
          class="main-pane"
          data-pane="annotation-panel"
          size-unit="px"
          :order="2"
          :collapsible="true"
          :collapsed-size="0"
          :min-size="ANNOTATION_PANEL_MINIMUM"
          :default-size="mountSizes.annotationPanel"
          @resize="draggedWidths.annotationPanel = $event"
        >
          <AnnotationsTab
            @navigate="navigateToWorkspaceCollaboration($event)"
            @close="windowStateStore.setPaneVisible('window.sidebarVisible', false)"
          />
        </SplitterPanel>
      </SplitterGroup>
      <ActivityBar
        bar-id="panel-activity-bar"
        side="right"
        :items="PANEL_VIEWS"
        :pressed="sidebarVisible ? PANEL_VIEW_ID : ''"
        :badges="panelActivityBadges"
        :label="trans('Panel views')"
        @press="windowStateStore.setPaneVisible('window.sidebarVisible', $event === PANEL_VIEW_ID)"
      />
    </div>
    <template #statusbar>
      <MainStatusbar
        :pomodoro-ratio="pomodoro.phase.elapsed / pomodoro.durations[pomodoro.phase.type]"
        :pomodoro-colour="pomodoro.colour[pomodoro.phase.type]"
        :update-available="isUpdateAvailable"
        @pomodoro="togglePomodoroPopover()"
        @tasks="toggleTasksPopover()"
        @update="openUpdater()"
        @toggle-readability="runEditorCommand('toggleReadabilityMode')"
        @toggle-lint-panel="runEditorCommand('toggleLintPanel')"
        @set-language-tool-language="setLanguageToolLanguage($event)"
        @open-file="openWorkspaceFile($event)"
      />
    </template>
  </WindowChrome>

  <!-- Full-screen lightbox for rendered TikZ figures (issue #14) -->

  <!-- Popover area: these will be teleported to the body element anyhow -->
  <PopoverPomodoro
    v-if="showPomodoroPopover && pomodoroButton !== null"
    :target="pomodoroButton"
    :pomodoro="pomodoro"
    :sound-effects="SOUND_EFFECTS"
    @close="showPomodoroPopover = false"
    @config="setPomodoroConfig($event)"
    @start="startPomodoro()"
    @stop="stopPomodoro()"
  />
  <PopoverLRT
    v-if="showTasksPopover && tasksButton !== null"
    :target="tasksButton"
    @close="showTasksPopover = false"
  />
  <PandocQuickHelp
    v-if="showPandocQuickHelp"
    @close="showPandocQuickHelp = false"
  />
  <CommandLauncher
    ref="commandLauncher"
    @open-file="openWorkspaceFile($event)"
    @jump-to-line="genericJtl($event)"
    @jump="handleReferenceJump($event)"
    @open-help="showPandocQuickHelp = true"
    @export="runExport($event)"
    @run-command="runEditorCommand($event)"
  />
  <CreateReferenceLabelDialog
    v-if="createLabelPrompt !== undefined"
    :family="createLabelPrompt.family"
    :proposed-slug="createLabelPrompt.proposedSlug"
    :separator="createLabelSeparator"
    :existing-keys="createLabelExistingKeys"
    @close="createLabelPrompt = undefined"
    @create="handleCreateReferenceLabel($event)"
  />
  <FixAllDialog ref="fixAllDialog" />
  <DiskComparisonDialog />
  <IgnoreRulesDialog />
  <WorkspaceEditProposals />
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        App
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This is the entry component for the main window.
 *
 * END HEADER
 */

import { EditorView } from "@codemirror/view";
import type { EditorCommandId } from "@common/commands/command-registry";
import { NEW_FILE_TYPES, type NewFileShortcutName } from "@common/commands/new-file-types";
import { trans } from "@common/i18n-renderer";
import { languageClient } from "@common/modules/language-client";
import type {
  ConfirmReferenceLabelOutcome,
  CreateReferenceLabelIntent,
} from "@common/modules/markdown-editor/plugins/create-reference-label";
import type { ReferenceSearchRequest } from "@common/modules/markdown-editor/plugins/reference-search-effect";
import { windowEdits } from "@common/modules/markdown-editor/plugins/remote-doc";
import { navigatePaneHistory } from "@common/modules/markdown-editor/util/reference-navigation";
import { workspaceService } from "@common/modules/workspace-service";
import { changeDocuments } from "@common/util/change-documents";
import {
  compareWithDiskAction,
  loadFromDiskAction,
  saveAsUtf8Action,
} from "@common/util/disk-version-actions";
import { ENCODING_NAMES } from "@common/util/encoding-names";
import { reportError } from "@common/util/error-reporting";
import generateId from "@common/util/generate-id";
import localiseNumber from "@common/util/localise-number";
import { mainWindowId } from "@common/util/main-window-id";
import { recordRendererError, runRecoverably } from "@common/util/run-recoverably";
import {
  endDiskVersionMessages,
  saveCopyAction,
  showDiskVersionMessage,
  showReviewAction,
  showSaveRefusal,
} from "@common/util/save-refusal-action";
import showToast from "@common/util/show-toast";
import { holdKeys } from "@common/util/type-ahead";
import { onWindowShortcut } from "@common/util/window-shortcuts";
import WorkspaceEditProposals from "@common/vue/WorkspaceEditProposals.vue";
import WindowChrome from "@common/vue/window/WindowChrome.vue";
import {
  BACKUP_FAILED_CHANNEL,
  COLLABORATION_FILE_UNREADABLE_CHANNEL,
  COLLABORATION_FILE_UNWRITABLE_CHANNEL,
} from "@dts/common/document-collaboration";
import {
  DocumentType,
  DP_EVENTS,
  FILE_REMOVED_KEPT_CHANNEL,
  type LeafNodeJSON,
  REMOTE_CHANGE_KEPT_CHANNEL,
  SAVE_REFUSED_CHANNEL,
} from "@dts/common/documents";
import type { FileEncoding } from "@dts/common/fsal";
import {
  type EditorCommandName,
  isEditorCommandName,
  type ShortcutName,
} from "@dts/common/shortcut-names";
import { isSidebarViewId } from "@dts/common/sidebar-views";
import { referenceLabelSeparator, type SourceRange } from "@dzack/pandoc-editor/references/types";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from "reka-ui";
import {
  useConfigStore,
  useDescriptors,
  useDocumentCollaborationStore,
  useDocumentTreeStore,
  useIgnoreRulesStore,
  useWindowStateStore,
  useWorkspaceStore,
} from "source/pinia";
import type { PaneSetting } from "source/pinia/window-state-store";
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import chimeFile from "./assets/chime.mp3";
import alarmFile from "./assets/digital_alarm.mp3";
// Import the sound effects for the pomodoro timer
import glassFile from "./assets/glass.wav";
import CreateReferenceLabelDialog from "./CreateReferenceLabelDialog.vue";
import type {
  CreateReferenceLabelDialogPrompt,
  EditorCommands,
  PomodoroConfig,
  ReferenceJumpIntent,
} from "./component-contracts";
import DiskComparisonDialog from "./DiskComparisonDialog.vue";
import EditorPanes from "./EditorPanes.vue";
import FixAllDialog from "./FixAllDialog.vue";
import IgnoreRulesDialog from "./IgnoreRulesDialog.vue";
import CommandLauncher from "./launcher/CommandLauncher.vue";
import type { ExportRequest } from "./launcher/launcher-rows";
import type { LauncherView } from "./launcher/launcher-state";
import MainStatusbar from "./MainStatusbar.vue";
import PandocQuickHelp from "./PandocQuickHelp.vue";
import PopoverLRT from "./PopoverLRT.vue";
import PopoverPomodoro from "./PopoverPomodoro.vue";
import ActivityBar from "./sidebar/ActivityBar.vue";
import AnnotationsTab from "./sidebar/AnnotationsTab.vue";
import NavigationSidebar from "./sidebar/NavigationSidebar.vue";
import {
  PANEL_VIEW_ID,
  PANEL_VIEWS,
  type RevealTarget,
  SIDEBAR_VIEWS,
} from "./sidebar/sidebar-views";
import { showCitationProblems } from "./util/citation-problem-toasts";
import {
  type DesktopCommandContext,
  resolveDirectoryHere,
  resolveExternalFile,
} from "./util/desktop-command-target";
import { useDocumentTitles } from "./util/document-labels";
import { EDITOR_FILLS_ITS_PANE, type EditorSlide, paneSlide } from "./util/pane-slide";
import { showQuickTexProblem } from "./util/quicktex-problem-toast";
import { REFUSED_ACTION_TEXT } from "./util/refused-action-text";
import { surfaceDocumentLoadFailure } from "./util/surface-document-load-error";
import { listenForWindowKeys } from "./util/window-keys";

const ipcRenderer = window.ipc;

const configStore = useConfigStore();
const documentTreeStore = useDocumentTreeStore();
const collaborationStore = useDocumentCollaborationStore();
const windowStateStore = useWindowStateStore();
const workspaceStore = useWorkspaceStore();
const ignoreRulesStore = useIgnoreRulesStore();

const SOUND_EFFECTS = [
  {
    file: glassFile,
    label: "Glass",
  },
  {
    file: alarmFile,
    label: "Digital Alarm",
  },
  {
    file: chimeFile,
    label: "Chime",
  },
];

// The window number indicates which main window this one here is. This is only
// necessary for the documents and split views to show up.
const windowId = mainWindowId();

const fileManagerVisible = computed<boolean>(() => windowStateStore.navigationSidebarShown);
const isUpdateAvailable = ref(false);
const hasVibrancy = computed(
  () => configStore.config.window.vibrancy && process.platform === "darwin",
);

// The panes' widths. The sidebar and the panel are pixel panels with a
// minimum each; the editor takes the rest, down to a fifth of the window,
// below which a shrinking window squeezes the pixel panes too. A pane
// mounts at the width it was last dragged to, in this session or in the
// config, and a drag's end persists it — a window that squeezes the panes
// does not overwrite the width the user chose.
const NAVIGATION_SIDEBAR_MINIMUM = 200;
const ANNOTATION_PANEL_MINIMUM = 240;
const EDITOR_MINIMUM_PERCENT = 20;

type DraggablePane = "navigationSidebar" | "annotationPanel";
const PANE_WIDTH_KEY: Record<
  DraggablePane,
  "ui.navigationSidebarWidth" | "ui.annotationPanelWidth"
> = {
  navigationSidebar: "ui.navigationSidebarWidth",
  annotationPanel: "ui.annotationPanelWidth",
};
/** The width each pane mounts at; moves only when a drag ends. */
const mountWidths = reactive<Record<DraggablePane, number>>({
  navigationSidebar: configStore.config.ui.navigationSidebarWidth,
  annotationPanel: configStore.config.ui.annotationPanelWidth,
});
/** The width each pane has right now, as the splitter reports it. */
const draggedWidths = reactive<Record<DraggablePane, number>>({ ...mountWidths });
/** Which handles are mid-drag: only a drag that happened persists a width. */
const paneDragActive = reactive<Record<DraggablePane, boolean>>({
  navigationSidebar: false,
  annotationPanel: false,
});

function onPaneDragging(pane: DraggablePane, dragging: boolean): void {
  if (dragging) {
    paneDragActive[pane] = true;
    return;
  }
  if (!paneDragActive[pane]) {
    return;
  }
  paneDragActive[pane] = false;
  const width = Math.round(draggedWidths[pane]);
  // A handle dragged past its pane's minimum collapses the pane, which is
  // how a pane is hidden by dragging. The width it comes back at is the one
  // it had before that, so this does not persist the zero.
  if (width < PANE_MINIMUM[pane]) {
    windowStateStore.setPaneVisible(PANE_VISIBLE_KEY[pane], false);
    return;
  }
  mountWidths[pane] = width;
  configStore.setConfigValue(PANE_WIDTH_KEY[pane], width);
}

// Popover targets: the status bar items, looked up when their popover opens.
const pomodoroButton = ref<HTMLElement | null>(null);
const showPomodoroPopover = ref<boolean>(false);
const tasksButton = ref<HTMLElement | null>(null);
const showTasksPopover = ref(false);
const showPandocQuickHelp = ref<boolean>(false);

function togglePomodoroPopover(): void {
  pomodoroButton.value = document.querySelector("#statusbar-pomodoro");
  showPomodoroPopover.value = !showPomodoroPopover.value;
}

function toggleTasksPopover(): void {
  tasksButton.value = document.querySelector('#main-statusbar [data-statusbar-item="tasks"]');
  showTasksPopover.value = !showTasksPopover.value;
}

/** Runs a named editor command in the last focused pane. */
function runEditorCommand(name: EditorCommandName | EditorCommandId): void {
  editorCommands.value.data = name;
  editorCommands.value.executeCommand = !editorCommands.value.executeCommand;
}

/** Overrides the language LanguageTool checks the focused pane's document in. */
function setLanguageToolLanguage(language: string): void {
  editorCommands.value.data = language;
  editorCommands.value.setLanguageToolLanguage = !editorCommands.value.setLanguageToolLanguage;
}

async function openUpdater(): Promise<void> {
  await changeDocuments(() => ipcRenderer.invoke("application", { command: "open-update-window" }));
}

/** The surface CommandLauncher.vue exposes to its template ref. */
interface CommandLauncherHandle {
  open: (view: LauncherView) => Promise<void>;
  close: () => void;
}

const commandLauncher = ref<CommandLauncherHandle | null>(null);
const fixAllDialog = ref<InstanceType<typeof FixAllDialog> | null>(null);

/** Opens Fix All on the focused document; with no document open there is nothing to fix. */
function fixAllInDocument(): void {
  if (activeFile.value === undefined) {
    showToast(trans("No document is open."), "error");
    return;
  }
  fixAllDialog.value?.start({ scope: "document", documentPath: activeFile.value.path });
}

/**
 * Opens the command launcher for a reference search request: the plain
 * Mod-P request (null) opens the launcher root, where the workspace
 * reference search is one command; the badge-keyed reverse lookup
 * ({ key }, issue #1 Phase 8) opens the references view on that key.
 *
 * @param   {ReferenceSearchRequest}  request  The relayed request payload
 */
async function openReferenceSearch(request: ReferenceSearchRequest = null): Promise<void> {
  const view: LauncherView = request === null ? { kind: "root" } : { kind: "references", request };
  await commandLauncher.value?.open(view);
}

/** Opens the command launcher directly on its workspace-file navigator. */
async function openFileLauncher(): Promise<void> {
  await commandLauncher.value?.open({ kind: "dynamic-group", id: "go-to-file" });
}

/** Opens the launcher on the export profiles: the Export… menu item's path. */
async function openExport(): Promise<void> {
  await commandLauncher.value?.open({ kind: "dynamic-group", id: "export" });
}

/** Exports the active document with the export item chosen in the launcher. */
async function runExport(request: ExportRequest): Promise<void> {
  const file = activeFile.value;
  if (file === undefined) {
    return;
  }
  await ipcRenderer.invoke("application", {
    command: "export",
    payload: {
      item: request.item,
      exportTo: configStore.config.export.dir,
      file: file.path,
      edits: windowEdits(file.path),
    },
  });
}

/**
 * Opens a workspace document chosen in the launcher's Go to file group in
 * the last focused pane.
 *
 * @param   {string}  path  The document's path
 */
async function openWorkspaceFile(path: string): Promise<void> {
  await openDocument(path, false);
}

// Create-reference-label dialog (issue #1 Phase 6): the relayed request
// carries the fixed family, the slug proposal, and the editor-owned
// insertion closure; the workspace key set feeds the live uniqueness verdict.
const createLabelPrompt = ref<CreateReferenceLabelDialogPrompt | undefined>(undefined);
const createLabelExistingKeys = ref<string[]>([]);
// The separator of the new key, from the cross-reference system that
// renders the document of the request.
const createLabelSeparator = ref<":" | "-">(":");

/**
 * Fetches the present definition keys of the workspaces
 * (the live uniqueness verdict's data) and mounts the create-label dialog
 * over the relayed request.
 *
 * @param   {CreateReferenceLabelDialogPrompt}  prompt  The relayed request
 */
function openCreateReferenceLabel(prompt: CreateReferenceLabelDialogPrompt): void {
  // The dialog takes the keyboard when it is there.
  holdKeys(async () => {
    const [outcome, system] = await Promise.all([
      runRecoverably(
        async () => await languageClient.referenceDefinitions(),
        trans("Loading workspace references"),
      ),
      ipcRenderer.invoke("application", {
        command: "get-cross-reference-system",
        payload: prompt.documentPath,
      }),
    ]);
    if (outcome.status === "failed") {
      return; // The boundary surfaced the closable toast; nothing to open.
    }
    createLabelExistingKeys.value = outcome.value.map(({ definition }) => definition.key);
    createLabelSeparator.value = referenceLabelSeparator(prompt.family, system);
    createLabelPrompt.value = prompt;
  }).catch((err) => reportError("Could not open the create-reference-label dialog", err));
}

/**
 * Describes a stale confirm-time outcome as closable-toast material
 * (issue #1 Phase 8): the document shifted while the dialog was open and
 * the insertion did NOT happen.
 *
 * @param   {ConfirmReferenceLabelOutcome}  outcome  The stale outcome
 *
 * @return  {string}                                 The user-facing message
 */
function describeStaleCreateOutcome(
  outcome: ConfirmReferenceLabelOutcome & { status: "stale" },
): string {
  switch (outcome.reason) {
    case "already-labeled":
      return trans("No label created: the target gained a label while the dialog was open.");
    case "target-vanished":
      return trans("No label created: the target no longer exists in the document.");
  }
}

/**
 * Acts on the dialog's single create intent: the editor re-resolves the
 * target in the CURRENT document and inserts the explicit label token
 * (issue #1 Phase 8), the @-reference lands on the clipboard, and a
 * closable toast confirms both. A stale outcome inserted nothing and
 * surfaces as a closable error toast instead.
 *
 * @param   {CreateReferenceLabelIntent}  intent  The confirmed intent
 */
async function handleCreateReferenceLabel(intent: CreateReferenceLabelIntent): Promise<void> {
  const prompt = createLabelPrompt.value;
  createLabelPrompt.value = undefined;
  if (prompt === undefined) {
    return;
  }

  const creation = await runRecoverably(
    async () => await prompt.applyCreate(intent),
    trans("Create reference label"),
  );
  if (creation.status === "failed") {
    return;
  }
  const outcome = creation.value;
  if (outcome.status === "stale") {
    showToast(describeStaleCreateOutcome(outcome), "error");
    return;
  }

  navigator.clipboard
    .writeText(intent.clipboardText)
    .then(() => {
      showToast(
        trans("Created %s — %s copied to the clipboard.", intent.key, intent.clipboardText),
      );
    })
    .catch((err) => {
      reportError("Could not copy the reference to the clipboard", err);
      showToast(trans("Created %s. The clipboard copy failed.", intent.key), "error");
    });
}

/**
 * Acts on a jump intent chosen in the reference search overlay: closes the
 * overlay and opens the target document, landing on the intent's exact
 * range through the Phase 5 targetRange navigation — the definition's id
 * token for the Mod-P search, the occurrence's own range for the keyed
 * citing-locations reverse lookup.
 *
 * @param   {ReferenceJumpIntent}  intent  The chosen jump intent
 */
function handleReferenceJump(intent: ReferenceJumpIntent): void {
  changeDocuments(() =>
    ipcRenderer.invoke("documents-provider", {
      command: "open-file",
      payload: {
        path: intent.documentPath,
        windowId,
        leafId: lastLeafId.value,
        newTab: false,
        targetRange: intent.range,
      },
    }),
  ).catch((err) => reportError(err));
}

/**
 * Opens a document and selects a range of it, for a problem and for a match of
 * the workspace search. A pane that has the document open shows it.
 */
function openRange(target: { path: string; from: number; to: number }): void {
  const holding = documentTreeStore.paneData.filter((pane) =>
    pane.openFiles.some((file) => file.path === target.path),
  );
  const pane =
    holding.find(({ id }) => id === lastLeafId.value) ??
    holding.find(({ activeFile }) => activeFile?.path === target.path) ??
    holding.at(0);
  const leafId = pane?.id ?? lastLeafId.value;
  if (leafId !== undefined) {
    documentTreeStore.pendingRangeNavigation = {
      leafId,
      filePath: target.path,
      range: { from: target.from, to: target.to },
    };
  }
  changeDocuments(() =>
    ipcRenderer.invoke("documents-provider", {
      command: "open-file",
      payload: {
        path: target.path,
        windowId,
        leafId,
        newTab: false,
        targetRange: { from: target.from, to: target.to },
      },
    }),
  ).catch((err) => {
    if (documentTreeStore.pendingRangeNavigation?.filePath === target.path) {
      documentTreeStore.pendingRangeNavigation = undefined;
    }
    reportError(err);
  });
}

const pomodoro = ref<PomodoroConfig>({
  currentEffectFile: glassFile,
  soundEffect: new Audio(glassFile),
  intervalHandle: undefined,
  durations: { task: 1500, short: 300, long: 1200 },
  phase: { type: "task", elapsed: 0 },
  counter: { task: 0, short: 0, long: 0 },
  colour: { task: "#ff3366", short: "#ddff00", long: "#33ffcc" },
});

// Editor commands state (the prop-as-event bus; see component-contracts.ts)
const editorCommands = ref<EditorCommands>({
  jumpToLine: false,
  moveSection: false,
  addKeywords: false,
  replaceSelection: false,
  insertPandoc: false,
  insertTable: false,
  executeCommand: false,
  setLanguageToolLanguage: false,
  data: undefined,
});

const sidebarVisible = computed<boolean>(() => windowStateStore.annotationPanelShown);

// Showing and hiding a pane. The panes stay mounted and collapse to nothing
// through the splitter's own collapse, so the width slides instead of
// jumping and a pane comes back holding what it held. The slide runs only
// around a toggle: a window resize relays the panes too, and a pane that
// eased after the window edge would lag behind the pointer.
const PANE_VISIBLE_KEY: Record<DraggablePane, PaneSetting> = {
  navigationSidebar: "window.fileManagerVisible",
  annotationPanel: "window.sidebarVisible",
};
const PANE_MINIMUM: Record<DraggablePane, number> = {
  navigationSidebar: NAVIGATION_SIDEBAR_MINIMUM,
  annotationPanel: ANNOTATION_PANEL_MINIMUM,
};
const navigationSidebarPanel = ref<InstanceType<typeof SplitterPanel> | null>(null);
const annotationPanelPanel = ref<InstanceType<typeof SplitterPanel> | null>(null);
const mainBody = ref<HTMLDivElement | null>(null);
const panesAnimating = ref(false);
const editorSlide = ref<EditorSlide>(EDITOR_FILLS_ITS_PANE);
const slidePanes = paneSlide({ animating: panesAnimating, editorSlide });
let paneResizeFrame: number | undefined;

/**
 * The width each pane mounts at, zero for a pane the window opens with
 * hidden: a pane that starts collapsed is laid out collapsed, rather than
 * collapsed by hand once the group exists. Read once, so the splitter's
 * constraints never change under it.
 */
const mountSizes: Record<DraggablePane, number> = {
  navigationSidebar: fileManagerVisible.value ? mountWidths.navigationSidebar : 0,
  annotationPanel: sidebarVisible.value ? mountWidths.annotationPanel : 0,
};

function panelFor(pane: DraggablePane): InstanceType<typeof SplitterPanel> | null {
  return pane === "navigationSidebar" ? navigationSidebarPanel.value : annotationPanelPanel.value;
}

/**
 * Opens or shuts a pane in the splitter. A pane comes back at the width it
 * was left at, which is named here rather than left to the splitter: a pane
 * the window opened with hidden was never collapsed, so the splitter
 * remembers no width for it and would hand it its bare minimum.
 */
function applyPaneVisibility(pane: DraggablePane, visible: boolean): void {
  const panel = panelFor(pane);
  if (panel === null) {
    return;
  }
  if (visible) {
    panel.expand();
    panel.resize(mountWidths[pane]);
  } else {
    panel.collapse();
  }
}

// A message about the file of a document ends when both agree again.
watch(
  () => documentTreeStore.diskStates,
  (states, previous) => {
    for (const filePath of Object.keys(previous)) {
      if (states[filePath] === undefined) {
        endDiskVersionMessages(filePath);
      }
    }
  },
);

// The author learns that a file is not in UTF-8 before a letter is typed into
// it, as Vim names the encoding when it opens the file. The status bar has it
// from then on.
const announcedEncodings = new Map<string, FileEncoding>();
watch(
  () => {
    const filePath = documentTreeStore.lastLeafActiveFile?.path;
    return { filePath, encoding: documentTreeStore.fileEncodings[filePath ?? ""] };
  },
  ({ filePath, encoding }) => {
    if (filePath === undefined || announcedEncodings.get(filePath) === encoding) {
      return;
    }
    announcedEncodings.set(filePath, encoding);
    if (encoding !== "utf-8") {
      showToast(
        trans(
          "%s is encoded in %s. Each save keeps this encoding.",
          pathBasename(filePath),
          ENCODING_NAMES[encoding],
        ),
        "info",
        12000,
        saveAsUtf8Action(filePath),
      );
    }
  },
  { immediate: true },
);

watch([fileManagerVisible, sidebarVisible], ([sidebar, panel], [wasSidebar, wasPanel]) => {
  const toggled = new Map<DraggablePane, boolean>();
  if (sidebar !== wasSidebar) {
    toggled.set("navigationSidebar", sidebar);
  }
  if (panel !== wasPanel) {
    toggled.set("annotationPanel", panel);
  }
  // A pane that goes away with the keyboard in it gives it to the document, as
  // the side bar of VS Code does (`setSideBarHidden` of its layout).
  const keyboardIn = document.activeElement?.closest<HTMLElement>("[data-pane]")?.dataset.pane;
  const hidesKeyboard =
    (toggled.get("navigationSidebar") === false && keyboardIn === "navigation-sidebar") ||
    (toggled.get("annotationPanel") === false && keyboardIn === "annotation-panel");
  if (hidesKeyboard && lastLeafId.value !== undefined) {
    documentTreeStore.focusPane(lastLeafId.value);
  }
  const group = mainBody.value?.querySelector<HTMLElement>(".main-panes");
  if (group === null || group === undefined) {
    return;
  }
  // The edge of the editor that does not move: the one away from the pane.
  slidePanes(group, toggled.has("annotationPanel") ? "left" : "right", () => {
    for (const [pane, visible] of toggled) {
      applyPaneVisibility(pane, visible);
    }
  }).catch(reportError);
});

/**
 * Reka preserves the pixel size a panel had immediately before the group
 * resized. If the window first mounts too narrow, that may be only a temporary
 * squeeze of the user's stored width. Reassert the stored widths after the
 * host window has finished resizing; Reka still clamps them when the current
 * window genuinely cannot fit them, and no temporary clamp is persisted.
 */
function restorePaneWidthsAfterWindowResize(): void {
  if (paneResizeFrame !== undefined) {
    cancelAnimationFrame(paneResizeFrame);
  }
  paneResizeFrame = requestAnimationFrame(() => {
    paneResizeFrame = requestAnimationFrame(() => {
      paneResizeFrame = undefined;
      if (fileManagerVisible.value) {
        navigationSidebarPanel.value?.resize(mountWidths.navigationSidebar);
      }
      if (sidebarVisible.value) {
        annotationPanelPanel.value?.resize(mountWidths.annotationPanel);
      }
    });
  });
}

onMounted(() => {
  window.addEventListener("resize", restorePaneWidthsAfterWindowResize);
});

onUnmounted(() => {
  window.removeEventListener("resize", restorePaneWidthsAfterWindowResize);
  if (paneResizeFrame !== undefined) {
    cancelAnimationFrame(paneResizeFrame);
  }
});

const activeFile = computed(() => documentTreeStore.lastLeafActiveFile);

// The paths that the desktop actions can mean.
const desktopTargets = useDescriptors(() =>
  [windowStateStore.desktopFocusPath, activeFile.value?.path].filter((path) => path !== undefined),
);

/** The right-edge collaboration badge is workspace-wide, like the panel. */
const panelActivityBadges = computed<Record<string, number>>(() => ({
  [PANEL_VIEW_ID]: collaborationStore.workspaceUnresolvedCount,
}));
const problemsCount = ref(0);
const sidebarActivityBadges = computed<Record<string, number>>(() => ({
  problems: problemsCount.value,
}));

/** The editor pane became the user's filesystem context. */
function rememberEditorDesktopFocus(): void {
  if (activeFile.value !== undefined) {
    windowStateStore.desktopFocusPath = activeFile.value.path;
  }
}

/** Snapshot of the current filesystem context for the three desktop actions. */
function desktopCommandContext(): DesktopCommandContext {
  return {
    focusPath: windowStateStore.desktopFocusPath,
    activeFilePath: activeFile.value?.path,
    selectedDirectory: configStore.config.openDirectory,
    descriptors: desktopTargets.value,
    roots: workspaceStore.rootDescriptors,
  };
}

/** Open one path through the desktop's configured MIME association. */
function openDesktopPath(target: string | undefined, missingMessage: string): void {
  if (target === undefined) {
    showToast(missingMessage, "error");
    return;
  }
  // The dispatcher shows a refusal (`command-failed`).
  ipcRenderer
    .invoke("application", { command: "open-desktop-path", payload: target })
    .catch((err) => reportError(`Could not open ${target}`, err));
}

/** Open the focused file using its desktop MIME association. */
function openFileExternally(): void {
  openDesktopPath(resolveExternalFile(desktopCommandContext()), trans("No file is focused."));
}

/**
 * Opens a configured authoring source in the explicit terminal editor. Unlike
 * the generic desktop opener this operation is awaited, so a failed kitty
 * launch has both a durable log entry and a closable in-window surface.
 */
function editConfiguredTextFile(target: string, operationLabel: string): void {
  if (target.trim() === "") {
    const error = new Error(trans("No file is configured."));
    recordRendererError(`${operationLabel} failed`, error);
    showToast(trans("%s failed: %s", operationLabel, error.message), "error");
    return;
  }

  ipcRenderer
    .invoke("application", { command: "edit-text-file", payload: target })
    .then((error) => {
      if (error === "") {
        return;
      }
      const failure = new Error(error);
      recordRendererError(`${operationLabel} failed`, failure);
      showToast(trans("%s failed: %s", operationLabel, error), "error");
    })
    .catch((err) => recordRendererError(`${operationLabel} failed`, err));
}

function editSnippets(): void {
  editConfiguredTextFile(configStore.config.editor.snippetsFile, trans("Opening snippets"));
}

function editQuickTexDefinitions(): void {
  editConfiguredTextFile(
    configStore.config.editor.quickTexFile,
    trans("Opening QuickTeX definitions"),
  );
}

/** Open the directory meant by "here" using its desktop MIME association. */
function openFileBrowserHere(): void {
  openDesktopPath(
    resolveDirectoryHere(desktopCommandContext()),
    trans("No workspace or file is focused."),
  );
}

/** Launch kitty with the focused file/workspace directory as its working directory. */
function openTerminalHere(): void {
  const target = resolveDirectoryHere(desktopCommandContext());
  if (target === undefined) {
    showToast(trans("No workspace or file is focused."), "error");
    return;
  }
  ipcRenderer
    .invoke("application", { command: "open-terminal-here", payload: target })
    .then((error) => {
      if (error !== "") {
        showToast(trans("Could not open a terminal in %s: %s", target, error), "error");
      }
    })
    .catch((err) => reportError(`Could not open a terminal in ${target}`, err));
}

const { label: documentLabelOf } = useDocumentTitles(() =>
  activeFile.value === undefined ? [] : [activeFile.value.path],
);
const windowTitle = computed<string>(() => {
  if (activeFile.value === undefined) {
    return "Zettlr";
  }

  return `Zettlr - ${documentLabelOf(activeFile.value.path).name}`;
});

// Simple state machine to trigger which of the three shows up when. Below's the
// corresponding truth table, which is relatively large, but by spotting some
// patterns, we can see when which of the three Window Chrome elements shall be
// shown.
/*

| Platform | Hide Toolbar in DF? | Is DF? | Is FS? | Titlebar | Menubar | Toolbar |
|----------|---------------------|--------|--------|----------|---------|---------|
| Linux    | False               | False  | False  | False    | !native | True    |
| Linux    | False               | False  | True   | False    | !native | True    |
| Linux    | False               | True   | False  | False    | !native | True    |
| Linux    | False               | True   | True   | False    | !native | True    |
| Linux    | True                | False  | False  | False    | !native | True    |
| Linux    | True                | False  | True   | False    | !native | True    |
| Linux    | True                | True   | False  | False    | !native | False   |
| Linux    | True                | True   | True   | False    | !native | False   |
| macOS    | False               | False  | False  | False    | False   | True    |
| macOS    | False               | False  | True   | False    | False   | True    |
| macOS    | False               | True   | False  | False    | False   | True    |
| macOS    | False               | True   | True   | False    | False   | True    |
| macOS    | True                | False  | False  | False    | False   | True    |
| macOS    | True                | False  | True   | False    | False   | True    |
| macOS    | True                | True   | False  | True     | False   | False   |
| macOS    | True                | True   | True   | False    | False   | False   |
| Windows  | False               | False  | False  | False    | True    | True    |
| Windows  | False               | False  | True   | False    | True    | True    |
| Windows  | False               | True   | False  | False    | True    | True    |
| Windows  | False               | True   | True   | False    | True    | True    |
| Windows  | True                | False  | False  | False    | True    | True    |
| Windows  | True                | False  | True   | False    | True    | True    |
| Windows  | True                | True   | False  | False    | True    | False   |
| Windows  | True                | True   | True   | False    | True    | False   |

*/

// With no toolbar row to drag the window by, macOS keeps its titlebar.
const shouldShowTitlebar = computed<boolean>(() => process.platform === "darwin");

// The menubar is independent of other values; always shown on Windows, and on Linux only if native Appearance is off.
const shouldShowMenubar = computed<boolean>(
  () =>
    process.platform === "win32" ||
    (process.platform !== "darwin" && !configStore.config.window.nativeAppearance),
);

/** The surface NavigationSidebar.vue exposes to its template ref. */
interface NavigationSidebarHandle {
  reveal: (target: RevealTarget) => Promise<void>;
  startSearch: (terms: string) => Promise<void>;
}

const navigationSidebar = ref<NavigationSidebarHandle | null>(null);
const paneConfiguration = computed(() => documentTreeStore.paneStructure);
const lastLeafId = computed(() => documentTreeStore.lastLeafId);

/**
 * Escape in a side bar gives the keyboard to the document, as Escape in a tool
 * window of the IDEs of JetBrains does. A field or a menu that has its own use
 * for the key, such as a name field, takes it first (`preventDefault`).
 */
function leaveSideBar(event: KeyboardEvent): void {
  const pane = document.activeElement?.closest<HTMLElement>("[data-pane]")?.dataset.pane;
  if (
    event.key === "Escape" &&
    !event.defaultPrevented &&
    !event.isComposing &&
    (pane === "navigation-sidebar" || pane === "annotation-panel") &&
    lastLeafId.value !== undefined
  ) {
    event.preventDefault();
    documentTreeStore.focusPane(lastLeafId.value);
  }
}

/**
 * Moves the pane that the author used last one step through its session
 * history, with the place of the caret in the editor of the pane, if
 * the active tab has text. Without such a pane there is no history to move in.
 *
 * @param   {'navigate-back'|'navigate-forward'}  command  The direction
 */
function navigateHistory(command: "navigate-back" | "navigate-forward"): void {
  const leafId = lastLeafId.value;
  if (leafId === undefined) {
    return;
  }

  const editor = document.querySelector<HTMLElement>(
    `.main-editor-wrapper[data-leaf-id="${CSS.escape(leafId)}"] .cm-editor`,
  );
  const view =
    editor === null || editor.offsetParent === null ? null : EditorView.findFromDOM(editor);
  navigatePaneHistory(windowId, leafId, command, view);
}
// A wikilink to `[[file#heading]]` opens the file at that heading.
ipcRenderer.on("jump-to-line", (event, target) => {
  jtl(target.filePath, target.line, false);
});

onMounted(() => {
  showCitationProblems();
  showQuickTexProblem();

  // Saves that main initiated — the close-and-save prompts — have no renderer
  // promise to carry their result, so the provider broadcasts refusals here.
  // Without this the prompt closes and the window stays open with no reason
  // given anywhere the user can see.
  ipcRenderer.on(SAVE_REFUSED_CHANNEL, (event, payload) => {
    const name = pathBasename(payload.filePath);
    const message = `${name}: ${payload.refusal.message}`;
    const refused = payload.refused;
    if (refused === undefined) {
      showSaveRefusal(payload.filePath, message, payload.refusal);
      return;
    }
    // The refusal stopped a close, a reload or a quit. The author can
    // repeat that action without the state that stopped it; no action is
    // refused without that.
    const text = REFUSED_ACTION_TEXT[refused.action];
    showToast(message, "error", 12000, {
      label: text.label(),
      onAction: () => {
        changeDocuments(() =>
          ipcRenderer.invoke("documents-provider", {
            command: "close-without-review",
            payload: { documentId: refused.documentId },
          }),
        )
          .then((repeated: boolean) => {
            if (!repeated) {
              showToast(text.notWaiting(name), "info", 12000);
            }
          })
          .catch((err: unknown) => {
            showToast(
              text.failed(name, err instanceof Error ? err.message : String(err)),
              "error",
              12000,
            );
          });
      },
    });
  });

  // A document opened without its annotations and its review: their file
  // could not be read. The author can move the file aside, so that the
  // document takes new annotations; the file is kept.
  ipcRenderer.on(COLLABORATION_FILE_UNREADABLE_CHANNEL, (event, payload) => {
    const name = pathBasename(payload.filePath);
    showToast(
      trans(
        "%s opened without its annotations and its review. Their file cannot be read: %s",
        name,
        payload.cause,
      ),
      "error",
      12000,
      {
        label: trans("Move the file aside"),
        onAction: () => {
          collaborationStore.setAsideCollaborationFile(payload.file).then(
            (aside) => showToast(trans("The file is kept as %s.", aside), "info", 12000),
            (err: Error) =>
              showToast(trans("Could not move the file aside: %s", err.message), "error", 12000),
          );
        },
      },
    );
  });

  // A document opened without its annotations and its review: their file
  // was read, and the attach to the text of the file could not write it.
  // The next load of the document attaches the file again.
  ipcRenderer.on(COLLABORATION_FILE_UNWRITABLE_CHANNEL, (event, payload) => {
    showToast(
      trans(
        "%s opened without its annotations and its review. Their file cannot be written: %s",
        pathBasename(payload.filePath),
        payload.cause,
      ),
      "error",
      12000,
    );
  });

  // The unsaved text of a document is only in memory until a backup or a save
  // of it succeeds.
  ipcRenderer.on(BACKUP_FAILED_CHANNEL, (event, payload) => {
    showToast(
      trans(
        "The unsaved text of %s could not be backed up. Save it to keep it if the application stops: %s",
        pathBasename(payload.filePath),
        payload.cause,
      ),
      "error",
      12000,
    );
  });

  /** Whether a pane shows the document, with the bar about its file over it (DiskStateBar). */
  const paneShows = (filePath: string): boolean =>
    documentTreeStore.paneData.some((pane) => pane.activeFile?.path === filePath);

  // A loaded file changed on disk and the editor kept its contents. The user
  // decides, when they choose, whether the disk version replaces them. The
  // message is for a document behind another tab.
  ipcRenderer.on(REMOTE_CHANGE_KEPT_CHANNEL, (event, payload) => {
    if (paneShows(payload.filePath)) {
      return;
    }
    const name = pathBasename(payload.filePath);
    if (payload.frozenReview) {
      // The review of the document refuses a save over the new file, so the
      // text of the editor reaches a file only through a copy or a decision
      // on the review.
      showDiskVersionMessage(
        payload.filePath,
        trans(
          "%s changed on disk. The editor keeps your unsaved changes, and the review of the document is frozen: a save is refused until you reapply or discard the review.",
          name,
        ),
        "info",
        loadFromDiskAction(payload.filePath),
        showReviewAction(),
        saveCopyAction(payload.filePath),
      );
      return;
    }
    const message = payload.unsavedChanges
      ? trans("%s changed on disk. The editor keeps your unsaved changes.", name)
      : trans("%s changed on disk. The editor keeps its contents.", name);
    showDiskVersionMessage(
      payload.filePath,
      message,
      "info",
      compareWithDiskAction(payload.filePath),
      loadFromDiskAction(payload.filePath),
    );
  });

  // Another program removed or renamed the file of a document, which stays
  // open. The save of a document with a review needs the file, so that
  // document offers a copy of its text.
  ipcRenderer.on(FILE_REMOVED_KEPT_CHANNEL, (event, payload) => {
    if (paneShows(payload.filePath)) {
      return;
    }
    const name = pathBasename(payload.filePath);
    if (payload.saveWritesFile) {
      showDiskVersionMessage(
        payload.filePath,
        trans(
          "%s was removed from disk or renamed. The editor keeps its text; a save writes the file again.",
          name,
        ),
        "info",
      );
      return;
    }
    showDiskVersionMessage(
      payload.filePath,
      trans(
        "%s was removed from disk or renamed. The editor keeps its text. A save compares the file with the review of the document, so it is refused while the file is not there.",
        name,
      ),
      "info",
      saveCopyAction(payload.filePath),
    );
  });

  // A loaded file changed on disk and could not be read. The window shows the
  // cause one time: a pane has an editor for each of its tabs, and two panes
  // can hold the file. Only a file in a tab is watched, so a window with the
  // file in a tab is there for each failure.
  ipcRenderer.on("documents-update", (event, payload) => {
    if (payload.event !== DP_EVENTS.FILE_REMOTE_CHANGE_ERROR) {
      return;
    }
    const { filePath, documentLoadError } = payload.context;
    if (filePath === undefined || documentLoadError === undefined) {
      throw new Error(`Received ${DP_EVENTS.FILE_REMOTE_CHANGE_ERROR} without a file and a cause`);
    }
    const holdsFile = documentTreeStore.paneData.some((pane) =>
      pane.openFiles.some((file) => file.path === filePath),
    );
    if (holdsFile) {
      surfaceDocumentLoadFailure(filePath, documentLoadError);
    }
  });

  // The window-level shortcuts this component owns, by their typed name. The
  // main process sends the same names from the application menu; names other
  // components own (save-file, search, …) have no entry here.
  const shortcutHandlers: Partial<Record<ShortcutName, () => void>> = {
    "new-file": () => newFile("new-file"),
    "new-tex-file": () => newFile("new-tex-file"),
    "new-yaml-file": () => newFile("new-yaml-file"),
    "new-json-file": () => newFile("new-json-file"),
    "open-file": () => {
      changeDocuments(() =>
        ipcRenderer.invoke("application", { command: "root-open-files" }),
      ).catch((err) => reportError(err));
    },
    "open-workspace": () => {
      changeDocuments(() =>
        ipcRenderer.invoke("application", { command: "root-open-workspaces" }),
      ).catch((err) => reportError(err));
    },
    "reopen-closed-tab": () => {
      changeDocuments(() =>
        ipcRenderer.invoke("documents-provider", {
          command: "reopen-closed-tab",
          payload: { windowId },
        }),
      ).catch((error) => reportError(error));
    },
    "toggle-annotation-panel": () => {
      windowStateStore.setPaneVisible("window.sidebarVisible", !sidebarVisible.value);
    },
    "insert-id": () => {
      editorCommands.value.data = generateId(configStore.config.zkn.idGen);
      editorCommands.value.replaceSelection = !editorCommands.value.replaceSelection;
    },
    "copy-current-id": () => {
      if (documentTreeStore.lastLeafActiveFile === undefined) {
        return;
      }
      workspaceService
        .invoke("workspace-index", {
          command: "get-descriptor",
          payload: documentTreeStore.lastLeafActiveFile.path,
        })
        .then((descriptor) => {
          if (descriptor.type === "file" && descriptor.id !== "") {
            navigator.clipboard.writeText(descriptor.id).catch((err) => reportError(err));
          }
        })
        .catch((err) => reportError(err));
    },
    "global-search": () =>
      navigationSidebar.value?.reveal({ view: "search", focus: "search-query" }),
    "problems-reveal": () => {
      void navigationSidebar.value
        ?.reveal({ view: "problems", section: "problems", focus: "none" })
        .catch((err) => reportError(err));
    },
    "toggle-navigation-sidebar": () => {
      windowStateStore.setPaneVisible("window.fileManagerVisible", !fileManagerVisible.value);
    },
    // The file manager focuses its own filter on the next tick; the drawer
    // and the Files section only have to be visible by then.
    "filter-files": () =>
      navigationSidebar.value?.reveal({ view: "explorer", section: "files", focus: "none" }),
    "edit-ignore-rules": () => {
      ignoreRulesStore.editing = true;
    },
    export: () => openExport(),
    "fix-all-document": fixAllInDocument,
    "fix-all-open": () => fixAllDialog.value?.start({ scope: "open" }),
    "fix-all-workspace": () => fixAllDialog.value?.start({ scope: "workspace" }),
    "pandoc-quick-help": () => {
      showPandocQuickHelp.value = true;
    },
    print: () => {
      if (activeFile.value !== undefined) {
        const { path } = activeFile.value;
        changeDocuments(() =>
          ipcRenderer.invoke("application", {
            command: "print",
            payload: { filePath: path, edits: windowEdits(path) },
          }),
        ).catch((err) => reportError(err));
      }
    },
    "navigate-back": () => {
      navigateHistory("navigate-back");
    },
    "navigate-forward": () => {
      navigateHistory("navigate-forward");
    },
    "insert-pandoc-div": () => {
      insertPandoc({ type: "div", attributes: "" });
    },
    "insert-pandoc-span": () => {
      insertPandoc({ type: "span", attributes: "" });
    },
    "open-command-launcher": () => openReferenceSearch(null),
    "open-file-launcher": () => openFileLauncher(),
    "edit-snippets": editSnippets,
    "edit-quicktex": editQuickTexDefinitions,
    "open-file-browser-here": openFileBrowserHere,
    "open-file-externally": openFileExternally,
    "open-terminal-here": openTerminalHere,
  };

  listenForWindowKeys(() => configStore.config.shortcuts);
  window.addEventListener("keydown", leaveSideBar);

  onWindowShortcut((shortcut) => {
    if (isEditorCommandName(shortcut)) {
      runEditorCommand(shortcut);
      return;
    }
    shortcutHandlers[shortcut]?.();
  });

  ipcRenderer.on("open-recent-file", (event, path) => {
    openDocument(path, true).catch((err) => reportError(err));
  });

  ipcRenderer.on("insert-table", (event, size) => {
    insertTable(size);
  });

  // Check if there is an update available.
  ipcRenderer
    .invoke("update-provider", { command: "update-status" })
    .then((state) => {
      isUpdateAvailable.value = state.updateAvailable;
    })
    .catch((err) => reportError(err));

  // Also, listen for any changes in the update available state
  ipcRenderer.on("update-provider", (event, command, updateState) => {
    isUpdateAvailable.value = updateState.updateAvailable;
  });
});

function insertTable(spec: { rows: number; cols: number }): void {
  editorCommands.value.data = spec;
  editorCommands.value.insertTable = !editorCommands.value.insertTable;
}

function insertPandoc(spec: { type: string; attributes: string }): void {
  editorCommands.value.data = spec;
  editorCommands.value.insertPandoc = !editorCommands.value.insertPandoc;
}

/**
 * A panel row was clicked: open its document at the target range. An
 * annotation row also opens that annotation's thread in the editor.
 */
function navigateToWorkspaceCollaboration(target: {
  documentPath: string;
  range?: SourceRange;
  annotationId?: string;
}): void {
  if (target.annotationId !== undefined) {
    collaborationStore.selectAnnotation(target.annotationId);
  }
  changeDocuments(() =>
    ipcRenderer.invoke("documents-provider", {
      command: "open-file",
      payload: {
        path: target.documentPath,
        windowId,
        leafId: lastLeafId.value,
        newTab: false,
        targetRange: target.range,
      },
    }),
  ).catch((err) => reportError("[Annotations] Could not navigate to collaboration target", err));
}

function genericJtl(lineNumber: number): void {
  // This function is called from the sidebar where we already know the file
  // is open (because its editor component has provided the table of
  // contents in the first place).
  const doc = documentTreeStore.lastLeafActiveFile;
  if (doc !== undefined) {
    editorCommands.value.data = { filePath: doc.path, lineNumber };
    editorCommands.value.jumpToLine = !editorCommands.value.jumpToLine;
  }
}

function jtl(filePath: string, lineNumber: number, newTab: boolean): void {
  // We need to make sure the given file is (a) open somewhere and (b) the
  // active file.

  // Simplest case: The file is already active somewhere
  const activeFileLeaf = documentTreeStore.paneData.find(
    (pane: LeafNodeJSON) => pane.activeFile?.path === filePath,
  );
  if (activeFileLeaf !== undefined) {
    // There is at least one leaf with the given file being active, so we
    // can simply emit the event
    editorCommands.value.data = { filePath, lineNumber };
    editorCommands.value.jumpToLine = !editorCommands.value.jumpToLine;
    return;
  }

  // The file opens in the pane that has it, or in the pane that the author used
  // last. Its editor keeps the line until it has its text.
  const containingLeaf = documentTreeStore.paneData.find((pane: LeafNodeJSON) =>
    pane.openFiles.some((doc) => doc.path === filePath),
  );
  holdKeys(async () => {
    await openDocument(filePath, containingLeaf === undefined && newTab, containingLeaf?.id);
    editorCommands.value.data = { filePath, lineNumber };
    editorCommands.value.jumpToLine = !editorCommands.value.jumpToLine;
    await nextTick();
  }).catch((err) => reportError(err));
}

/** Opens a document in a pane, and in the one that the author used last without a pane. */
async function openDocument(
  path: string,
  newTab: boolean,
  leafId = lastLeafId.value,
): Promise<void> {
  await changeDocuments(() =>
    ipcRenderer.invoke("documents-provider", {
      command: "open-file",
      payload: { path, windowId, leafId, newTab },
    }),
  );
}

/** Asks for a new document, of the type of the item of File → New file…. */
function newFile(shortcut: NewFileShortcutName): void {
  changeDocuments(() =>
    ipcRenderer.invoke("application", {
      command: "file-new",
      payload: { type: NEW_FILE_TYPES[shortcut], windowId, leafId: lastLeafId.value },
    }),
  ).catch((err) => reportError(err));
}

/**
 * An icon on the left activity bar: it opens the drawer on that view, or
 * closes the drawer when the view it already shows is pressed again.
 */
function pressSidebarView(id: string): void {
  if (isSidebarViewId(id)) {
    // The press asks for the view, so the query takes the keyboard. A view
    // that comes back with the window or with the drawer asks for nothing:
    // the keyboard stays with the document.
    navigationSidebar.value
      ?.reveal({ view: id, focus: id === "search" ? "search-query" : "none" })
      .catch((err) => reportError(err));
    return;
  }
  windowStateStore.setPaneVisible("window.fileManagerVisible", false);
}

function moveSection(data: { from: number; to: number }): void {
  editorCommands.value.data = { from: data.from, to: data.to };
  editorCommands.value.moveSection = !editorCommands.value.moveSection;
}

async function startGlobalSearch(terms: string): Promise<void> {
  await navigationSidebar.value?.startSearch(terms);
}

function setPomodoroConfig(config: PomodoroConfig): void {
  // Update the durations as necessary
  pomodoro.value.durations.task = config.durations.task;
  pomodoro.value.durations.short = config.durations.short;
  pomodoro.value.durations.long = config.durations.long;

  const effectChanged = config.currentEffectFile !== pomodoro.value.currentEffectFile;
  const volumeChanged = config.soundEffect.volume !== pomodoro.value.soundEffect.volume;
  if (effectChanged) {
    pomodoro.value.currentEffectFile = config.currentEffectFile;
    pomodoro.value.soundEffect = new Audio(config.currentEffectFile);
    pomodoro.value.soundEffect.volume = config.soundEffect.volume;
  }
  if (!effectChanged && volumeChanged) {
    pomodoro.value.soundEffect.volume = config.soundEffect.volume;
  }

  if (effectChanged || volumeChanged) {
    pomodoro.value.soundEffect.pause();
    pomodoro.value.soundEffect.currentTime = 0;
    pomodoro.value.soundEffect.play().catch((_e) => {
      /* We will be getting errors when pausing quickly */
    });
  }
}

function startPomodoro(): void {
  pomodoro.value.soundEffect.pause();
  pomodoro.value.soundEffect.currentTime = 0;
  // Starts a new pomodoro timer
  pomodoro.value.phase.type = "task";
  pomodoro.value.phase.elapsed = 0;

  pomodoro.value.intervalHandle = setInterval(() => {
    pomodoroTick();
  }, 1000);
}

function pomodoroTick(): void {
  // Progresses the pomodoro counter by one second
  pomodoro.value.phase.elapsed += 1;

  const currentPhaseDur = pomodoro.value.durations[pomodoro.value.phase.type];
  const phaseIsFinished = pomodoro.value.phase.elapsed === currentPhaseDur;

  if (phaseIsFinished) {
    pomodoro.value.phase.elapsed = 0;
    pomodoro.value.counter[pomodoro.value.phase.type] += 1;

    if (pomodoro.value.phase.type === "task" && pomodoro.value.counter.task % 4 === 0) {
      pomodoro.value.phase.type = "long";
    } else if (pomodoro.value.phase.type === "task") {
      pomodoro.value.phase.type = "short";
    } else {
      // Both breaks lead to a new task
      pomodoro.value.phase.type = "task";
    }

    pomodoro.value.soundEffect.play().catch((_e) => {
      /* We will be getting errors when pausing quickly */
    });
  }
}

function stopPomodoro(): void {
  pomodoro.value.soundEffect.pause();
  pomodoro.value.soundEffect.currentTime = 0;
  // Stops the pomodoro timer
  pomodoro.value.phase.type = "task";
  pomodoro.value.phase.elapsed = 0;
  pomodoro.value.counter.task = 0;
  pomodoro.value.counter.short = 0;
  pomodoro.value.counter.long = 0;

  if (pomodoro.value.intervalHandle !== undefined) {
    clearInterval(pomodoro.value.intervalHandle);
    pomodoro.value.intervalHandle = undefined;
  }
}
</script>

<style lang="less">
body {
  .main-body {
    display: flex;
    height: 100%;
  }

  .main-panes {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
  }

  .main-pane {
    min-width: 0;
    overflow: auto;

    // A collapsed pane holds no width for its content, but padding does not
    // shrink, so the content keeps a sliver of a box and stays focusable and
    // measurable. The delay keeps it on screen while the pane slides shut.
    &[data-state="collapsed"] {
      visibility: hidden;
      transition: visibility 0s linear 180ms;
    }
  }

  .editor-frame {
    width: 100%;
    height: 100%;
  }

  // A pane slides open and shut: `paneSlide` plays the `flex-grow` that the
  // splitter writes from its value of before to its new value. During the
  // slide the content of each pane is held at the width of the end and
  // clipped by its pane, so no pane lays its content out again for a frame.
  .main-panes.animating {
    .main-pane {
      overflow: hidden !important;
    }

    [data-pane="editor"] {
      position: relative;

      > .editor-frame {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 0;
        width: var(--editor-slide-width);
        height: auto;
      }
    }

    &[data-editor-anchor="right"] [data-pane="editor"] > .editor-frame {
      left: auto;
      right: 0;
    }

    [data-pane="annotation-panel"] {
      position: relative;

      > .annotations-tab {
        position: absolute;
        top: 0;
        left: 0;
        bottom: 0;
        width: var(--annotation-panel-width, 320px);
        min-width: var(--annotation-panel-width, 320px);
        pointer-events: none;
      }
    }

    [data-pane="navigation-sidebar"] {
      position: relative;

      > #navigation-sidebar {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        width: var(--navigation-sidebar-width, 240px);
        min-width: var(--navigation-sidebar-width, 240px);
        pointer-events: none;
      }
    }
  }

  // A hairline with a wider hit area; the accent while hovered or dragged.
  .main-pane-handle {
    position: relative;
    flex: 0 0 auto;
    width: 1px;
    background-color: var(--chrome-border);
    cursor: col-resize;

    &::after {
      content: '';
      position: absolute;
      top: 0;
      bottom: 0;
      left: -4px;
      right: -4px;
    }

    &[data-resize-handle-state="hover"],
    &[data-resize-handle-state="drag"] {
      background-color: var(--chrome-row-accent);
    }

    // The handle of a collapsed pane has nothing to resize.
    &.collapsed {
      width: 0;
      visibility: hidden;
      pointer-events: none;
    }
  }
}
</style>
