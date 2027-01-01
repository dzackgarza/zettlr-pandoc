/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Undo steps of Vim
 * CVM-Role:        Extension
 * License:         GNU GPL v3
 *
 * Description:     In Vim one undo takes back one command, and all that was
 *                  typed in Insert mode belongs to the command that started it.
 *                  As in Vim, a move of the cursor in Insert mode starts a new
 *                  step.
 *
 * END HEADER
 */

import { type Extension, Transaction } from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type CodeMirror, getCM } from "@replit/codemirror-vim";
import { undoStep } from "../util/undo-history";

class VimUndoSteps {
  private readonly cm: CodeMirror;
  /** Whether an edit has started the step that Insert mode continues. */
  private isOpen = false;

  constructor(view: EditorView) {
    const cm = getCM(view);
    if (cm === null) {
      throw new Error("The undo steps of Vim need the Vim extension before them");
    }
    this.cm = cm;
    cm.on("inputEvent", this.onInput);
  }

  /** A key in Normal or Visual mode is a command, or a part of one. */
  private readonly onInput = (event: { type: string }): void => {
    if (event.type === "handleKey" && this.cm.state.vim?.insertMode === false) {
      this.isOpen = false;
    }
  };

  /** The step of an edit that the editor makes now. */
  step(): "same" | "new" | undefined {
    if (this.cm.state.vim?.insertMode === true) {
      return this.isOpen ? "same" : "new";
    }
    return this.cm.curOp?.isVimOp === true ? "new" : undefined;
  }

  update({ transactions }: ViewUpdate): void {
    for (const tr of transactions) {
      if (tr.isUserEvent("undo") || tr.isUserEvent("redo")) {
        this.isOpen = false;
      } else if (tr.docChanged) {
        this.isOpen ||= tr.annotation(Transaction.addToHistory) !== false;
      } else if (tr.selection !== undefined && this.cm.curOp?.isVimOp !== true) {
        this.isOpen = false;
      }
    }
  }

  destroy(): void {
    this.cm.off("inputEvent", this.onInput);
  }
}

/** Lets the undo history of an editor take the steps of its Vim. */
export function vimUndoSteps(): Extension {
  let current: VimUndoSteps | undefined;
  return [
    ViewPlugin.define((view) => {
      const steps = new VimUndoSteps(view);
      current = steps;
      return {
        update: (update) => steps.update(update),
        destroy: () => {
          steps.destroy();
          current = current === steps ? undefined : current;
        },
      };
    }),
    undoStep.of(() => current?.step()),
  ];
}
