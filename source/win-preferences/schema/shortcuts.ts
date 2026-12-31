/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Shortcuts Preferences Schema
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Generates the shortcut tab from the command registry.
 *
 * END HEADER
 */

import {
  type CommandGroup,
  type CommandRegistration,
  commandRegistry,
  getCommandConflicts,
  getConfiguredShortcut,
  type ShortcutConfig,
} from "@common/commands/command-registry";
import { trans } from "@common/i18n-renderer";
import type { PreferenceNavigationTarget } from "@dts/common/preferences";
import type { ConfigOptions } from "source/app/service-providers/config/get-config-template.js";
import { PreferencesGroups } from "./_preferences-groups";
import { type PreferencesFieldset } from "./types";

function groupTitle(group: CommandGroup): string {
  return trans("%s Shortcuts", group);
}

/**
 * What the search of the shortcut table finds the destination of a launcher row
 * with: the id of the command, or the name of the group of commands.
 */
export function shortcutSearchOf(target: PreferenceNavigationTarget): string {
  const command = commandRegistry
    .bindable()
    .find((candidate) => shortcutModel(candidate) === target.model);
  if (command !== undefined) {
    return command.id;
  }
  return (
    commandRegistry
      .bindable()
      .find((candidate) => groupTitle(candidate.group) === target.fieldsetTitle)?.group ?? ""
  );
}

/** The path of the setting that holds the key of a command. */
export function shortcutModel(command: Pick<CommandRegistration, "id" | "scope">): string {
  return `shortcuts.${command.scope === "editor" ? "editor" : "ui"}.${command.id}`;
}

export function getShortcutFields(config: Pick<ConfigOptions, "shortcuts">): PreferencesFieldset[] {
  const shortcuts: ShortcutConfig = config.shortcuts;
  const commands = commandRegistry.bindable();
  const groups = [...new Set(commands.map((command) => command.group))];
  return groups.map((group) => ({
    title: groupTitle(group),
    infoString: trans("Customize keyboard shortcuts for %s commands.", group.toLowerCase()),
    group: PreferencesGroups.Shortcuts,
    help: undefined,
    fields: commands
      .filter((command) => command.group === group)
      .map((command) => ({
        type: "shortcut" as const,
        label: trans(command.label),
        model: shortcutModel(command),
        defaultShortcut: getConfiguredShortcut(command.id, { editor: {}, ui: {} }),
        conflicts: getCommandConflicts(command.id, shortcuts).map((id) => {
          const conflict = commandRegistry.get(id);
          return conflict === undefined ? id : trans(conflict.label);
        }),
      })),
  }));
}
