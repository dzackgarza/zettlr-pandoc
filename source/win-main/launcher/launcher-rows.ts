/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Launcher rows
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The pure half of the command launcher's list: how the
 *                  serialised application menu becomes rows, how a query
 *                  ranks them, and the four dynamic groups whose rows come
 *                  from renderer stores and providers. No framework, no IPC.
 *
 * END HEADER
 */

import {
  type CommandRegistration,
  commandForMenuItem,
  commandRegistry,
  type EditorCommandId,
  getConfiguredShortcut,
  type ShortcutConfig,
} from "@common/commands/command-registry";
import { trans } from "@common/i18n-renderer";
import type { DocumentLabel } from "@common/util/document-title";
import { FileSearch, type SearchedFile } from "@common/util/file-search";
import { cmShortcutToElectron } from "@common/util/shortcuts";
import type { JustRecipeCommand, JustRecipeParameter } from "@dts/common/justfile-commands";
import type { PreferencesGroups } from "@dts/common/preferences";
import type { SerializedMenuItem, SerializedSubmenu } from "@dts/common/serialized-menu";
// NOTE: fzf is ESM-only; this must remain a real ESM import (see
// util/reference-search.ts and the webpack alias that serves the ES build).
import {
  innermostRoot,
  pathBasename,
  relativePath,
} from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { ExportItem } from "@providers/commands/exporter/export-items";
import { byLengthAsc, Fzf } from "fzf";
import type { PreferenceIndexEntry } from "source/win-preferences/schema";

/** A group's address from the root: one key per nesting level. */
export type GroupPath = readonly string[];

export type DynamicGroupId =
  | "go-to-file"
  | "recent-opened"
  | "recent-edited"
  | "go-to-heading"
  | "search-references"
  | "browse-content"
  | "preferences"
  | "justfile"
  | "export";

export interface MenuLeafRow {
  kind: "menu-leaf";
  /** The application-menu item id: the command identity. */
  id: string;
  label: string;
  accelerator?: string;
  enabled: boolean;
  checked?: boolean;
  /** The labels of the groups above this leaf, root first. */
  breadcrumb: readonly string[];
}

export interface MenuGroupRow {
  kind: "menu-group";
  path: GroupPath;
  label: string;
  enabled: boolean;
  breadcrumb: readonly string[];
}

export interface DynamicGroupRow {
  kind: "dynamic-group";
  id: DynamicGroupId;
  label: string;
}

export interface RegisteredCommandRow {
  kind: "registered-command";
  id: EditorCommandId;
  label: string;
  accelerator?: string;
  breadcrumb: readonly string[];
}

/**
 * The commands of the editor that no item of the menu runs, such as folding and
 * the text transformations. The rows of the menu give the others.
 */
export function registeredCommandsOutsideMenu(
  commands: ReadonlyArray<CommandRegistration<EditorCommandId>>,
  menuRows: readonly MenuLeafRow[],
  shortcuts: ShortcutConfig,
): RegisteredCommandRow[] {
  const inMenu = new Set<string | undefined>(menuRows.map((row) => commandForMenuItem(row.id)));
  return commands
    .filter((command) => !inMenu.has(command.id))
    .map((command) => ({
      kind: "registered-command",
      id: command.id,
      label: trans(command.label),
      accelerator: cmShortcutToElectron(getConfiguredShortcut(command.id, shortcuts)),
      breadcrumb: [trans(command.group)],
    }));
}

export interface FileRow {
  kind: "file";
  path: string;
  /** The file name, with its extension. */
  label: string;
  /** The author looks for a file by its name, so the name comes first and the title is the addition. */
  documentLabel: DocumentLabel;
  /** The directory of the file, relative to the workspace root that holds it; absolute outside every root. */
  directory: string;
}

/** The path of a file from the innermost workspace root that holds it; absolute outside every root. */
export function pathFromRoot(filePath: string, rootPaths: readonly string[]): string {
  const root = innermostRoot(filePath, rootPaths);
  return root === undefined ? filePath : relativePath(root, filePath);
}

/** The part of a shown path before the file name. */
function directoryOf(shownPath: string, name: string): string {
  return shownPath.slice(0, -name.length).replace(/[/\\]$/u, "");
}

/**
 * The directory of a file for a list that shows many documents, as the
 * description of a resource in Visual Studio Code: files of one name are told
 * apart by it. Empty for a file in a root, and absolute outside every root.
 */
export function fileDirectory(filePath: string, rootPaths: readonly string[]): string {
  return directoryOf(pathFromRoot(filePath, rootPaths), pathBasename(filePath));
}

export function fileRow({ path, name, shownPath, title }: SearchedFile): FileRow {
  return {
    kind: "file",
    path,
    label: name,
    documentLabel: { name, addition: title === "" ? undefined : title, fileNameIs: "name" },
    directory: directoryOf(shownPath, name),
  };
}

/** The recently used files that a query matches, newest first without one. */
export function recentFileRows(files: readonly SearchedFile[], query: string): FileRow[] {
  return new FileSearch(files).find({ query, recent: [] }).map(fileRow);
}

