/**
 * The reference-authoring capabilities that the in-app Pandoc quick help
 * documents.
 */

import {
  type CommandId,
  commandRegistry,
  getConfiguredShortcut,
  type ShortcutConfig,
} from "@common/commands/command-registry";

/**
 * One reference-authoring capability documented by the in-app quick help
 * (issue #1 Phase 8, workstream 3): what the editor DOES with authored
 * references, complementing the syntax examples above.
 */
export interface ReferenceAuthoringTopic {
  /** The stable topic identity the help surface keys its rows on */
  kind: string;
  /** The short user-facing capability name */
  title: string;
  /** The one-line user-facing description */
  detail: string;
  /**
   * The affordance that invokes it: a syntax token or a gesture, or the
   * registered command whose configured key invokes it (#202).
   */
  syntax: string | { command: CommandId };
}

/**
 * The affordance of a topic as the help shows it: the syntax token, or the
 * key that the configuration gives the command. A command without a key is
 * named by its label, which the command launcher lists.
 */
export function referenceTopicSyntax(
  topic: ReferenceAuthoringTopic,
  shortcuts: ShortcutConfig,
): string {
  if (typeof topic.syntax === "string") {
    return topic.syntax;
  }
  const command = commandRegistry.get(topic.syntax.command);
  if (command === undefined) {
    throw new Error(`No command is registered with id "${topic.syntax.command}".`);
  }
  return getConfiguredShortcut(command.id, shortcuts) ?? command.label;
}

/**
 * The reference-authoring capabilities the quick help documents: combined
 * @ completion, hover target previews, the definition search of the command
 * launcher, Mod-Click navigation with per-pane Back/Forward history,
 * workspace rename, and Project-membership warnings.
 */
export const PANDOC_REFERENCE_AUTHORING_TOPICS: readonly ReferenceAuthoringTopic[] = [
  {
    kind: "completion",
    title: "Autocomplete",
    detail: "Typing @ suggests bibliography entries and reference IDs together.",
    syntax: "@",
  },
  {
    kind: "hover-preview",
    title: "Preview targets",
    detail: "Hover a reference to preview the text it points to.",
    syntax: "Hover",
  },
  {
    kind: "definition-search",
    title: "Find reference targets",
    detail: "Search reference targets and jump to the selected one.",
    syntax: { command: "open-command-launcher" },
  },
  {
    kind: "navigation",
    title: "Follow references",
    detail:
      "Jumps to the definition of the clicked reference; Back/Forward restores your previous location.",
    syntax: "Mod-Click",
  },
  {
    kind: "rename",
    title: "Rename references",
    detail: "Editing a reference ID can rename every use of it across the workspace.",
    syntax: "Edit #key",
  },
  {
    kind: "project-warnings",
    title: "Project export warnings",
    detail: "References to files outside the current Project are flagged before export.",
    syntax: "⚠ Project",
  },
];
