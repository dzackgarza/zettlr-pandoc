<template>
  <DialogRoot
    :open="state.open"
    @update:open="onOpenChange"
  >
    <DialogPortal>
      <DialogOverlay class="command-launcher-backdrop" />
      <DialogContent
        class="command-launcher"
        data-command-launcher
        :aria-label="dialogLabel"
        :aria-describedby="undefined"
      >
        <DialogTitle class="command-launcher-title">
          {{ dialogLabel }}
        </DialogTitle>
        <template v-if="state.open">
          <ReferenceSearchView
            v-if="
              state.view.kind === 'references' ||
                state.view.kind === 'browse-content'
            "
            :definitions="referenceDefinitions"
            :occurrences="referenceOccurrences"
            :initial-request="
              state.view.kind === 'references' ? state.view.request : null
            "
            :project-roots="referenceProjectRoots"
            :active-document-path="referenceActiveDocumentPath"
            :browse="state.view.kind === 'browse-content'"
            @jump="onReferenceJump"
            @close="close"
            @back="back"
            @open-help="onOpenHelp"
          />
          <JustRecipeArgumentsView
            v-else-if="state.view.kind === 'just-arguments'"
            :recipe="state.view.recipe"
            :query="state.query"
            @update:query="setLauncherQuery"
            @run="runJustRecipe(state.view.recipe, $event)"
            @back="back"
            @close="close"
          />
          <MenuCommandsView
            v-else
            :rows="rows"
            :query="state.query"
            :breadcrumb="breadcrumb"
            @update:query="setLauncherQuery"
            @run="run"
            @back="back"
            @close="close"
          />
        </template>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CommandLauncher
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The Ctrl+P command launcher: a modal dialog over the
 *                  editor whose submenu tree IS the serialised application
 *                  menu, plus the dynamic groups (Go to file, Recently
 *                  opened files, Recently edited files, Go to heading,
 *                  Search references, Preferences, Export as). Labels,
 *                  shortcuts and enablement come from the serialised items;
 *                  a menu leaf executes through the menu provider's
 *                  click-menu-item, the dynamic rows through their typed
 *                  providers. reka-ui's Dialog owns the focus trap and the
 *                  focus return.
 *
 * END HEADER
 */

import {
  type CommandId,
  type CommandRegistration,
  commandRegistry,
  getConfiguredShortcut,
} from "@common/commands/command-registry";
import { trans } from "@common/i18n-renderer";
import { SUPPORTED_READERS } from "@common/pandoc-util/pandoc-maps";
import { reportError } from "@common/util/error-reporting";
import { cmShortcutToElectron } from "@common/util/shortcuts";
import showToast from "@common/util/show-toast";
import type { JustfileListing, RunJustRecipeRequest } from "@dts/common/justfile-commands";
import type { SerializedMenuItem } from "@dts/common/serialized-menu";
import type {
  ProjectRootSpec,
  ReferenceDefinition,
  ReferenceOccurrence,
} from "@dzack/pandoc-editor/references/types";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import {
  type ExportItem,
  type ExportItemEntry,
  exportItemKind,
} from "@providers/commands/exporter/export-items";
import {
  describeResolvedExport,
  type ResolvedExport,
} from "@providers/commands/exporter/resolve-export";
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from "reka-ui";
import type { RecentFiles } from "source/app/service-providers/recent-docs";
import type { WorkspaceReferenceState } from "source/app/service-providers/references/reference-index";
import { parseReaderWriter } from "source/common/pandoc-util/parse-reader-writer";
import {
  useConfigStore,
  useDocumentTreeStore,
  useWindowStateStore,
  useWorkspaceStore,
} from "source/pinia";
import { buildPreferenceIndex } from "source/win-preferences/schema";
import { computed, onBeforeMount, ref } from "vue";
import type { ReferenceJumpIntent } from "../component-contracts";
import getDocumentTitle from "../util/get-document-title";
import { invokeReferenceProviderRecoverably } from "../util/recoverable-reference-errors";
import JustRecipeArgumentsView from "./JustRecipeArgumentsView.vue";
import {
  allMenuLeafRows,
  breadcrumbOf,
  type DynamicGroupId,
  type DynamicGroupRow,
  type ExportItemRow,
  type ExportRequest,
  type FileRow,
  fileBreadcrumb,
  type HeadingRow,
  type JustRecipeRow,
  type JustUnlistedRow,
  justRecipeLabel,
  type LauncherRow,
  menuGroupRows,
  type PreferenceRow,
  rankRows,
} from "./launcher-rows";
import {
  CLOSED_LAUNCHER,
  closeLauncher,
  drillInto,
  type LauncherState,
  type LauncherView,
  openLauncherAt,
  popLevel,
  setQuery,
} from "./launcher-state";
import MenuCommandsView from "./MenuCommandsView.vue";
import ReferenceSearchView from "./ReferenceSearchView.vue";

