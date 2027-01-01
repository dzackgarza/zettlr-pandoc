/**
 * A vertical bar that the author writes in a cell of a drawn table is a letter
 * of the cell, as in a table of a word processor (#330). The source holds it as
 * Pandoc reads a bar in a cell.
 */

import "./provision-renderer-window-seams";
import "source/common/modules/markdown-editor/renderers";
import { history, isolateHistory, redo, undo } from "@codemirror/commands";
import { forceParsing } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import { renderTables } from "source/common/modules/markdown-editor/table-editor";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import { initializeMathJax } from "source/common/util/mathtex-to-html";

const table = (first: string, second = "two"): string =>
  `Above.\n\n| one | head |\n|-----|------|\n| ${first} | ${second} |\n\nBelow.\n`;

describe("A bar in a table cell", function () {
  before(async function () {
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  let view: EditorView;

  afterEach(function () {
    view.destroy();
  });

  const nextFrame = async (): Promise<void> =>
    await new Promise((resolve) => setTimeout(resolve, 80));

  /** Opens a document with a caret at each `^`. */
  async function open(marked: string): Promise<void> {
    const config = getDefaultConfig();
    config.renderingMode = "preview";
    const parts = marked.split("^");
    const doc = parts.join("");
    const carets = parts
      .slice(0, -1)
      .map((_, index) => EditorSelection.cursor(parts.slice(0, index + 1).join("").length));
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: EditorSelection.create(carets),
        extensions: [
          EditorState.allowMultipleSelections.of(true),
          markdownParser(),
          configField.init(() => config),
          history(),
          renderTables,
        ],
      }),
    });
    assert.ok(forceParsing(view, doc.length, 5000));
    await nextFrame();
    view.dispatch({ selection: view.state.selection });
    await nextFrame();
  }

  function cell(): EditorView {
    const dom = view.contentDOM.querySelector<HTMLElement>("td .cm-editor, th .cm-editor");
    const editor = dom && EditorView.findFromDOM(dom);
    assert.ok(editor, "the cell with the caret has an editor");
    return editor;
  }

  /** Writes in the editor of the cell, one letter after the other. */
  function type(text: string): void {
    for (const letter of text) {
      cell().dispatch(cell().state.replaceSelection(letter), { userEvent: "input.type" });
    }
  }

  function paste(text: string): void {
    cell().dispatch(cell().state.replaceSelection(text), { userEvent: "input.paste" });
  }

  const source = (): string => view.state.doc.toString();
  const shown = (): string => cell().contentDOM.textContent ?? "";
  const drawnCells = (): string[] =>
    [...view.contentDOM.querySelectorAll("tr:last-child td")].map((td) => td.textContent ?? "");

  it("is written with a backslash and shown alone", async function () {
    await open(table("^"));
    type("x|y");
    assert.equal(source(), table("x\\|y"));
    assert.equal(shown(), "x|y");
    assert.equal(view.dom.querySelectorAll("table").length, 1);
    view.dispatch({ selection: { anchor: 0 } });
    await nextFrame();
    assert.deepEqual(drawnCells(), ["x|y", "two"]);
  });

  it("is written so in pasted text, also over several lines", async function () {
    await open(table("^"));
    paste("| a | b |\n| c |");
    assert.equal(source(), table("\\| a \\| b \\| \\| c \\|"));
    assert.equal(shown(), "| a | b | | c |");
  });

  for (const [typed, written] of [
    ["$|x|$", "$|x|$"],
    ["$\\|x\\|$", "$\\|x\\|$"],
    ["$\\{a | b\\}$ and |c|", "$\\{a | b\\}$ and \\|c\\|"],
    ["$a \\mid b$", "$a \\mid b$"],
    ["\\(|G|\\)", "\\(|G|\\)"],
    ["`a|b`", "`a|b`"],
    ["a < b | c > d", "a < b \\| c > d"],
    ["$5 | $6", "$5 \\| $6"],
    ["C:\\", "C:\\"],
  ]) {
    it(`keeps ${typed} as it is typed`, async function () {
      await open(table("^"));
      type(typed);
      assert.equal(source(), table(written));
      assert.equal(shown().includes("\\|"), written.includes("\\|x\\|$"));
      view.dispatch({ selection: { anchor: 0 } });
      await nextFrame();
      assert.equal(drawnCells().length, 2);
    });
  }

  it("is written as typed in a formula and in code that are there", async function () {
    await open(table("$a^b$"));
    type("|");
    assert.equal(source(), table("$a|b$"));
    view.destroy();
    await open(table("`a^b`"));
    type("|");
    assert.equal(source(), table("`a|b`"));
  });

  it("gets its backslash back when the formula around it loses its end", async function () {
    await open(table("$|G|$^"));
    cell().dispatch({
      changes: { from: source().indexOf("$ |"), to: source().indexOf("$ |") + 1 },
      userEvent: "delete.backward",
    });
    assert.equal(source(), table("$\\|G\\|"));
    assert.equal(shown(), "$|G|");
    type("$");
    assert.equal(source(), table("$|G|$"));
  });

  it("keeps the start of a formula or of code from reaching over the cell", async function () {
    for (const [sign, other] of [
      ["`", "`c`"],
      ["$", "c$"],
    ]) {
      await open(table("a^", other));
      type(` ${sign}b`);
      assert.equal(source(), table(`a \\${sign}b`, other));
      assert.equal(shown(), `a ${sign}b`);
      type(sign);
      assert.equal(source(), table(`a ${sign}b${sign}`, other));
      view.destroy();
    }
    await open(table("^"));
  });

  it("keeps a backslash at the end of a cell without padding in the cell", async function () {
    await open("|a|b|\n|-|-|\n|x^|y|\n");
    type("\\");
    assert.equal(source(), "|a|b|\n|-|-|\n|x\\\\|y|\n");
    assert.equal(shown(), "x\\");
    type("| |");
    assert.equal(source(), "|a|b|\n|-|-|\n|x\\| \\||y|\n");
  });

  it("is one letter for the caret, the keys and the clipboard", async function () {
    await open(table("a\\|b^"));
    assert.equal(shown(), "a|b");
    const editor = cell();
    const from = source().indexOf("a\\|b");
    const before = editor.moveByChar(EditorSelection.cursor(from + 3), false);
    assert.equal(before.head, from + 1);
    assert.equal(editor.moveByChar(before, true).head, from + 3);
    editor.dispatch({ selection: { anchor: from, head: from + 4 } });
    const filters = editor.state.facet(EditorView.clipboardOutputFilter);
    assert.equal(
      filters.reduce((text, filter) => filter(text, editor.state), "a\\|b"),
      "a|b",
    );
  });

  it("is undone and written again with its backslash", async function () {
    await open(table("$\\|x^"));
    type("\\|");
    const norm = table("$\\|x\\|");
    assert.equal(source(), norm);
    view.dispatch({ annotations: isolateHistory.of("full") });
    cell().dispatch({
      changes: { from: norm.indexOf("\\| |"), to: norm.indexOf("\\| |") + 2 },
      userEvent: "delete.backward",
    });
    undo(view);
    assert.equal(source(), norm);
    assert.equal(shown(), "$|x\\|");
    undo(view);
    redo(view);
    assert.equal(source(), norm);
    assert.equal(shown(), "$|x\\|");
  });

  it("is undone in as many steps when the caret moved in between", async function () {
    await open(table("^"));
    type("$\\|x\\|");
    view.dispatch({ selection: { anchor: 0 } });
    view.dispatch({ selection: { anchor: source().indexOf(" | two") } });
    await nextFrame();
    type("$");
    assert.ok(undo(view));
    view.dispatch({ selection: view.state.selection });
    for (const _ of "$\\|x\\|") {
      undo(view);
      view.dispatch({ selection: view.state.selection });
    }
    assert.equal(source(), table(""));
  });

  it("is written at each caret as its cell needs it", async function () {
    await open(table("$a^b$", "c^"));
    type("|");
    assert.equal(source(), table("$a|b$", "c\\|"));
  });

  it("stays in the cell also while the cell has no editor", async function () {
    await open(table("a^"));
    view.dispatch(view.state.replaceSelection("|"), { userEvent: "input.type" });
    assert.equal(source(), table("a\\|"));
  });

  for (const [name, before, after] of [
    ["without outer pipes", "a | b\n--|--\nx^ | y", "a | b\n--|--\nx\\| | y"],
    [
      "in a list",
      "- | a | b |\n  |---|---|\n  | x^ | y |",
      "- | a | b |\n  |---|---|\n  | x\\| | y |",
    ],
    ["in the head", "| a^ | b |\n|---|---|\n| x | y |", "| a\\| | b |\n|---|---|\n| x | y |"],
  ]) {
    it(`stays in its cell ${name}`, async function () {
      await open(before);
      type("|");
      assert.equal(source(), after);
      assert.equal(shown().trim().slice(1), "|");
    });
  }
});
