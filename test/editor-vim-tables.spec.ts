/**
 * With Vim keys a row of a drawn table is a line of the text like all others, so
 * the keys after a jump into a cell are commands on that text (#315). In Insert
 * mode the editor of the cell takes the text, and Vim the keys it has there.
 */

import "./provision-renderer-window-seams";
import "source/common/modules/markdown-editor/renderers";
import { deepStrictEqual, strictEqual } from "node:assert";
import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { completionAttention } from "source/common/modules/markdown-editor/autocomplete/completion-focus";
import { zettlrKeymap } from "source/common/modules/markdown-editor/keymaps";
import { vimPlugin } from "source/common/modules/markdown-editor/plugins/vim-mode";
import { documentSearch } from "source/common/modules/markdown-editor/search-panel";
import { renderTables } from "source/common/modules/markdown-editor/table-editor";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import { undoHistory } from "source/common/modules/markdown-editor/util/undo-history";

const DOC = "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.";

/**
 * The text that Vim 9.1 writes with these keys from the word `red`. For `kdd`
 * the row of dashes is no stop: a drawn table does not show it. So `vkd` and `Vkd`
 * take one motion more in Vim.
 */
const texts: Array<[keys: string, text: string]> = [
  ["dd", "Above.\n\n| one | two |\n|-----|-----|\n| sky | ash |\n\nBelow."],
  ["dw", "Above.\n\n| one | two |\n|-----|-----|\n| fox | tan |\n| sky | ash |\n\nBelow."],
  ["daw", "Above.\n\n| one | two |\n|-----|-----|\n| fox | tan |\n| sky | ash |\n\nBelow."],
  ["diw", "Above.\n\n| one | two |\n|-----|-----|\n|  fox | tan |\n| sky | ash |\n\nBelow."],
  ["cwX<Esc>", "Above.\n\n| one | two |\n|-----|-----|\n| X fox | tan |\n| sky | ash |\n\nBelow."],
  ["ciwX<Esc>", "Above.\n\n| one | two |\n|-----|-----|\n| X fox | tan |\n| sky | ash |\n\nBelow."],
  ["ccX<Esc>", "Above.\n\n| one | two |\n|-----|-----|\nX\n| sky | ash |\n\nBelow."],
  ["x", "Above.\n\n| one | two |\n|-----|-----|\n| ed fox | tan |\n| sky | ash |\n\nBelow."],
  ["3x", "Above.\n\n| one | two |\n|-----|-----|\n|  fox | tan |\n| sky | ash |\n\nBelow."],
  ["dwu", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow."],
  ["ddu", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow."],
  ["ddp", "Above.\n\n| one | two |\n|-----|-----|\n| sky | ash |\n| red fox | tan |\n\nBelow."],
  [
    "yyp",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "yyP",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["yiwP", "Above.\n\n| one | two |\n|-----|-----|\n| redred fox | tan |\n| sky | ash |\n\nBelow."],
  ["yiwp", "Above.\n\n| one | two |\n|-----|-----|\n| rreded fox | tan |\n| sky | ash |\n\nBelow."],
  ["D", "Above.\n\n| one | two |\n|-----|-----|\n| \n| sky | ash |\n\nBelow."],
  ["CX<Esc>", "Above.\n\n| one | two |\n|-----|-----|\n| X\n| sky | ash |\n\nBelow."],
  ["dj", "Above.\n\n| one | two |\n|-----|-----|\n\nBelow."],
  ["dk", "Above.\n\n| one | two |\n| sky | ash |\n\nBelow."],
  ["d2j", "Above.\n\n| one | two |\n|-----|-----|\nBelow."],
  ["2dd", "Above.\n\n| one | two |\n|-----|-----|\n\nBelow."],
  [
    "oX<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\nX\n| sky | ash |\n\nBelow.",
  ],
  [
    "OX<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\nX\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "iX<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| Xred fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "aX<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| rXed fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["sX<Esc>", "Above.\n\n| one | two |\n|-----|-----|\n| Xed fox | tan |\n| sky | ash |\n\nBelow."],
  ["rX", "Above.\n\n| one | two |\n|-----|-----|\n| Xed fox | tan |\n| sky | ash |\n\nBelow."],
  ["~", "Above.\n\n| one | two |\n|-----|-----|\n| Red fox | tan |\n| sky | ash |\n\nBelow."],
  ["J", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan | | sky | ash |\n\nBelow."],
  ["dG", "Above.\n\n| one | two |\n|-----|-----|"],
  ["Vd", "Above.\n\n| one | two |\n|-----|-----|\n| sky | ash |\n\nBelow."],
  ["vd", "Above.\n\n| one | two |\n|-----|-----|\n| ed fox | tan |\n| sky | ash |\n\nBelow."],
  ["viwd", "Above.\n\n| one | two |\n|-----|-----|\n|  fox | tan |\n| sky | ash |\n\nBelow."],
  ["dd6G.", "Above.\n\n| one | two |\n|-----|-----|\n| sky | ash |\nBelow."],
  [
    "iX<Esc>j.",
    "Above.\n\n| one | two |\n|-----|-----|\n| Xred fox | tan |\n| Xsky | ash |\n\nBelow.",
  ],
  [
    "3iX<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| XXXred fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "RXY<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| XYd fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "ciwX<Esc>u",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "iab cd<Esc>u",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "iab<BS>c<Esc>u",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "xiZ<Esc>u",
    "Above.\n\n| one | two |\n|-----|-----|\n| ed fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "xiZ<Esc>2u",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "iab<Esc>ic<Esc>u",
    "Above.\n\n| one | two |\n|-----|-----|\n| abred fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "3iX<Esc>u",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["xu", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow."],
  [
    "ixy<Esc>x2u",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["xxx2u", "Above.\n\n| one | two |\n|-----|-----|\n| ed fox | tan |\n| sky | ash |\n\nBelow."],
  ["guiw", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow."],
  ["gUiw", "Above.\n\n| one | two |\n|-----|-----|\n| RED fox | tan |\n| sky | ash |\n\nBelow."],
  [
    "ix y<C-w>z<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| x zred fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [
    "yyjp",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n| red fox | tan |\n\nBelow.",
  ],
  ["jdd", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n\nBelow."],
  [
    ":s/r/R/<CR>",
    "Above.\n\n| one | two |\n|-----|-----|\n| Red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  [":d<CR>", "Above.\n\n| one | two |\n|-----|-----|\n| sky | ash |\n\nBelow."],
  [":2,3d<CR>", "Above.\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow."],
  ["/sk<CR>x", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| ky | ash |\n\nBelow."],
  [
    "/ash<CR>x",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | sh |\n\nBelow.",
  ],
  [
    "?one<CR>x",
    "Above.\n\n| ne | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["/a<CR>nx", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | sh |\n\nBelow."],
  ["majj`ax", "Above.\n\n| one | two |\n|-----|-----|\n| ed fox | tan |\n| sky | ash |\n\nBelow."],
  ["kdd", "Above.\n\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow."],
  ["vwd", "Above.\n\n| one | two |\n|-----|-----|\n| ox | tan |\n| sky | ash |\n\nBelow."],
  ["vwwwd", "Above.\n\n| one | two |\n|-----|-----|\n| an |\n| sky | ash |\n\nBelow."],
  ["vjd", "Above.\n\n| one | two |\n|-----|-----|\n| ky | ash |\n\nBelow."],
  ["vkd", "Above.\n\n| ed fox | tan |\n| sky | ash |\n\nBelow."],
  ["Vjd", "Above.\n\n| one | two |\n|-----|-----|\n\nBelow."],
  ["Vkd", "Above.\n\n| sky | ash |\n\nBelow."],
  [
    "vjy`>p",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sred fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["vjcX<Esc>", "Above.\n\n| one | two |\n|-----|-----|\n| Xky | ash |\n\nBelow."],
  ["vjrX", "Above.\n\n| one | two |\n|-----|-----|\n| XXXXXXXXXXXXXXX\nXXXky | ash |\n\nBelow."],
  ["vjU", "Above.\n\n| one | two |\n|-----|-----|\n| RED FOX | TAN |\n| Sky | ash |\n\nBelow."],
  ["vjJ", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan | | sky | ash |\n\nBelow."],
  [
    "Vjy`>p",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["vjojd", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| ky | ash |\n\nBelow."],
  ["v3ld", "Above.\n\n| one | two |\n|-----|-----|\n| fox | tan |\n| sky | ash |\n\nBelow."],
  ["veyP", "Above.\n\n| one | two |\n|-----|-----|\n| redred fox | tan |\n| sky | ash |\n\nBelow."],
  ["vjdu", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow."],
  ["<C-v>jd", "Above.\n\n| one | two |\n|-----|-----|\n| ed fox | tan |\n| ky | ash |\n\nBelow."],
  [
    "<C-v>jlrX",
    "Above.\n\n| one | two |\n|-----|-----|\n| XXd fox | tan |\n| XXy | ash |\n\nBelow.",
  ],
  [
    "<C-v>jIX<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| Xred fox | tan |\n| Xsky | ash |\n\nBelow.",
  ],
  [
    "<C-v>jeAX<Esc>",
    "Above.\n\n| one | two |\n|-----|-----|\n| redX fox | tan |\n| skyX | ash |\n\nBelow.",
  ],
  [
    "vjcX<Esc>u",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| sky | ash |\n\nBelow.",
  ],
  ["Vjd.", "Above.\n\n| one | two |\n|-----|-----|"],
  ["vd.", "Above.\n\n| one | two |\n|-----|-----|\n| d fox | tan |\n| sky | ash |\n\nBelow."],
  ["vj<Esc>x", "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tan |\n| ky | ash |\n\nBelow."],
  ["VjU", "Above.\n\n| one | two |\n|-----|-----|\n| RED FOX | TAN |\n| SKY | ASH |\n\nBelow."],
  [
    "Vj:s/a/X/<CR>",
    "Above.\n\n| one | two |\n|-----|-----|\n| red fox | tXn |\n| sky | Xsh |\n\nBelow.",
  ],
];

/** Where the caret goes, from the word `red` or the one that stands before. */
const places: Array<[keys: string, text: string, from?: string]> = [
  ["w", "| red ^fox | tan |"],
  ["ww", "| red fox | ^tan |"],
  ["3w", "| red fox | tan |\n| ^sky | ash |"],
  ["b", "| one | ^two |"],
  ["b", "| ^red fox | tan |", "fox"],
  ["b", "| red ^fox | tan |", "tan"],
  ["e", "| re^d fox | tan |"],
  ["3e", "| red fox | ta^n |"],
  ["4e", "| red fox | tan |\n| sk^y | ash |"],
  ["h", "| ^red fox | tan |"],
  ["h", "| red fo^x | tan |", "tan"],
  ["7l", "| red fox | ^tan |"],
  ["20l", "| red fox | ta^n |"],
  ["$", "| red fox | ta^n |"],
  ["$0", "| ^red fox | tan |"],
  ["j", "| ^sky | ash |"],
  ["k", "| ^one | two |"],
  [":1<CR>", "^Above."],
  [":6<CR>", "| ^sky | ash |"],
  ["G", "^Below."],
  ["iX<Esc>", "| ^Xred fox | tan |"],
  ["i<Esc>", "| ^red fox | tan |"],
  ["A!<Esc>", "| red fox | tan^! |"],
  ["dd", "| ^sky | ash |"],
  ["ddu", "| ^red fox | tan |"],
  ["ddp", "| ^red fox | tan |"],
  ["/fox<CR>", "| red ^fox | tan |"],
  ["/a<CR>n", "| sky | ^ash |"],
  ["/a<CR>nN", "| t^an |".replace("| t", "| red fox | t")],
];

describe("The keys of Vim in a table", function () {
  let view: EditorView;

  // jsdom has no layout, so a line of the text has no height to tell apart.
  before(function () {
    Object.assign(Element.prototype, { scrollIntoView() {} });
  });

  after(function () {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  afterEach(function () {
    view.destroy();
  });

  /** The view draws its cells when the update that asks for them is done. */
  const drawn = async (): Promise<void> => await new Promise((resolve) => setTimeout(resolve, 0));

  async function open(word: string, doc = DOC): Promise<void> {
    const config = getDefaultConfig();
    config.renderingMode = "preview";
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: { anchor: doc.indexOf(word) },
        extensions: [
          vimPlugin(),
          EditorState.allowMultipleSelections.of(true),
          markdownParser(),
          configField.init(() => config),
          zettlrKeymap([], config),
          undoHistory(),
          drawSelection(),
          documentSearch(),
          completionAttention,
          renderTables,
        ],
      }),
    });
    forceParsing(view, doc.length, 5000);
    await drawn();
    view.focus();
    await drawn();
  }

  function cellEditor(): EditorView | null {
    const dom = view.contentDOM.querySelector<HTMLElement>("td .cm-editor, th .cm-editor");
    return dom === null ? null : EditorView.findFromDOM(dom);
  }

  /** Presses keys where the keyboard is, as the window does. */
  async function press(keys: string): Promise<void> {
    const named: Record<string, KeyboardEventInit> = {
      "<Esc>": { key: "Escape", keyCode: 27 },
      "<BS>": { key: "Backspace", keyCode: 8 },
      "<CR>": { key: "Enter", keyCode: 13 },
      "<C-v>": { key: "v", keyCode: 86, ctrlKey: true },
      "<C-w>": { key: "w", keyCode: 87, ctrlKey: true },
    };
    for (const name of keys.match(/<[A-Za-z-]+>|./gu) ?? []) {
      const target = document.activeElement;
      if (target === null) {
        throw new Error("No element has the keyboard");
      }
      const key = named[name] ?? { key: name, keyCode: name.toUpperCase().charCodeAt(0) };
      const Key = view.dom.ownerDocument.defaultView!.KeyboardEvent;
      const event = new Key("keydown", { ...key, bubbles: true, cancelable: true });
      const isText = target.dispatchEvent(event) && named[name] === undefined;
      const editor = EditorView.findFromDOM(target as HTMLElement);
      if (isText && target instanceof HTMLInputElement) {
        target.value += name;
      } else if (isText && editor !== null) {
        editor.dispatch(editor.state.replaceSelection(name), { userEvent: "input.type" });
      }
      await drawn();
    }
  }

  for (const [keys, text] of texts) {
    it(`${keys} writes the text that Vim writes`, async function () {
      await open("red");
      await press(keys);
      strictEqual(view.state.doc.toString(), text);
    });
  }

  for (const [keys, place, from] of places) {
    it(`${keys} from ${from ?? "red"} goes to ${JSON.stringify(place)}`, async function () {
      await open(from ?? "red");
      await press(keys);
      const text = view.state.doc.toString();
      const { head } = view.state.selection.main;
      const marked = `${text.slice(0, head)}^${text.slice(head)}`;
      strictEqual(marked.includes(place), true, marked);
    });
  }

  const emptyCells: Array<[keys: string, row: string, text: string]> = [
    ["hiX<Esc>", "| | red |", "|^X | red |"],
    ["hcwX<Esc>", "| | red |", "|^X| red |"],
    ["0iX<Esc>", "| | red |", "|^X | red |"],
    ["kj", "| | red |", "| | ^red |"],
    ["h", "|   | red |", "| ^  | red |"],
    ["hl", "|   | red |", "|   | ^red |"],
    ["haX<Esc>", "|   | red |", "| ^X  | red |"],
    ["$", "| red | |", "| red |^ |"],
    ["jk", "| red | |", "| ^red | |"],
  ];
  for (const [keys, row, text] of emptyCells) {
    it(`${keys} stops in an empty cell of ${row}`, async function () {
      await open("red", DOC.replace("| red fox | tan |", row));
      await press(keys);
      const { head } = view.state.selection.main;
      const written = view.state.doc.toString();
      const marked = `${written.slice(0, head)}^${written.slice(head)}`;
      strictEqual(view.state.doc.line(5).text, text.replace("^", ""));
      strictEqual(marked.includes(text), true, marked);
    });
  }

  it("leaves the keyboard to the document, and to the cell in Insert mode", async function () {
    await open("red");
    strictEqual(view.hasFocus, true);
    strictEqual(cellEditor()?.hasFocus, false);
    await press("i");
    strictEqual(cellEditor()?.hasFocus, true);
    await press("<Esc>");
    strictEqual(view.hasFocus, true);
  });

  it("shows which text of the cells is selected", async function () {
    const selected = (): string[] =>
      [...view.contentDOM.querySelectorAll<HTMLElement>("th, td")].flatMap((cell) => {
        const dom = cell.querySelector<HTMLElement>(".cm-editor");
        const { state } = (dom && EditorView.findFromDOM(dom)) ?? {};
        const { from, to } = state?.selection.main ?? { from: 0, to: 0 };
        return cell.classList.contains("selectedCell")
          ? [cell.textContent]
          : from < to
            ? [state!.sliceDoc(from, to)]
            : [];
      });
    await open("fox");
    await press("v");
    deepStrictEqual(selected(), ["f"]);
    await press("j");
    deepStrictEqual(selected(), ["fox", "tan", "s"]);
    await press("<Esc>");
    deepStrictEqual(selected(), []);
    await open("red");
    await press("Vj");
    deepStrictEqual(selected(), ["red fox", "tan", "sky", "ash"]);
  });

  for (const keys of ["dd", "ddu", "ddp", "ddpu", "yyP", "jdd", "Vd", "vd", "vdu", "."]) {
    it(`draws the table after ${keys}`, async function () {
      await open("red");
      await press(keys);
      strictEqual(view.contentDOM.querySelectorAll("table").length, 1);
    });
  }

  it("keeps the keyboard when a click opens a cell", async function () {
    await open("red");
    cellEditor()?.focus();
    await drawn();
    strictEqual(view.hasFocus, true);
  });

  it("writes text that holds a line break into the cell in Insert mode", async function () {
    await open("red");
    await press("yyi");
    cellEditor()?.dispatch(cellEditor()!.state.replaceSelection("a\nb "), {
      userEvent: "input.paste",
    });
    strictEqual(view.state.doc.toString(), DOC.replace("red", "a b red"));
  });
});
