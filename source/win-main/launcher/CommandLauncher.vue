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
            :occurrences-of="referenceOccurrences"
            :initial-request="
              state.view.kind === 'references' ? state.view.request : null
            "
            :browse="state.view.kind === 'browse-content'"
            :loading="loading"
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
            :placeholder="placeholder"
            :empty-label="emptyLabel"
            :notice="notice"
            :answering="answering"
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
import type { ListedDefinition } from "@common/language-server/document-references";
import { languageClient } from "@common/modules/language-client";
import { workspaceService } from "@common/modules/workspace-service";
import { SUPPORTED_READERS } from "@common/pandoc-util/pandoc-maps";
import { changeDocuments, clickMenuItem } from "@common/util/change-documents";
import { authoredTitle } from "@common/util/document-title";
import { reportError } from "@common/util/error-reporting";
import type { SearchedFile } from "@common/util/file-search";
import { runRecoverably } from "@common/util/run-recoverably";
import { cmShortcutToElectron } from "@common/util/shortcuts";
import showToast from "@common/util/show-toast";
import { holdKeys, keyboardIn } from "@common/util/type-ahead";
import type { JustfileListing, RunJustRecipeRequest } from "@dts/common/justfile-commands";
import type { SerializedMenuItem } from "@dts/common/serialized-menu";
import type { ReferenceOccurrence } from "@dzack/pandoc-editor/references/types";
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
import { parseReaderWriter } from "source/common/pandoc-util/parse-reader-writer";
import {
  useConfigStore,
  useDescriptors,
  useDocumentTreeStore,
  useWindowStateStore,
  useWorkspaceStore,
} from "source/pinia";
import { buildPreferenceIndex } from "source/win-preferences/schema";
import type { FileMatches } from "source/workspace-service/workspace-index/ipc-contract";
import { computed, nextTick, onBeforeMount, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import type { ReferenceJumpIntent } from "../component-contracts";
import JustRecipeArgumentsView from "./JustRecipeArgumentsView.vue";
import {
  allMenuLeafRows,
  breadcrumbOf,
  type DynamicGroupId,
  type DynamicGroupRow,
  type ExportItemRow,
  type ExportRequest,
  type FileRow,
  fileRow,
  type HeadingRow,
  type JustRecipeRow,
  type JustUnlistedRow,
  justRecipeLabel,
  type LauncherRow,
  menuGroupRows,
  type PreferenceRow,
  pathFromRoot,
  type RankedRow,
  rankRows,
  recentFileRows,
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

const state = shallowRef<LauncherState>(CLOSED_LAUNCHER);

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
  return command.when === "editorFocus" || documentInfo.selections.length > 0;
}

const registeredCommandRows = computed<RankedRow[]>(() =>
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

const stopMenuMessages = ipcRenderer.on("menu-provider", (_event, message) => {
  if (message.command === "application-menu") {
    menu.value = message.payload;
  }
});
onBeforeUnmount(stopMenuMessages);

onBeforeMount(() => {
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
  recentFiles.value = await ipcRenderer.invoke("application", { command: "list-recent-files" });
  return true;
}

/** How many files "Go to file" shows; the next letter finds the others. */
const FILES_SHOWN = 100;

/** The files that the workspace service found, and the text that they answer. */
const fileAnswer = shallowRef<{ query: string; matches: FileMatches } | undefined>();

/** The text typed into "Go to file", as long as that view is open. */
const fileQuery = computed<string | undefined>(() =>
  state.value.open &&
  state.value.view.kind === "dynamic-group" &&
  state.value.view.id === "go-to-file"
    ? state.value.query
    : undefined,
);

// The service that holds the index of the workspaces finds and ranks the
// files. The window shows the last answer until the answer to the typed text
// comes, and no letter waits for either.
let recentsOfFileSearch: Promise<boolean> = Promise.resolve(true);
watch(fileQuery, async (query, before) => {
  if (query === undefined) {
    fileAnswer.value = undefined;
    return;
  }
  if (before === undefined) {
    recentsOfFileSearch = loadRecentFiles();
  }
  try {
    await recentsOfFileSearch;
    const active = documentTreeStore.lastLeafActiveFile?.path;
    const matches = await workspaceService.invoke("workspace-index", {
      command: "find-files",
      payload: {
        query,
        recent: recentFiles.value.opened.filter((path) => path !== active),
        limit: FILES_SHOWN,
      },
    });
    if (fileQuery.value === query) {
      fileAnswer.value = { query, matches };
    }
  } catch (err: unknown) {
    if (fileQuery.value === query) {
      back();
    }
    throw err;
  }
});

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
const exportRows = computed<RankedRow[]>(() => {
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

/** The files of "Go to file" that the workspace service found. */
const fileRows = computed<FileRow[]>(
  () => fileAnswer.value?.matches.files.map((file) => fileRow(file)) ?? [],
);

/** The paths of the open view of recent files, newest first. */
const shownRecentPaths = computed<readonly string[]>(() => {
  if (!state.value.open || state.value.view.kind !== "dynamic-group") {
    return [];
  }
  switch (state.value.view.id) {
    case "recent-opened":
      return recentFiles.value.opened;
    case "recent-edited":
      return recentFiles.value.edited;
    default:
      return [];
  }
});
const recentDescriptors = useDescriptors(() => shownRecentPaths.value);
const shownRecentFiles = computed<SearchedFile[]>(() => {
  const roots = workspaceStore.rootDescriptors.map((root) => root.path);
  return shownRecentPaths.value.map((path) => {
    const descriptor = recentDescriptors.value.get(path);
    return {
      path,
      name: pathBasename(path),
      shownPath: pathFromRoot(path, roots),
      title: (descriptor === undefined ? undefined : authoredTitle(descriptor)) ?? "",
    };
  });
});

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

/** The rows of the dynamic groups that the launcher ranks, by the group that lists them. */
const dynamicGroupRows = {
  "go-to-heading": headingRows,
  preferences: preferenceRows,
  justfile: justRecipeRows,
  export: exportRows,
} as const;

type FileViewId = "go-to-file" | "recent-opened" | "recent-edited";

function isFileView(id: DynamicGroupId): id is FileViewId {
  return id === "go-to-file" || id === "recent-opened" || id === "recent-edited";
}

/** The rows of the current view before the query ranks them. */
function viewRows(view: LauncherView, query: string): RankedRow[] {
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
      return isFileView(view.id) ? [] : dynamicGroupRows[view.id].value;
    case "references":
    case "browse-content":
      return [];
    case "just-arguments":
      return [];
  }
}

/** The data that a dynamic group fetches when it opens; the others read stores. */
const dynamicGroupLoaders: Partial<Record<DynamicGroupId, () => Promise<boolean>>> = {
  "recent-opened": loadRecentFiles,
  "recent-edited": loadRecentFiles,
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
  const { view, query } = state.value;
  if (view.kind === "dynamic-group" && isFileView(view.id)) {
    return view.id === "go-to-file"
      ? fileRows.value
      : recentFileRows(shownRecentFiles.value, query);
  }
  return rankRows(viewRows(view, query), query);
});

/** The open view, when it is one of files. */
const showsFiles = computed(
  () =>
    state.value.open &&
    state.value.view.kind === "dynamic-group" &&
    isFileView(state.value.view.id),
);

const placeholder = computed(() =>
  showsFiles.value ? trans("Type the name of a file…") : trans("Type a command…"),
);

/** The view whose data is on its way. */
const loadingView = shallowRef<LauncherView | undefined>();
/** Whether the open view has no rows of its own yet. The root shows its commands at once. */
const loading = computed(
  () =>
    state.value.open && state.value.view.kind !== "root" && state.value.view === loadingView.value,
);

/** Whether the rows do not answer the typed text yet. */
const answering = computed(
  () =>
    loading.value || (fileQuery.value !== undefined && fileQuery.value !== fileAnswer.value?.query),
);

const emptyLabel = computed(() => {
  if (answering.value) {
    return trans("Loading…");
  }
  return showsFiles.value ? trans("No matching files") : trans("No matching commands");
});

/** Says that more files match than the list shows. */
const notice = computed(() => {
  const matches = fileAnswer.value?.matches;
  return matches === undefined || matches.files.length === matches.total
    ? ""
    : trans(
        "The best %s of %s files. Type more of a name to find the others.",
        matches.files.length,
        matches.total,
      );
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

// The definitions that the references views search, as they are when a view opens.
const referenceDefinitions = ref<ListedDefinition[]>([]);

/** Loads the definitions of the workspaces; a failure surfaces its own toast and returns false. */
async function loadReferenceDefinitions(): Promise<boolean> {
  const outcome = await runRecoverably(
    async () =>
      await languageClient.referenceDefinitions(documentTreeStore.lastLeafActiveFile?.path),
    trans("Loading workspace references"),
  );
  if (outcome.status === "failed") {
    return false;
  }
  referenceDefinitions.value = outcome.value;
  return true;
}

async function referenceOccurrences(key: string): Promise<ReferenceOccurrence[]> {
  return await languageClient.referenceOccurrences(key);
}

/** Opens the launcher on a view: the root, a dynamic group, or the references search for a relayed request. */
async function open(view: LauncherView): Promise<void> {
  await show(openLauncherAt(view));
}

/** Fetches the data of a view, where it has some of its own. */
function loaderOf(view: LauncherView): (() => Promise<boolean>) | undefined {
  switch (view.kind) {
    case "root":
      return loadJustfileCommands;
    case "browse-content":
      return loadReferenceDefinitions;
    case "references":
      // A view for one key asks for the references to that key itself.
      return view.request === null ? loadReferenceDefinitions : undefined;
    case "dynamic-group":
      return dynamicGroupLoaders[view.id];
    case "menu-group":
    case "just-arguments":
      return undefined;
  }
}

/**
 * Shows a view at once, so that its box takes each key from here on, and
 * then fetches its data. Without the data the view closes again.
 */
async function show(next: LauncherState): Promise<void> {
  state.value = next;
  holdKeys(() => keyboardIn(() => document.querySelector("[data-command-launcher] input"))).catch(
    (err) => reportError(err),
  );
  const view = next.open ? next.view : undefined;
  const load = view === undefined ? undefined : loaderOf(view);
  if (load === undefined) {
    return;
  }
  loadingView.value = view;
  let loaded = false;
  try {
    loaded = await load();
  } finally {
    if (loadingView.value === view) {
      loadingView.value = undefined;
    }
    if (!loaded && state.value.open && state.value.view === view) {
      back();
    }
  }
}

function close(): void {
  state.value = closeLauncher();
  // reka-ui gives the keyboard back in a task after the dialog is gone
  // (FocusScope): the keys until then are for the place that gets it.
  holdKeys(async () => {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }).catch((err) => reportError(err));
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
    case "dynamic-group":
      await show(drillInto(state.value, dynamicGroupView(row.id)));
      return;
    case "menu-leaf":
      close();
      await clickMenuItem(row.id);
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
      await changeDocuments(() =>
        ipcRenderer.invoke("application", {
          command: "open-preferences",
          payload: {
            group: row.group,
            fieldsetTitle: row.fieldsetTitle,
            model: row.model,
          },
        }),
      );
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

  .launcher-notice {
    padding: 8px 16px;
    color: var(--chrome-text-muted);
    font-size: var(--chrome-section-font-size);
  }

  .launcher-empty {
    padding: 18px 16px;
    color: var(--chrome-text-muted);
    text-align: center;
  }
}
</style>