const ipcRenderer = window.ipc;

const emit = defineEmits<{
  (e: "open-file", path: string): void;
  (e: "jump-to-line", line: number): void;
  (e: "jump", intent: ReferenceJumpIntent): void;
  (e: "open-help"): void;
  (e: "export", request: ExportRequest): void;
  (e: "run-command", id: CommandId): void;
}>();

const configStore = useConfigStore();
const documentTreeStore = useDocumentTreeStore();
const windowStateStore = useWindowStateStore();
const workspaceStore = useWorkspaceStore();

const dialogLabel = trans("Command launcher");

const state = ref<LauncherState>(CLOSED_LAUNCHER);

// The serialised application menu, parsed once at the IPC boundary and
// refreshed whenever the provider rebuilds the menu.
const menu = ref<SerializedMenuItem[]>([]);

function commandContextIsActive(command: CommandRegistration): boolean {
  if (command.when === "window") {
    return true;
  }
  const documentInfo = windowStateStore.activeDocumentInfo;
  if (documentInfo === undefined) {
    return false;
  }
  return (
    command.when === "editorFocus" ||
    documentInfo.selections.some((selection) => selection.chars > 0)
  );
}

const registeredCommandRows = computed<LauncherRow[]>(() =>
  commandRegistry
    .all()
    .filter((command) => command.palette && commandContextIsActive(command))
    .map((command) => ({
      kind: "registered-command",
      id: command.id,
      label: trans(command.label),
      accelerator: cmShortcutToElectron(
        getConfiguredShortcut(command.id, configStore.config.shortcuts),
      ),
      breadcrumb: [trans(command.group)],
    })),
);

onBeforeMount(() => {
  ipcRenderer.on("menu-provider", (_event, message) => {
    if (message.command === "application-menu") {
      menu.value = message.payload;
    }
  });
  ipcRenderer.send("menu-provider", { command: "get-application-menu" });
});

const BASE_DYNAMIC_GROUPS: readonly DynamicGroupRow[] = [
  { kind: "dynamic-group", id: "go-to-file", label: trans("Go to file") },
  {
    kind: "dynamic-group",
    id: "recent-opened",
    label: trans("Recently opened files"),
  },
  {
    kind: "dynamic-group",
    id: "recent-edited",
    label: trans("Recently edited files"),
  },
  { kind: "dynamic-group", id: "go-to-heading", label: trans("Go to heading") },
  {
    kind: "dynamic-group",
    id: "search-references",
    label: trans("Search references"),
  },
  {
    kind: "dynamic-group",
    id: "browse-content",
    label: trans("Browse document blocks"),
  },
  { kind: "dynamic-group", id: "preferences", label: trans("Preferences") },
  { kind: "dynamic-group", id: "export", label: trans("Export as…") },
];

const justListing = ref<JustfileListing>({ repositories: [], notListed: [] });

/**
 * The base groups, with the Justfile group before Export when a workspace
 * has recipes or a repository whose recipes Just could not list.
 */
const dynamicGroups = computed<readonly DynamicGroupRow[]>(() => {
  if (justListing.value.repositories.length === 0 && justListing.value.notListed.length === 0) {
    return BASE_DYNAMIC_GROUPS;
  }
  const exportAt = BASE_DYNAMIC_GROUPS.findIndex((row) => row.id === "export");
  return [
    ...BASE_DYNAMIC_GROUPS.slice(0, exportAt),
    {
      kind: "dynamic-group",
      id: "justfile",
      label: trans("Justfile commands"),
    },
    ...BASE_DYNAMIC_GROUPS.slice(exportAt),
  ];
});

