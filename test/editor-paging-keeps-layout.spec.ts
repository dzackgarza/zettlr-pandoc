/**
 * Who turns pages reads. The caret comes to rest wherever a page ends, and
 * what it comes to there stays as it is drawn until the author does something
 * in the text (#304).
 */

import { forceParsing } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  cursorPageDown,
  pageMovesExtension,
  selectPageDown,
} from "@common/modules/markdown-editor/commands/page-moves";
import {
  activeTikz,
  activeTikzField,
} from "@common/modules/markdown-editor/plugins/active-tikz-block";
import { emacsPlugin } from "@common/modules/markdown-editor/plugins/emacs-mode";
import { vimPlugin } from "@common/modules/markdown-editor/plugins/vim-mode";
import { configField, getDefaultConfig } from "@common/modules/markdown-editor/util/configuration";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { renderMath } from "@dzack/pandoc-editor/renderers/render-math";
import { strict as assert } from "assert";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import { initializeMathJax } from "source/common/util/mathtex-to-html";

const FIGURE = "```tikz\n\\draw (0,0) -- (1,1);\n```\n";
// The caret can come to rest on no line that is not in a formula or a figure.
const FORMULAS = "$a$\n".repeat(120);
const FIGURES = FIGURE.repeat(60);

describe("Turning pages over formulas and figures", function () {
  before(async function () {
    this.timeout(30000);
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  let view: EditorView;

  function open(doc: string, inputMode: Extension = []): void {
    view = new EditorView({
      state: EditorState.create({
        doc: `Read this first.\n\n${doc}`,
        extensions: [
          inputMode,
          markdownParser(),
          configField.init(() => ({
            ...getDefaultConfig(),
            previewModeShowSyntaxWhenCursorIsAdjacent: true,
          })),
          renderMath,
          activeTikzField,
          pageMovesExtension,
          keymap.of([{ key: "PageDown", run: cursorPageDown, shift: selectPageDown }]),
        ],
      }),
      parent: document.body,
    });
    assert.ok(forceParsing(view, view.state.doc.length, 5000));
  }

  function press(key: string, modifiers: KeyboardEventInit = {}): void {
    const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...modifiers }),
    );
  }

  function turnPage(key = "PageDown", modifiers: KeyboardEventInit = {}): void {
    const before = view.state.selection.main.head;
    press(key, modifiers);
    assert.ok(view.state.selection.main.head > before, "the caret comes along");
  }

  /** The author puts the caret where it is, as with an arrow key. */
  function moveInText(): void {
    view.dispatch({ selection: view.state.selection, userEvent: "select" });
  }

  const isDrawnAtCaret = (): boolean => {
    const { head } = view.state.selection.main;
    const line = view.state.doc.lineAt(head);
    return [...view.dom.querySelectorAll(".preview-math")].some(
      (element) => view.posAtDOM(element) === line.from,
    );
  };

  afterEach(() => view.destroy());

  it("leaves a formula drawn that the caret comes to", function () {
    open(FORMULAS);
    turnPage();
    assert.ok(isDrawnAtCaret());
    turnPage("PageDown", { shiftKey: true });
    assert.ok(isDrawnAtCaret());
  });

  it("shows the source of that formula when the author moves the caret in the text", function () {
    open(FORMULAS);
    turnPage();
    moveInText();
    assert.ok(!isDrawnAtCaret());
  });

  it("shows the source of that formula when the author types", function () {
    open(FORMULAS);
    turnPage();
    const { head } = view.state.selection.main;
    view.dispatch({
      changes: { from: head, insert: "b" },
      selection: { anchor: head + 1 },
      userEvent: "input.type",
    });
    assert.ok(!isDrawnAtCaret());
  });

  it("shows the source of that formula when the author clicks where the caret is", function () {
    open(FORMULAS);
    turnPage();
    view.contentDOM.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, detail: 1 }));
    window.dispatchEvent(new window.MouseEvent("mouseup"));
    assert.ok(!isDrawnAtCaret());
  });

  it("leaves the formula drawn when the pointer only moves or another window edits the document", function () {
    open(FORMULAS);
    turnPage();
    window.dispatchEvent(new window.MouseEvent("mousemove", { buttons: 0 }));
    view.dispatch({ changes: { from: 0, insert: "Now. " } });
    assert.ok(isDrawnAtCaret());
  });

  it("opens no pane for a figure that the caret comes to", function () {
    open(FIGURES);
    turnPage();
    assert.equal(activeTikz(view.state), null);
    moveInText();
    assert.notEqual(activeTikz(view.state), null);
  });

  it("keeps the pane of the figure that the author edits", function () {
    open(FIGURES);
    view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf("draw") } });
    const { block } = activeTikz(view.state) ?? {};
    assert.notEqual(block, undefined);
    turnPage();
    assert.equal(activeTikz(view.state)?.block, block);
  });
  it("leaves a formula drawn for the page keys of Vim, and opens it for a motion", function () {
    open(FORMULAS, vimPlugin());
    turnPage();
    assert.ok(isDrawnAtCaret());
    turnPage("d", { ctrlKey: true });
    assert.ok(isDrawnAtCaret());
    press("l");
    assert.ok(!isDrawnAtCaret());
  });

  it("extends the selection of Vim by pages", function () {
    open(FORMULAS, vimPlugin());
    press("v");
    turnPage();
    turnPage();
    const { head } = view.state.selection.main;
    press("w");
    assert.equal(view.state.selection.main.from, 0);
    assert.ok(view.state.selection.main.head > head);
    press("Escape");
    assert.ok(view.state.selection.main.empty);
  });

  it("leaves a formula drawn for the page keys of Emacs, and opens it for a motion", function () {
    open(FORMULAS, emacsPlugin());
    turnPage();
    assert.ok(isDrawnAtCaret());
    turnPage("v", { ctrlKey: true });
    assert.ok(isDrawnAtCaret());
    press("f", { ctrlKey: true });
    assert.ok(!isDrawnAtCaret());
  });
});
