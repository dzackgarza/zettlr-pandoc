/**
 * Whether the selected completion takes the key that accepts it.
 *
 * In a table, Tab and Enter move to another cell (#278). A list that opened by
 * itself for a word must not take them. This is the setting
 * `editor.suggest.selectionMode: "whenTriggerCharacter"` of VS Code: a completion
 * has the focus when the author asked for the list, when a character such as `@`
 * or `\` opened it, or when the author moved in it. Elsewhere the first
 * completion always has the focus, as with CodeMirror's `selectOnOpen`.
 *
 * The settings `autocompleteWithEnter` and `autocompleteWithTab` are about the
 * completion that the list selects by itself. One that the author moved to with a
 * cursor key is inserted by Enter whatever they say, as in Vim (`popupmenu-keys`).
 */

import {
  acceptCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
  completionStatus,
  moveCompletionSelection,
  selectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import type { PresentedCompletion } from "./completion-presentation";

/** The name of an environment that the author types, where no other word can stand. */
const ENVIRONMENT_NAME = /\\(?:begin|end)\{[A-Za-z@*]*$/u;

/**
 * A source that completes words. It marks its completions of a word, because
 * their name does not tell: a snippet for a theorem and a TeX command that the
 * author begins with a backslash can both be of LaTeX.
 */
export function wordSource(source: CompletionSource): CompletionSource {
  const mark = (
    ctx: CompletionContext,
    result: CompletionResult | null,
  ): CompletionResult | null => {
    if (result === null || !/^[\p{L}\p{N}]/u.test(ctx.state.sliceDoc(result.from, ctx.pos))) {
      return result;
    }
    const { update } = result;
    return {
      ...result,
      options: result.options.map(
        (option): PresentedCompletion => ({ ...option, completesWord: true }),
      ),
      // The next letter can make the list anew.
      update: update && ((current, from, to, next) => mark(next, update(current, from, to, next))),
    };
  };
  return (ctx) => {
    if (ctx.matchBefore(ENVIRONMENT_NAME) !== null) {
      return null;
    }
    const result = source(ctx);
    return result instanceof Promise ? result.then((found) => mark(ctx, found)) : mark(ctx, result);
  };
}

const askForCompletion = StateEffect.define<null>();
const moveToSelected = StateEffect.define<null>();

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
    if (tr.effects.some((effect) => effect.is(moveToSelected))) {
      return { ...value, movedTo: selectedCompletion(tr.state) };
    }
    return completionStatus(tr.state) === null ? NONE : value;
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

/** Whether the author moved to the selected completion. */
function choseCompletion(state: EditorState): boolean {
  const selected = selectedCompletion(state);
  return selected !== null && state.field(completionAttention).movedTo === selected;
}

export function hasFocusedCompletion(state: EditorState): boolean {
  const selected = selectedCompletion(state);
  if (selected === null) {
    return false;
  }
  if (!isInTable(state)) {
    return true;
  }
  return (
    choseCompletion(state) ||
    state.field(completionAttention).asked ||
    (selected as PresentedCompletion).completesWord !== true
  );
}

/**
 * Accepts the selected completion if the author moved to it, or if it has the
 * focus and the setting of the key lets it accept one.
 */
export function acceptFocusedCompletion(view: EditorView, isEnabled: boolean): boolean {
  return (
    (choseCompletion(view.state) || (isEnabled && hasFocusedCompletion(view.state))) &&
    acceptCompletion(view)
  );
}

/** Moves in the open list. From a list without the focus, down goes to its first entry. */
export function moveInCompletions(forward: boolean, by?: "page"): Command {
  const move = moveCompletionSelection(forward, by);
  return (view) => {
    const entersList =
      forward && selectedCompletion(view.state) !== null && !hasFocusedCompletion(view.state);
    if (!entersList && !move(view)) {
      return false;
    }
    view.dispatch({ effects: moveToSelected.of(null) });
    return true;
  };
}

/** Opens the list of completions because the author asks for it. */
export const askForCompletions: Command = (view) => {
  view.dispatch({ effects: askForCompletion.of(null) });
  return startCompletion(view);
};