// The recent files view's data: both lists, newest first, fetched when the
// view opens; the provider keeps them across restarts.
const recentFiles = ref<RecentFiles>({ opened: [], edited: [] });

async function loadRecentFiles(): Promise<boolean> {
  recentFiles.value = await ipcRenderer.invoke("application", {
    command: "list-recent-files",
  });
  return true;
}

/** Git-root Just recipes visible from the currently open workspace roots. */
async function loadJustfileCommands(): Promise<boolean> {
  try {
    justListing.value = await ipcRenderer.invoke("application", {
      command: "list-justfile-commands",
      payload: [...configStore.config.app.openWorkspaces],
    });
  } catch (err: unknown) {
    justListing.value = { repositories: [], notListed: [] };
    reportError("[CommandLauncher] Could not discover Justfile commands", err);
  }
  return true;
}

// The export view's data: the export items of the application
// (`exporter/export-items.ts`), fetched when the view opens.
const exportItems = ref<ExportItem[]>([]);

/** What each export item runs with the current settings, by the identity of the item. */
const resolvedExports = ref<Map<string, ResolvedExport>>(new Map());

/** Loads the export items that can run on a document of the editor. */
async function loadExportItems(): Promise<boolean> {
  const listed: ExportItemEntry[] = await ipcRenderer.invoke("assets-provider", {
    command: "list-export-items",
  });
  exportItems.value = listed
    .filter((item): item is ExportItem => !item.isInvalid)
    .filter(
      (item) =>
        item.engine.kind !== "pandoc" ||
        SUPPORTED_READERS.includes(parseReaderWriter(item.engine.reader).name),
    );
  // The main process resolves each item with the functions that an export
  // runs with: a row shows what its export runs.
  const resolved: ResolvedExport[] = await ipcRenderer.invoke("assets-provider", {
    command: "resolve-exports",
    payload: { project: undefined },
  });
  resolvedExports.value = new Map(resolved.map((entry) => [entry.item, entry]));
  return true;
}

/**
 * The name of an item and its kind: the name of a defaults file without its
 * extension, and the writer, the recipe, the format, "script" or "command".
 */
function exportItemLabel(item: ExportItem): string {
  const name = /\.ya?ml$/.test(item.id) ? item.id.replace(/\.ya?ml$/, "") : item.id;
  const kind = item.engine.kind === "command" ? trans("command") : exportItemKind(item);
  return `${name} (${kind})`;
}

/** The last item exported for the active document, else the last used anywhere. */
const rememberedExportItem = computed<string>(() => {
  const activePath = documentTreeStore.lastLeafActiveFile?.path;
  const entry = configStore.config.export.selectedProfiles.find(
    (item) => item.filePath === activePath,
  );
  return entry === undefined ? configStore.config.export.lastUsedProfile : entry.profile;
});

/** The export rows, the remembered item first so Enter re-exports. */
const exportRows = computed<LauncherRow[]>(() => {
  const rows: ExportItemRow[] = exportItems.value.map((item) => {
    const resolved = resolvedExports.value.get(item.id);
    return {
      kind: "export-item",
      item,
      label: exportItemLabel(item),
      facts: resolved === undefined ? [] : describeResolvedExport(resolved),
    };
  });
  const remembered = rememberedExportItem.value;
  const first = rows.findIndex((row) => row.item.id === remembered);
  if (first <= 0) {
    return rows;
  }
  return [rows[first], ...rows.slice(0, first), ...rows.slice(first + 1)];
});

/** How many per-document profile choices the config keeps. */
const rememberedProfilesLimit = 50;

/** Remembers the profile chosen for the active document, for the next export. */
function rememberExportProfile(profile: string): void {
  const filePath = documentTreeStore.lastLeafActiveFile?.path;
  if (filePath === undefined) {
    return;
  }
  // An item of the store is a reactive proxy, and the IPC of the setting
  // cannot clone a proxy: the value for the main process has plain items.
  const previous = configStore.config.export.selectedProfiles
    .filter((item) => item.filePath !== filePath)
    .slice(-(rememberedProfilesLimit - 1))
    .map((item) => ({ filePath: item.filePath, profile: item.profile }));
  configStore.setConfigValue("export.selectedProfiles", [...previous, { filePath, profile }]);
  configStore.setConfigValue("export.lastUsedProfile", profile);
}