export interface HeadingRow {
  kind: "heading";
  line: number;
  level: number;
  label: string;
}

/** One export item that can run on the active document. */
export interface ExportItemRow {
  kind: "export-item";
  item: ExportItem;
  label: string;
  /**
   * What the item runs with the current settings, one entry for each fact
   * (`describeResolvedExport`): the filter chain, the template, the math,
   * each stage.
   */
  facts: readonly string[];
}

export interface JustRecipeRow extends JustRecipeCommand {
  kind: "just-recipe";
  repoRoot: string;
  repoLabel: string;
  label: string;
  breadcrumb: readonly string[];
}

/**
 * A repository of an open workspace whose recipes Just did not list: a
 * justfile that does not parse, or a `just` or `git` that cannot run. The
 * row names the cause; it runs nothing.
 */
export interface JustUnlistedRow {
  kind: "just-unlisted";
  repoRoot: string;
  repoLabel: string;
  cause: string;
  label: string;
}

/** One destination in the Preferences form schema. */
export interface PreferenceRow {
  kind: "preference";
  group: PreferencesGroups;
  fieldsetTitle: string;
  model?: string;
  label: string;
  /** Preferences group and fieldset, shown before the row label. */
  breadcrumb: readonly string[];
  /** Schema-derived option labels/model names/help text used only for search. */
  aliases: readonly string[];
}

export function preferenceRow(entry: PreferenceIndexEntry): PreferenceRow {
  return {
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
  };
}

export type LauncherRow =
  | MenuLeafRow
  | MenuGroupRow
  | DynamicGroupRow
  | RegisteredCommandRow
  | FileRow
  | HeadingRow
  | ExportItemRow
  | JustRecipeRow
  | JustUnlistedRow
  | PreferenceRow;

/** The rows that the launcher ranks itself; a FileSearch ranks the files. */
export type RankedRow = Exclude<LauncherRow, FileRow>;

/** What the launcher asks the window to export the active document with. */
export interface ExportRequest {
  /** The identity of the export item */
  item: string;
}

function parameterLabel(parameter: JustRecipeParameter): string {
  const option =
    parameter.long !== null
      ? `--${parameter.long}`
      : parameter.short !== null
        ? `-${parameter.short}`
        : null;
  const isSwitch = parameter.flag || parameter.hasValue;
  const operand = parameter.kind === "singular" ? `<${parameter.name}>` : `<${parameter.name}>…`;
  const value = option === null ? operand : isSwitch ? option : `${option} ${operand}`;
  const optional = parameter.flag || parameter.hasDefault || parameter.kind === "star";
  return optional ? `[${value}]` : value;
}

/** Recipe name plus the argument signature the launcher can ask Just to run. */
export function justRecipeLabel(recipe: JustRecipeCommand): string {
  if (recipe.parameters.length === 0) {
    return recipe.name;
  }
  return `${recipe.name} ${recipe.parameters.map(parameterLabel).join(" ")}`;
}

/**
 * A group's key in a path: its id, or a label-derived key when the template
 * gave the submenu no id ("New file…" is one).
 */
export function groupKey(item: SerializedSubmenu): string {
  return item.id === undefined ? `label:${item.label}` : item.id;
}

/** A row's identity, stable across re-renders: what the list keys and selects by. */
export function rowKey(row: LauncherRow): string {
  switch (row.kind) {
    case "menu-leaf":
      return `menu-leaf:${row.id}`;
    case "menu-group":
      return `menu-group:${row.path.join("/")}`;
    case "dynamic-group":
      return `dynamic-group:${row.id}`;
    case "registered-command":
      return `registered-command:${row.id}`;
    case "file":
      return `file:${row.path}`;
    case "heading":
      return `heading:${row.line}`;
    case "export-item":
      return `export-item:${row.item.id}`;
    case "just-recipe":
      return `just-recipe:${row.repoRoot}:${row.name}`;
    case "just-unlisted":
      return `just-unlisted:${row.repoRoot}`;
    case "preference":
      // JSON keeps a fieldset row without a model distinct from every model.
      return `preference:${JSON.stringify([row.group, row.fieldsetTitle, row.model, row.label])}`;
  }
}

/** Resolves a group path against the menu; undefined when no such group. */
export function resolveGroup(
  menu: readonly SerializedMenuItem[],
  path: GroupPath,
): SerializedSubmenu | undefined {
  let items: readonly SerializedMenuItem[] = menu;
  let group: SerializedSubmenu | undefined;
  for (const key of path) {
    group = items.find(
      (item): item is SerializedSubmenu => item.type === "submenu" && groupKey(item) === key,
    );
    if (group === undefined) {
      return undefined;
    }
    items = group.submenu;
  }
  return group;
}

