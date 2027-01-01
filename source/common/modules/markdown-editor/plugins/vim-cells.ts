/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Vim in tables
 * CVM-Role:        Extension
 * License:         GNU GPL v3
 *
 * Description:     In Vim the rows of a table are lines of the text like all
 *                  others, so the Vim of the document also has the keys that the
 *                  author presses in a cell of a drawn table (#315). Outside of
 *                  Insert mode the document keeps the keyboard, and in Insert
 *                  mode the editor of the cell offers each key to Vim first.
 *
 * END HEADER
 */

import { EditorSelection, type Extension } from "@codemirror/state";
import { type EditorView, ViewPlugin } from "@codemirror/view";
import { foldedRanges } from "@dzack/pandoc-editor/language";
import { CodeMirror, getCM, type MotionFn, Vim } from "@replit/codemirror-vim";
import { caretOnPassedLine } from "../commands/line-moves";
import { caretAcrossRows } from "../table-editor/commands/caret";
import { cellEditorPlugin } from "../table-editor/subview";
import { besideInRow, caretOfCommand } from "../table-editor/widget";
import { type DocumentKeys, documentKeys } from "../util/document-keys";

type VimState = Parameters<MotionFn>[3];

/** Keys of an input method, which Vim reads from the text that they make. */
const COMPOSED_KEYS = new Set(["Unidentified", "Process", "Dead"]);

/** Defines a motion and returns the one before it, as the patched package does. */
function defineMotion(name: string, motion: MotionFn): MotionFn {
  const before: unknown = Vim.defineMotion(name, motion);
  if (typeof before !== "function") {
    throw new TypeError(`Vim has no motion ${name}`);
  }
  return before as MotionFn;
}

/** Puts a motion in the place of one of Vim's, which it can call. */
function replaceMotion(name: string, motion: (replaced: MotionFn) => MotionFn): MotionFn {
  const replaced = defineMotion(name, () => null);
  const replacing = motion(replaced);
  defineMotion(name, replacing);
  return replacing;
}

/** The caret rests where a motion ends, which is in a cell if that is a table. */
function restsAt(view: EditorView, pos: number): boolean {
  return caretOfCommand(view.state, pos, pos, false) === pos;
}

// The delimiters of a row are not drawn, so they are no stops for a caret that
// moves by characters or words. An operator and a selection act on the text.
replaceMotion("moveByCharacters", (moveByCharacters) => (cm, head, args, vim, input) => {
  const { state } = cm.cm6;
  let pos: number | undefined = cm.indexFromPos(head);
  if (input.operator != null || vim.visualMode || vim.insertMode) {
    return moveByCharacters(cm, head, args, vim, input);
  }
  for (let i = 0; i < args.repeat && pos !== undefined; i++) {
    pos = besideInRow(state, pos, args.forward === true);
  }
  return pos === undefined ? moveByCharacters(cm, head, args, vim, input) : cm.posFromIndex(pos);
});

replaceMotion("moveByWords", (moveByWords) => (cm, head, args, vim, input) => {
  if (input.operator != null || vim.visualMode || vim.insertMode) {
    return moveByWords(cm, head, args, vim, input);
  }
  let word = head;
  for (let i = 0; i < args.repeat; i++) {
    let at = word;
    do {
      const next = moveByWords(cm, at, { ...args, repeat: 1 }, vim, input);
      if (next == null || Array.isArray(next) || cm.indexFromPos(next) === cm.indexFromPos(at)) {
        return i === 0 ? null : word; // No word follows.
      }
      at = next;
    } while (!restsAt(cm.cm6, cm.indexFromPos(at)));
    word = at;
  }
  return word;
});

/** The motions after which Vim keeps the column that the caret had before them. */
const keepsColumn = new Set<MotionFn | null | undefined>(
  ["moveToEol", "moveToColumn", "moveByScroll"].map((name) => replaceMotion(name, (it) => it)),
);

/** Whether the last motion went up or down, or to a column. */
function columnIsKept(vim: VimState): boolean {
  return keepsColumn.has(vim.lastMotion);
}

/** The line that follows or precedes one; a closed fold counts as one line. */
function lineBeside(view: EditorView, line: number, forward: boolean): number {
  const { doc } = view.state;
  let edge = forward ? doc.line(line).to : doc.line(line).from;
  foldedRanges(view.state).between(edge, edge, (from, to) => {
    edge = forward ? Math.max(edge, to) : Math.min(edge, from);
  });
  return doc.lineAt(edge).number + (forward ? 1 : -1);
}

// `j`, `k`, `+`, `-` and `_` on the lines of the text, as `cursor_down` and
// `cursor_up` of Vim go: not at all from the last or first line, and to that
// line with a count that reaches past it.
const moveByLines: MotionFn = (cm, head, args, vim) => {
  const view = cm.cm6;
  const repeat = args.repeat + (args.repeatOffset ?? 0);
  const forward = args.forward === true;
  let line = head.line + 1;
  for (let i = 0; i < repeat; i++) {
    const next = lineBeside(view, line, forward);
    if (next < 1 || next > view.state.doc.lines) {
      break;
    }
    line = next;
  }
  if (repeat > 0 && line === head.line + 1) {
    return null;
  }
  if (!columnIsKept(vim)) {
    vim.lastHPos = head.ch;
  }
  if (args.toFirstChar === true) {
    const { text } = view.state.doc.line(line);
    vim.lastHPos = Math.max(0, text.trim() === "" ? text.length - 1 : text.search(/\S/u));
  }
  const pos = new CodeMirror.Pos(line - 1, vim.lastHPos);
  vim.lastHSPos = cm.charCoords(pos, "div").left;
  return pos;
};

// `gj` and `gk` on the lines that the author sees: those of a paragraph or of
// the text in a cell, the rows of a table, and the source of a drawn formula.
const moveByDisplayLines: MotionFn = (cm, head, args, vim) => {
  const view = cm.cm6;
  const forward = args.forward === true;
  if (!columnIsKept(vim)) {
    vim.lastHSPos = cm.charCoords(head, "div").left;
  }
  let caret = EditorSelection.cursor(cm.indexFromPos(head), 1, undefined, vim.lastHSPos);
  for (let i = 0; i < Math.round(args.repeat); i++) {
    const next =
      view.plugin(cellEditorPlugin)?.caretInCell(caret, forward) ??
      caretAcrossRows(view, caret, forward) ??
      caretOnPassedLine(view, caret, forward) ??
      view.moveVertically(caret, forward);
    const { doc } = view.state;
    if (doc.lineAt(next.head).number === doc.lineAt(caret.head).number) {
      // CodeMirror goes to the edge of the first or last line, and Vim stays.
      const atEdge = next.head === (forward ? doc.length : 0);
      const before = view.coordsAtPos(caret.head, 1);
      const after = view.coordsAtPos(next.head, -1);
      if (atEdge && before !== null && after !== null && before.top === after.top) {
        break;
      }
    }
    caret = EditorSelection.cursor(next.head, next.assoc < 0 ? -1 : 1, undefined, vim.lastHSPos);
  }
  const pos = cm.posFromIndex(caret.head);
  vim.lastHPos = pos.ch;
  return pos;
};

keepsColumn.add(replaceMotion("moveByLines", () => moveByLines));
keepsColumn.add(replaceMotion("moveByDisplayLines", () => moveByDisplayLines));

/** The Vim of a document, for its tables and the editors of their cells. */
class VimInCells {
  private readonly cm: CodeMirror;
  /** Whether the key that Vim works on was pressed in Insert mode. */
  private pressedInInsert = false;
  private caret: number;

  constructor(private readonly view: EditorView) {
    const cm = getCM(view);
    if (cm === null) {
      throw new Error("The keys of Vim in tables need the Vim extension before them");
    }
    this.cm = cm;
    this.caret = view.state.selection.main.head;
    cm.on("inputEvent", this.onInput);
    cm.on("vim-mode-change", this.onModeChange);
    cm.on("cursorActivity", this.onCursorActivity);
    this.onModeChange();
  }

  areCommands(): boolean {
    return this.cm.state.vim?.insertMode === false;
  }

  commandRuns(): boolean {
    return this.cm.curOp?.isVimOp === true && !this.pressedInInsert;
  }

  /** Does what the Vim extension does with a key in the editor of the document. */
  press(event: KeyboardEvent): boolean {
    CodeMirror.signal(this.cm, "inputEvent", event);
    return (
      !COMPOSED_KEYS.has(event.key) && this.cm.state.vimPlugin.handleKey(event, this.view) === true
    );
  }

  private readonly onInput = (event: { type: string }): void => {
    if (event.type === "handleKey") {
      this.pressedInInsert = this.cm.state.vim?.insertMode === true;
    }
  };

  /** The mode can change while the view updates, so the keyboard follows after it. */
  private readonly onModeChange = (): void => {
    queueMicrotask(() => {
      if (this.view.dom.isConnected) {
        this.rest();
        this.view.plugin(cellEditorPlugin)?.keysChanged();
      }
    });
  };

  private readonly onCursorActivity = (): void => {
    if (this.cm.curOp?.isVimOp === true) {
      this.rest();
    }
    this.caret = this.view.state.selection.main.head;
  };

  /** A command that ended between two cells leaves its caret in one of them. */
  private rest(): void {
    const { view, caret } = this;
    const { main, ranges } = view.state.selection;
    const vim = this.cm.state.vim;
    if (!vim || vim.visualMode || ranges.length > 1 || !main.empty) {
      return;
    }
    const shown = view.plugin(cellEditorPlugin)?.rangeAt(main.head);
    const pos = caretOfCommand(view.state, main.head, caret, vim.insertMode, shown);
    if (pos !== main.head) {
      view.dispatch({ selection: { anchor: pos } });
    }
  }

  destroy(): void {
    this.cm.off("inputEvent", this.onInput);
    this.cm.off("vim-mode-change", this.onModeChange);
    this.cm.off("cursorActivity", this.onCursorActivity);
    // The cell with the caret takes the keyboard back.
    queueMicrotask(() => this.view.plugin(cellEditorPlugin)?.keysChanged());
  }
}

/** Gives the keys of the Vim in an editor to the tables of its document. */
export function vimInCells(): Extension {
  let current: VimInCells | undefined;
  const keys: DocumentKeys = {
    areCommands: () => current?.areCommands() === true,
    commandRuns: () => current?.commandRuns() === true,
    press: (event) => current?.press(event) === true,
  };
  return [
    documentKeys.of(keys),
    ViewPlugin.define((view) => {
      const plugin = new VimInCells(view);
      current = plugin;
      return {
        destroy: () => {
          plugin.destroy();
          current = current === plugin ? undefined : current;
        },
      };
    }),
  ];
}