/**
 * A document as a row: its title when the workspace knows it, else its file
 * name; and its directory relative to the root that holds it.
 */
function fileRowFor(filePath: string): FileRow {
  const descriptor = workspaceStore.descriptorMap.get(filePath);
  const label =
    descriptor !== undefined && (descriptor.type === "file" || descriptor.type === "code")
      ? getDocumentTitle(descriptor)
      : pathBasename(filePath);
  const breadcrumb = fileBreadcrumb(
    filePath,
    workspaceStore.rootDescriptors.map((root) => root.path),
  );
  return { kind: "file", path: filePath, label, breadcrumb };
}

/** Every workspace document as a row. */
const fileRows = computed<FileRow[]>(() => {
  const rows: FileRow[] = [];
  for (const descriptor of workspaceStore.descriptorMap.values()) {
    if (descriptor.type === "file" || descriptor.type === "code") {
      rows.push(fileRowFor(descriptor.path));
    }
  }
  return rows;
});

/** The recently opened files, newest first; the empty query keeps that order. */
const recentOpenedRows = computed<FileRow[]>(() => recentFiles.value.opened.map(fileRowFor));

/** The recently edited files, newest save first. */
const recentEditedRows = computed<FileRow[]>(() => recentFiles.value.edited.map(fileRowFor));

/** The active document's headings, in document order. */
const headingRows = computed<HeadingRow[]>(() => {
  const toc = windowStateStore.tableOfContents;
  if (toc === undefined) {
    return [];
  }
  return toc.map((entry) => ({
    kind: "heading",
    line: entry.line,
    level: entry.level,
    label: entry.text,
  }));
});

/**
 * Public root recipes, with repository/group breadcrumbs when applicable,
 * then a row for each repository whose recipes Just could not list.
 */
const justRecipeRows = computed<Array<JustRecipeRow | JustUnlistedRow>>(() => {
  const { repositories, notListed } = justListing.value;
  const multipleRepositories = repositories.length + notListed.length > 1;
  const recipeRows = repositories.flatMap((repository) =>
    repository.recipes.map(
      (recipe): JustRecipeRow => ({
        kind: "just-recipe",
        repoRoot: repository.repoRoot,
        repoLabel: repository.repoLabel,
        name: recipe.name,
        doc: recipe.doc,
        group: recipe.group,
        parameters: recipe.parameters,
        label: justRecipeLabel(recipe),
        breadcrumb: [
          ...(multipleRepositories ? [repository.repoLabel] : []),
          ...(recipe.group === null ? [] : [recipe.group]),
        ],
      }),
    ),
  );
  const unlistedRows = notListed.map(
    (repository): JustUnlistedRow => ({
      kind: "just-unlisted",
      repoRoot: repository.repoRoot,
      repoLabel: repository.repoLabel,
      cause: repository.cause,
      // The first line of the cause; the whole cause is the title of the row.
      label: trans(
        "%s: Just did not list the recipes: %s",
        repository.repoLabel,
        repository.cause.split("\n")[0],
      ),
    }),
  );
  return [...recipeRows, ...unlistedRows];
});

/** Every Preferences card and labeled control, derived from the real schemas. */
const preferenceRows = computed<PreferenceRow[]>(() =>
  buildPreferenceIndex(configStore.config).map((entry) => ({
    kind: "preference",
    group: entry.group,
    fieldsetTitle: entry.fieldsetTitle ?? entry.label,
    model: entry.model,
    label: entry.label,
    breadcrumb: [
      entry.groupLabel,
      ...(entry.label === entry.fieldsetTitle ? [] : [entry.fieldsetTitle ?? entry.label]),
    ],
    aliases: entry.aliases,
  })),
);

/** Each dynamic group's rows, by the group that lists them. */
const dynamicGroupRows = {
  "go-to-file": fileRows,
  "recent-opened": recentOpenedRows,
  "recent-edited": recentEditedRows,
  "go-to-heading": headingRows,
  preferences: preferenceRows,
  justfile: justRecipeRows,
  export: exportRows,
} as const;

