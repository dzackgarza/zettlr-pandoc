import { strictEqual } from "node:assert";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getCM, Vim, vim } from "@replit/codemirror-vim";

/**
 * The text and the place (line, column) that Vim 9.1 leaves for the same keys,
 * written by `vim -u NONE` with `:normal!`. `patches/@replit%2Fcodemirror-vim-core`
 * gives the emulation Vim's own rules for words and for the end of a motion.
 */
type Case = [keys: string, text: string, line: number, column: number];

const groups: Array<{ text: string; line: number; column: number; cases: Case[] }> = [
  {
    text: "one two\n\nThe next paragraph.\n\n\nlast words",
    line: 2,
    column: 1,
    cases: [
      ["ciwX<Esc>", "one two\nX\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["diw", "one two\n\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["viwd", "one two\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["yiwP", "one two\n\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["cwX<Esc>", "one two\nX\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["cawX<Esc>", "one two\nX next paragraph.\n\n\nlast words", 2, 1],
      ["daw", "one two\n next paragraph.\n\n\nlast words", 2, 1],
      ["dw", "one two\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["yawP", "one two\n\nThe\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["2dw", "one two\nnext paragraph.\n\n\nlast words", 2, 1],
      ["db", "one \n\nThe next paragraph.\n\n\nlast words", 1, 4],
      ["dge", "one tw\nThe next paragraph.\n\n\nlast words", 1, 6],
      ["cbX<Esc>", "one X\n\nThe next paragraph.\n\n\nlast words", 1, 5],
      ["yaWP", "one two\n\nThe\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["cWX<Esc>", "one two\nX\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["3diw", "one two\nnext paragraph.\n\n\nlast words", 2, 1],
      ["ciWX<Esc>", "one two\nX\nThe next paragraph.\n\n\nlast words", 2, 1],
      ["de", "one two\n next paragraph.\n\n\nlast words", 2, 1],
      ["ceX<Esc>", "one two\nX next paragraph.\n\n\nlast words", 2, 1],
    ],
  },
  {
    text: "one two\n\nThe next paragraph.\n\n\nlast words",
    line: 4,
    column: 1,
    cases: [
      ["ciwX<Esc>", "one two\n\nThe next paragraph.\nX\n\nlast words", 4, 1],
      ["diw", "one two\n\nThe next paragraph.\n\n\nlast words", 4, 1],
      ["viwd", "one two\n\nThe next paragraph.\n\nlast words", 4, 1],
      ["yiwP", "one two\n\nThe next paragraph.\n\n\nlast words", 4, 1],
      ["cwX<Esc>", "one two\n\nThe next paragraph.\nX\n\nlast words", 4, 1],
      ["cawX<Esc>", "one two\n\nThe next paragraph.\nX\nlast words", 4, 1],
      ["daw", "one two\n\nThe next paragraph.\nlast words", 4, 1],
      ["dw", "one two\n\nThe next paragraph.\n\nlast words", 4, 1],
      ["yawP", "one two\n\nThe next paragraph.\n\n\n\nlast words", 4, 1],
      ["2dw", "one two\n\nThe next paragraph.\nlast words", 4, 1],
      ["db", "one two\n\nThe next paragraph\n\n\nlast words", 3, 18],
      ["dge", "one two\n\nThe next paragraph\n\nlast words", 3, 18],
      ["cbX<Esc>", "one two\n\nThe next paragraphX\n\n\nlast words", 3, 19],
      ["yaWP", "one two\n\nThe next paragraph.\n\n\n\nlast words", 4, 1],
      ["cWX<Esc>", "one two\n\nThe next paragraph.\nX\n\nlast words", 4, 1],
      ["3diw", "one two\n\nThe next paragraph.\n words", 4, 1],
      ["ciWX<Esc>", "one two\n\nThe next paragraph.\nX\n\nlast words", 4, 1],
      ["de", "one two\n\nThe next paragraph.\n words", 4, 1],
      ["ceX<Esc>", "one two\n\nThe next paragraph.\nX words", 4, 1],
    ],
  },
  {
    text: "one two\n\nThe next paragraph.\n\n\nlast words",
    line: 5,
    column: 1,
    cases: [
      ["ciwX<Esc>", "one two\n\nThe next paragraph.\n\nX\nlast words", 5, 1],
      ["diw", "one two\n\nThe next paragraph.\n\n\nlast words", 5, 1],
      ["viwd", "one two\n\nThe next paragraph.\n\nlast words", 5, 1],
      ["yiwP", "one two\n\nThe next paragraph.\n\n\nlast words", 5, 1],
      ["cwX<Esc>", "one two\n\nThe next paragraph.\n\nX\nlast words", 5, 1],
      ["cawX<Esc>", "one two\n\nThe next paragraph.\n\nX words", 5, 1],
      ["daw", "one two\n\nThe next paragraph.\n\n words", 5, 1],
      ["dw", "one two\n\nThe next paragraph.\n\nlast words", 5, 1],
      ["yawP", "one two\n\nThe next paragraph.\n\n\nlast\nlast words", 5, 1],
      ["2dw", "one two\n\nThe next paragraph.\n\nwords", 5, 1],
      ["db", "one two\n\nThe next paragraph.\n\nlast words", 4, 1],
      ["dge", "one two\n\nThe next paragraph.\nlast words", 4, 1],
      ["cbX<Esc>", "one two\n\nThe next paragraph.\nX\n\nlast words", 4, 1],
      ["yaWP", "one two\n\nThe next paragraph.\n\n\nlast\nlast words", 5, 1],
      ["cWX<Esc>", "one two\n\nThe next paragraph.\n\nX\nlast words", 5, 1],
      ["3diw", "one two\n\nThe next paragraph.\n\nwords", 5, 1],
      ["ciWX<Esc>", "one two\n\nThe next paragraph.\n\nX\nlast words", 5, 1],
      ["de", "one two\n\nThe next paragraph.\n\n words", 5, 1],
      ["ceX<Esc>", "one two\n\nThe next paragraph.\n\nX words", 5, 1],
    ],
  },
  {
    text: "alpha  \n   \nbeta gamma\nq",
    line: 2,
    column: 2,
    cases: [
      ["ciwX<Esc>", "alpha  \nX\nbeta gamma\nq", 2, 1],
      ["diw", "alpha  \n\nbeta gamma\nq", 2, 1],
      ["viwd", "alpha  \n\nbeta gamma\nq", 2, 1],
      ["yiwP", "alpha  \n      \nbeta gamma\nq", 2, 3],
      ["cwX<Esc>", "alpha  \n X\nbeta gamma\nq", 2, 2],
      ["cawX<Esc>", "alpha  \nX gamma\nq", 2, 1],
      ["daw", "alpha  \n gamma\nq", 2, 1],
      ["dw", "alpha  \n \nbeta gamma\nq", 2, 1],
      ["yawP", "alpha  \n   \nbeta   \nbeta gamma\nq", 2, 1],
      ["2dw", "alpha  \n gamma\nq", 2, 2],
      ["db", "beta gamma\nq", 1, 1],
      ["dge", "alph \nbeta gamma\nq", 1, 5],
      ["cbX<Esc>", "X  \nbeta gamma\nq", 1, 1],
      ["yaWP", "alpha  \n   \nbeta   \nbeta gamma\nq", 2, 1],
      ["cWX<Esc>", "alpha  \n X\nbeta gamma\nq", 2, 2],
      ["3diw", "alpha  \ngamma\nq", 2, 1],
      ["ciWX<Esc>", "alpha  \nX\nbeta gamma\nq", 2, 1],
      ["de", "alpha  \n  gamma\nq", 2, 2],
      ["ceX<Esc>", "alpha  \n X gamma\nq", 2, 2],
    ],
  },
  {
    text: "alpha  \n   \nbeta gamma\nq",
    line: 1,
    column: 2,
    cases: [
      ["cwX<Esc>", "aX  \n   \nbeta gamma\nq", 1, 2],
      ["3dw", "a\nq", 1, 1],
      ["d2w", "agamma\nq", 1, 2],
      ["daw", "\n   \nbeta gamma\nq", 1, 1],
      ["2daw", " gamma\nq", 1, 1],
      ["dfz", "alpha  \n   \nbeta gamma\nq", 1, 2],
      ["d%", "alpha  \n   \nbeta gamma\nq", 1, 2],
      ["ddp", "   \nalpha  \nbeta gamma\nq", 2, 1],
      ["J", "alpha  \nbeta gamma\nq", 1, 7],
      ["dG", "", 1, 1],
    ],
  },
  {
    text: "alpha  \n   \nbeta gamma\nq",
    line: 4,
    column: 1,
    cases: [
      ["ddp", "alpha  \n   \nbeta gamma\nq", 4, 1],
      ["2dd", "alpha  \n   \nbeta gamma\nq", 4, 1],
      ["J", "alpha  \n   \nbeta gamma\nq", 4, 1],
      ["dfq", "alpha  \n   \nbeta gamma\nq", 4, 1],
      ["cwX<Esc>", "alpha  \n   \nbeta gamma\nX", 4, 1],
      ["dw", "alpha  \n   \nbeta gamma\n", 4, 1],
      ["dd", "alpha  \n   \nbeta gamma", 3, 1],
    ],
  },
];

/** Types the keys as the editor does: what Vim leaves alone is inserted. */
function pressKeys(view: EditorView, keys: string): void {
  const cm = getCM(view)!;
  for (const key of keys.match(/<[^>]+>|./g) ?? []) {
    if (!Vim.handleKey(cm, key, "user") && cm.state.vim?.insertMode === true) {
      view.dispatch(view.state.replaceSelection(key));
    }
  }
}

describe("Vim keys write the text that Vim writes", function () {
  for (const { text, line, column, cases } of groups) {
    for (const [keys, expected, toLine, toColumn] of cases) {
      it(`${keys} at line ${line}, column ${column} of ${JSON.stringify(text)}`, function () {
        const view = new EditorView({
          parent: document.body,
          state: EditorState.create({
            doc: text,
            extensions: [vim(), EditorState.allowMultipleSelections.of(true)],
          }),
        });
        try {
          view.dispatch({ selection: { anchor: view.state.doc.line(line).from + column - 1 } });
          pressKeys(view, keys);
          strictEqual(view.state.doc.toString(), expected);
          const head = view.state.selection.main.head;
          const at = view.state.doc.lineAt(head);
          strictEqual(`${at.number}:${head - at.from + 1}`, `${toLine}:${toColumn}`);
        } finally {
          view.destroy();
        }
      });
    }
  }
});
