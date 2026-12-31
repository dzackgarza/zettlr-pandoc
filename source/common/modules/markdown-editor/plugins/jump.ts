/**
 * How a command goes to another place of a document (#298). The caret goes to
 * the place and selects nothing, because the next letter replaces a selected
 * text. As VS Code does for a definition (`goToCommands.ts`: the start of the
 * target, and `symbolHighlight` for 350 ms), the target has the color of a
 * search match for a moment. In Vim too, a jump, an entry of the quickfix list
 * and a match put the cursor at their start.
 */

import { gotoLine } from "@codemirror/search";
import {
  Annotation,
  Facet,
  type StateCommand,
  StateEffect,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import {
  type Command,
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import type { EditorDocument } from "./editor-document";

const markTarget = StateEffect.define<SourceRange | null>();

// The search plugin has the look of cm-selectionMatch.
const targetMark = Decoration.mark({ class: "cm-selectionMatch" });

/** The mark belongs to the view: another document in the view starts without. */
export const jumpTarget = ViewPlugin.fromClass(
  class {
    target: DecorationSet = Decoration.none;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(private readonly view: EditorView) {}

    update({ changes, transactions }: ViewUpdate): void {
      this.target = this.target.map(changes);
      for (const effect of transactions.flatMap((tr) => tr.effects)) {
        if (!effect.is(markTarget)) {
          continue;
        }
        clearTimeout(this.timer);
        const range = effect.value;
        if (range === null || range.from === range.to) {
          this.target = Decoration.none;
        } else {
          this.target = Decoration.set(targetMark.range(range.from, range.to));
          this.timer = setTimeout(() => this.view.dispatch({ effects: markTarget.of(null) }), 350);
        }
      }
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
  { decorations: ({ target }) => target },
);

/** A transaction that takes the author to another place: Back returns from it. */
export const jumps = Annotation.define<true>();

/**
 * Gets the view before a jump, with the place that the author leaves, and
 * returns what to do with that place after the jump.
 */
export const leavesPlace = Facet.define<(view: EditorView) => () => void>();

/**
 * Whether a transaction is a jump: one of the application, or a step to a
 * match (`n` of Vim is a jump too).
 */
function isJump(transaction: Transaction): boolean {
  if (transaction.selection === undefined || transaction.docChanged) {
    return false;
  }
  return (
    transaction.annotation(jumps) === true ||
    (transaction.isUserEvent("select.search") && !transaction.isUserEvent("select.search.matches"))
  );
}

/** Applies transactions to a view (`EditorViewConfig`), and keeps the place that a jump leaves. */
export function dispatchTransactions(transactions: readonly Transaction[], view: EditorView): void {
  const left = transactions.some((transaction) => isJump(transaction))
    ? view.state.facet(leavesPlace).map((leave) => leave(view))
    : [];
  view.update(transactions);
  for (const keep of left) {
    keep();
  }
}

/** The command of CodeMirror as a jump, as `gg` and `G` are in Vim. */
export function jumping(command: StateCommand): StateCommand {
  return ({ state, dispatch }) =>
    command({
      state,
      dispatch: ({ newSelection }) => {
        dispatch(
          state.update({
            selection: newSelection,
            scrollIntoView: true,
            userEvent: "select",
            annotations: jumps.of(true),
          }),
        );
      },
    });
}

/**
 * "Go to line" of CodeMirror as a jump. Its dialog closes before its
 * transaction moves the caret, and that transaction has no name, so the command
 * gets a view that names it.
 */
export const goToLine: Command = (view) => {
  const named: EditorView = Object.create(view, {
    dispatch: {
      value: (spec: TransactionSpec) => {
        view.dispatch(
          spec.selection === undefined ? spec : { ...spec, annotations: jumps.of(true) },
        );
      },
    },
  });
  return gotoLine(named);
};

/** Goes to a range: the caret at `caret`, and no text selected. */
export function jumpTo(
  document: Pick<EditorDocument, "dispatch">,
  { from, to }: SourceRange,
  caret = from,
  ...effects: Array<StateEffect<unknown>>
): void {
  document.dispatch({
    selection: { anchor: caret },
    effects: [
      markTarget.of({ from, to }),
      EditorView.scrollIntoView(caret, { y: "center" }),
      ...effects,
    ],
    userEvent: "select",
    annotations: jumps.of(true),
  });
}