/** The rows of the current view before the query ranks them. */
function viewRows(view: LauncherView, query: string): LauncherRow[] {
  switch (view.kind) {
    case "root": {
      const groups = menuGroupRows(menu.value, []);
      const indexedRows =
        query === ""
          ? registeredCommandRows.value
          : [
              ...registeredCommandRows.value,
              ...allMenuLeafRows(menu.value),
              ...preferenceRows.value,
            ];
      return [...groups, ...dynamicGroups.value, ...indexedRows];
    }
    case "menu-group":
      return menuGroupRows(menu.value, view.path);
    case "dynamic-group":
      return dynamicGroupRows[view.id].value;
    case "references":
    case "browse-content":
      return [];
    case "just-arguments":
      return [];
  }
}

/** The data a dynamic group fetches before it opens; the others read stores. */
const dynamicGroupLoaders: Partial<Record<DynamicGroupId, () => Promise<boolean>>> = {
  "recent-opened": loadRecentFiles,
  "recent-edited": loadRecentFiles,
  "search-references": loadReferences,
  "browse-content": loadReferences,
  justfile: loadJustfileCommands,
  export: loadExportItems,
};

/** The view a dynamic group row drills into. */
function dynamicGroupView(id: DynamicGroupId): LauncherView {
  if (id === "search-references") {
    return { kind: "references", request: null };
  }
  if (id === "browse-content") {
    return { kind: "browse-content" };
  }
  return { kind: "dynamic-group", id };
}

const rows = computed<LauncherRow[]>(() => {
  if (!state.value.open) {
    return [];
  }
  return rankRows(viewRows(state.value.view, state.value.query), state.value.query);
});

const breadcrumb = computed<readonly string[]>(() => {
  if (!state.value.open) {
    return [];
  }
  const view = state.value.view;
  if (view.kind === "menu-group") {
    return breadcrumbOf(menu.value, view.path);
  }
  if (view.kind === "dynamic-group") {
    const group = dynamicGroups.value.find((row) => row.id === view.id);
    return group === undefined ? [] : [group.label];
  }
  return [];
});

// The references view's data: fetched from the reference provider when the
// view opens, the same snapshot the editor's badges read (issues #53, #46).
const referenceDefinitions = ref<ReferenceDefinition[]>([]);
const referenceOccurrences = ref<ReferenceOccurrence[]>([]);
const referenceProjectRoots = ref<ProjectRootSpec[]>([]);
const referenceActiveDocumentPath = ref<string | undefined>(undefined);

/**
 * Every Project root visible in the workspace, projected to the pure
 * ProjectRootSpec shape the ranking consumes.
 */
function collectProjectRoots(): ProjectRootSpec[] {
  return workspaceStore.projectDirectories.map((directory) => ({
    rootPath: directory.path,
    files: [...directory.settings.project.files],
  }));
}

/** Loads the workspace reference snapshot; a failed fetch surfaces its own toast and returns false. */
async function loadReferences(): Promise<boolean> {
  const outcome = await invokeReferenceProviderRecoverably(
    async (channel, message) => await ipcRenderer.invoke(channel, message),
    { command: "get-snapshot" },
    trans("Loading workspace references"),
  );
  if (outcome.status === "failed") {
    return false;
  }
  referenceDefinitions.value = outcome.value.snapshots.flatMap((snapshot) => snapshot.definitions);
  referenceOccurrences.value = outcome.value.snapshots.flatMap((snapshot) => snapshot.occurrences);
  referenceProjectRoots.value = collectProjectRoots();
  referenceActiveDocumentPath.value = documentTreeStore.lastLeafActiveFile?.path;
  return true;
}

/** Opens the launcher on a view: the root, a dynamic group, or the references search for a relayed request. */
async function open(view: LauncherView): Promise<void> {
  if (view.kind === "root") {
    await loadJustfileCommands();
  }
  if ((view.kind === "references" || view.kind === "browse-content") && !(await loadReferences())) {
    return;
  }
  if (view.kind === "dynamic-group") {
    const load = dynamicGroupLoaders[view.id];
    if (load !== undefined && !(await load())) {
      return;
    }
  }
  state.value = openLauncherAt(view);
}

function close(): void {
  state.value = closeLauncher();
}

function back(): void {
  state.value = popLevel(state.value);
}

function setLauncherQuery(query: string): void {
  state.value = setQuery(state.value, query);
}

function onOpenChange(open: boolean): void {
  if (!open) {
    close();
  }
}

