/**
 * Whether the selected completion takes the key that accepts it.
 *
 * In a table, Tab and Enter move to another cell (#278). A list that opened by
 * itself for a word must not take them. This is the setting
 * `editor.suggest.selectionMode: "whenTriggerCharacter"` of VS Code: a completion
 * has the focus when the author asked for the list, when a character such as `@`
 * or `\` opened it, or when the author moved in it. Elsewhere the first
 * completion always has the focus, as with CodeMirror's `selectOnOpen`.
 */

import {
  acceptCompletion,
  type Completion,
  completionStatus,
  moveCompletionSelection,
  selectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { type CompletionSourceName, completionSourceOf } from "./completion-presentation";

/** The sources whose lists open for the letters of a word. */
const WORD_SOURCES = new Set<CompletionSourceName | undefined>(["Buffer", "Dictionary", "Prose"]);

const askForCompletion = StateEffect.define<null>();
const moveToFirst = StateEffect.define<null>();

interface Attention {
  /** The author asked for the open list. */
  asked: boolean;
  /** The completion that the author moved to. */
  movedTo: Completion | null;
}

const NONE: Attention = { asked: false, movedTo: null };

export const completionAttention = StateField.define<Attention>({
  create: () => NONE,
  update(value, tr) {
    if (tr.effects.some((effect) => effect.is(askForCompletion))) {
      return { asked: true, movedTo: null };
    }
    if (tr.effects.some((effect) => effect.is(moveToFirst))) {
      return { ...value, movedTo: selectedCompletion(tr.state) };
    }
    if (completionStatus(tr.state) === null) {
      return NONE;
    }
    const before = selectedCompletion(tr.startState);
    const now = selectedCompletion(tr.state);
    return !tr.docChanged && before !== null && now !== null && now !== before
      ? { ...value, movedTo: now }
      : value;
  },
});

/** Whether the main selection starts in a table. */
export function isInTable(state: EditorState): boolean {
  const { from } = state.selection.main;
  for (const side of [-1, 1] as const) {
    let node = syntaxTree(state).resolveInner(from, side);
    while (node.name !== "Table" && node.parent !== null) {
      node = node.parent;
    }
    if (node.name === "Table") {
      return true;
    }
  }
  return false;
}

export function hasFocusedCompletion(state: EditorState): boolean {
  const selected = selectedCompletion(state);
  if (selected === null) {
    return false;
  }
  if (!isInTable(state)) {
    return true;
  }
  const { asked, movedTo } = state.field(completionAttention);
  return asked || movedTo === selected || !WORD_SOURCES.has(completionSourceOf(selected));
}

/** Accepts the selected completion if it has the focus. */
export const acceptFocusedCompletion: Command = (view) =>
  hasFocusedCompletion(view.state) && acceptCompletion(view);

/** Moves in the open list. From a list without the focus, down goes to its first entry. */
export function moveInCompletions(forward: boolean, by?: "page"): Command {
  const move = moveCompletionSelection(forward, by);
  return (view) => {
    if (forward && selectedCompletion(view.state) !== null && !hasFocusedCompletion(view.state)) {
      view.dispatch({ effects: moveToFirst.of(null) });
      return true;
    }
    return move(view);
  };
}

/** Opens the list of completions because the author asks for it. */
export const askForCompletions: Command = (view) => {
  view.dispatch({ effects: askForCompletion.of(null) });
  return startCompletion(view);
};
