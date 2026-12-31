/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The editor commands by their typed name
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One table of the editor commands, keyed by the names that
 *                  the Insert and Format menus send. The editor runs a menu
 *                  command through it, and a context menu of the editor runs
 *                  the same command on its own view (#202).
 *
 * END HEADER
 */

import { type EditorView } from "@codemirror/view";
import type { EditorCommandId } from "@common/commands/command-registry";
import type { EditorCommandName } from "@dts/common/shortcut-names";
import { toggleProblemsPanel } from "../diagnostics/problems-panel";
import { createReferenceLabel } from "../plugins/create-reference-label";
import { toggleReadability } from "../renderers/readability";
import {
  applyBlockquote,
  applyBulletList,
  applyCode,
  applyH1,
  applyH2,
  applyH3,
  applyH4,
  applyH5,
  applyH6,
  applyOrderedList,
  applyStrikethrough,
} from "./markdown";
import { runRegisteredEditorCommand } from "./registered-commands";

/** A command that has a key is the one that the key runs. */
const registered = (id: EditorCommandId) => (view: EditorView) =>
  runRegisteredEditorCommand(id, view);

const EDITOR_COMMANDS: Record<EditorCommandName, (view: EditorView) => boolean> = {
  markdownComment: registered("md-comment"),
  markdownLink: registered("md-insert-link"),
  markdownImage: registered("md-insert-image"),
  insertFootnote: registered("md-insert-footnote"),
  markdownMakeTaskList: registered("md-task-list"),
  createReferenceLabel,
  markdownBold: registered("md-bold"),
  markdownItalic: registered("md-italic"),
  markdownCode: applyCode,
  markdownStrikethrough: applyStrikethrough,
  markdownHeading1: applyH1,
  markdownHeading2: applyH2,
  markdownHeading3: applyH3,
  markdownHeading4: applyH4,
  markdownHeading5: applyH5,
  markdownHeading6: applyH6,
  markdownBlockquote: applyBlockquote,
  markdownBulletList: applyBulletList,
  markdownOrderedList: applyOrderedList,
  toggleReadabilityMode: toggleReadability,
  toggleLintPanel: toggleProblemsPanel,
  nextProblem: registered("nav-next-problem"),
  previousProblem: registered("nav-previous-problem"),
  followLink: registered("nav-follow-link"),
};

/** Runs the editor command `name` on `view`. */
export function runEditorCommand(view: EditorView, name: EditorCommandName): boolean {
  return EDITOR_COMMANDS[name](view);
}