/** Drills into a group row or executes a leaf row. */
async function run(row: LauncherRow): Promise<void> {
  switch (row.kind) {
    case "menu-group":
      state.value = drillInto(state.value, {
        kind: "menu-group",
        path: row.path,
      });
      return;
    case "dynamic-group": {
      const load = dynamicGroupLoaders[row.id];
      if (load !== undefined && !(await load())) {
        return;
      }
      state.value = drillInto(state.value, dynamicGroupView(row.id));
      return;
    }
    case "menu-leaf":
      close();
      ipcRenderer.send("menu-provider", {
        command: "click-menu-item",
        payload: row.id,
      });
      return;
    case "registered-command":
      close();
      emit("run-command", row.id);
      return;
    case "file":
      close();
      emit("open-file", row.path);
      return;
    case "heading":
      close();
      emit("jump-to-line", row.line);
      return;
    case "export-item":
      rememberExportProfile(row.item.id);
      close();
      emit("export", { item: row.item.id });
      return;
    case "just-unlisted":
      return; // The row names a cause; it is disabled.
    case "just-recipe":
      if (row.parameters.length === 0) {
        await runJustRecipe(row, []);
        return;
      }
      state.value = drillInto(state.value, {
        kind: "just-arguments",
        recipe: row,
      });
      return;
    case "preference":
      close();
      await ipcRenderer.invoke("application", {
        command: "open-preferences",
        payload: {
          group: row.group,
          fieldsetTitle: row.fieldsetTitle,
          model: row.model,
        },
      });
      return;
  }
}

/** Launches the selected recipe in a detached kitty terminal at its Git root. */
async function runJustRecipe(recipe: JustRecipeRow, args: string[]): Promise<void> {
  close();
  try {
    const error = await ipcRenderer.invoke("application", {
      command: "run-just-recipe",
      payload: {
        repoRoot: recipe.repoRoot,
        recipe: recipe.name,
        args,
      } satisfies RunJustRecipeRequest,
    });
    if (error !== "") {
      showToast(trans("Could not launch Just recipe %s: %s", recipe.name, error), "error");
    }
  } catch (err: unknown) {
    showToast(
      trans(
        "Could not launch Just recipe %s: %s",
        recipe.name,
        err instanceof Error ? err.message : String(err),
      ),
      "error",
    );
  }
}

function onReferenceJump(intent: ReferenceJumpIntent): void {
  close();
  emit("jump", intent);
}

function onOpenHelp(): void {
  close();
  emit("open-help");
}

defineExpose({ open, close });
</script>

<style lang="less">
.command-launcher-backdrop {
  position: fixed;
  inset: 0;
  z-index: 400;
  background: var(--chrome-overlay);
}

.command-launcher {
  position: fixed;
  z-index: 401;
  top: clamp(24px, 12vh, 120px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  width: min(640px, calc(100vw - 32px));
  max-height: min(560px, calc(100vh - 48px));
  overflow: hidden;
  box-sizing: border-box;
  color: var(--chrome-text);
  background: var(--chrome-surface);
  border: 1px solid var(--chrome-border);
  border-radius: 12px;
  box-shadow: var(--chrome-elevation);
  font-size: var(--chrome-font-size);

  .command-launcher-title {
    // Read by assistive technology; the launcher's input is its visible title.
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }

  .launcher-view {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .launcher-query-row {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 8px;
    padding: 0 16px;
    border-bottom: 1px solid var(--chrome-border);
  }

  .launcher-breadcrumb {
    flex: 0 0 auto;
    color: var(--chrome-text-muted);
    font-size: var(--chrome-section-font-size);
  }

  // `body … input.…` outweighs the platform input rules in generic.css.
  body & input.launcher-input {
    flex: 1 1 auto;
    box-sizing: border-box;
    min-width: 0;
    margin: 0;
    padding: 13px 0;
    color: inherit;
    background: transparent;
    border: none;
    border-radius: 0;
    font: inherit;
    font-size: 15px;
    outline: none;

    &::placeholder {
      color: var(--chrome-text-muted);
    }
  }

  .launcher-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }

  .launcher-viewport {
    padding: 6px 0;
  }

  .launcher-empty {
    padding: 18px 16px;
    color: var(--chrome-text-muted);
    text-align: center;
  }
}
</style>