function itemsToRows(
  items: readonly SerializedMenuItem[],
  path: GroupPath,
  breadcrumb: readonly string[],
): Array<MenuLeafRow | MenuGroupRow> {
  const rows: Array<MenuLeafRow | MenuGroupRow> = [];
  for (const item of items) {
    if (item.type === "separator") {
      continue;
    }
    if (item.type === "submenu") {
      rows.push({
        kind: "menu-group",
        path: [...path, groupKey(item)],
        label: item.label,
        enabled: item.enabled,
        breadcrumb,
      });
      continue;
    }
    if (item.id === undefined) {
      throw new Error(
        `The application menu carries an executable item the launcher cannot address: ${item.label} ` +
          `under ${[...path].join(" › ")}. click-menu-item needs the id, so the item would be listed and ` +
          "do nothing, or be left out of the list without saying so. Give it an id where the menu is built " +
          "(source/app/service-providers/menu/menu.win32.ts on Linux and Windows, menu.darwin.ts on macOS).",
      );
    }
    rows.push({
      kind: "menu-leaf",
      id: item.id,
      label: item.label,
      accelerator: item.accelerator,
      enabled: item.enabled,
      checked: item.type === "normal" ? undefined : item.checked,
      breadcrumb,
    });
  }
  return rows;
}

/**
 * The rows of one menu group (the root when the path is empty): its groups
 * and leaves in menu order, separators dropped.
 */
export function menuGroupRows(
  menu: readonly SerializedMenuItem[],
  path: GroupPath,
): Array<MenuLeafRow | MenuGroupRow> {
  if (path.length === 0) {
    return itemsToRows(menu, [], []);
  }
  const group = resolveGroup(menu, path);
  if (group === undefined) {
    throw new Error(
      `The launcher is showing a menu group that the menu does not carry: ${[...path].join(" › ")}. ` +
        `The menu's top level is ${menu.map((item) => (item.type === "submenu" ? groupKey(item) : item.type)).join(", ")}. ` +
        "A view holds a path taken from a row of this same menu, so this is a defect in the navigation state " +
        "(source/win-main/launcher/launcher-state.ts), not a group with nothing in it.",
    );
  }
  return itemsToRows(group.submenu, path, breadcrumbOf(menu, path));
}

/** The labels along a group path, root first. */
export function breadcrumbOf(menu: readonly SerializedMenuItem[], path: GroupPath): string[] {
  const labels: string[] = [];
  let items: readonly SerializedMenuItem[] = menu;
  for (const key of path) {
    const group = items.find(
      (item): item is SerializedSubmenu => item.type === "submenu" && groupKey(item) === key,
    );
    if (group === undefined) {
      return labels;
    }
    labels.push(group.label);
    items = group.submenu;
  }
  return labels;
}

/** Every leaf of the menu with its breadcrumb, in menu order. */
export function allMenuLeafRows(menu: readonly SerializedMenuItem[]): MenuLeafRow[] {
  const rows: MenuLeafRow[] = [];
  const walk = (
    items: readonly SerializedMenuItem[],
    path: GroupPath,
    breadcrumb: readonly string[],
  ): void => {
    for (const row of itemsToRows(items, path, breadcrumb)) {
      if (row.kind === "menu-leaf") {
        rows.push(row);
        continue;
      }
      const group = resolveGroup(menu, row.path);
      if (group === undefined) {
        throw new Error(
          `A submenu row of this menu does not resolve back to its submenu: ${[...row.path].join(" › ")}. ` +
            "The row was built from the menu being walked, so the group key (groupKey in this file) does not " +
            "address it uniquely; fix the key rather than leaving that submenu out of the flattened list.",
        );
      }
      walk(group.submenu, row.path, [...breadcrumb, group.label]);
    }
  };
  walk(menu, [], []);
  return rows;
}

/**
 * Ranks rows against a query with fzf over the row label: descending score,
 * ties in the incoming order. The empty query keeps every row in order.
 */
export function rankRows(rows: readonly RankedRow[], query: string): RankedRow[] {
  if (query === "") {
    return [...rows];
  }
  // As fzf itself: of two equal matches the shorter text comes first, so the row
  // that is named so stands before a group of settings that contains the name.
  const fzf = new Fzf(rows, { selector: launcherRowSearchText, tiebreakers: [byLengthAsc] });
  return fzf.find(query).map((result) => result.item);
}

/** Search the semantic path of a row, not only its final visible label. */
export function launcherRowSearchText(row: RankedRow): string {
  switch (row.kind) {
    case "menu-leaf": {
      // The item can have another name than its command: "Find…" is "Find in file".
      const command = commandForMenuItem(row.id);
      const name = command === undefined ? undefined : commandRegistry.get(command)?.label;
      return [
        ...row.breadcrumb,
        row.label,
        ...(name === undefined || trans(name) === row.label ? [] : [trans(name)]),
      ].join(" ");
    }
    case "menu-group":
    case "just-recipe":
    case "registered-command":
      return [...row.breadcrumb, row.label].join(" ");
    case "preference":
      return ["Preferences", ...row.breadcrumb, row.label, ...row.aliases].join(" ");
    case "just-unlisted":
      return [row.label, row.cause].join(" ");
    case "heading":
    case "dynamic-group":
    case "export-item":
      return row.label;
  }
}
