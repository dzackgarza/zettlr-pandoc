/**
 * The editor of a table cell keeps the keys that act on its text, and gives
 * every other key to the document (#292), as a CodeMirror editor nested in a
 * ProseMirror document does.
 */

import "./provision-renderer-window-seams";
import "source/common/modules/markdown-editor/renderers";
import { history } from "@codemirror/commands";
import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import { completionAttention } from "source/common/modules/markdown-editor/autocomplete/completion-focus";
import { zettlrKeymap } from "source/common/modules/markdown-editor/keymaps";
import { documentSearch } from "source/common/modules/markdown-editor/search-panel";
import { renderTables } from "source/common/modules/markdown-editor/table-editor";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

const DOC = "Above.\n\n| one | two |\n|-----|-----|\n| red | tan |\n| sky | ash |\n\nBelow.\n";

describe("The keys of a table cell", function () {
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

  const nextFrame = async (): Promise<void> =>
    await new Promise((resolve) => setTimeout(resolve, 80));

  /** Opens the document with the caret before, after or inside a word. */
  async function open(word: string, offset = 0, doc = DOC): Promise<void> {
    const config = getDefaultConfig();
    config.renderingMode = "preview";
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: { anchor: doc.indexOf(word) + offset },
        extensions: [
          EditorState.allowMultipleSelections.of(true),
          markdownParser(),
          configField.init(() => config),
          zettlrKeymap([], config),
          history(),
          documentSearch(),
          completionAttention,
          renderTables,
        ],
      }),
    });
    assert.ok(forceParsing(view, doc.length, 5000));
    while (view.contentDOM.querySelector("td") === null) {
      await nextFrame();
    }
    await nextFrame();
  }

  function cellEditor(): EditorView | null {
    const dom = view.contentDOM.querySelector<HTMLElement>("td .cm-editor, th .cm-editor");
    return dom === null ? null : EditorView.findFromDOM(dom);
  }

  /** Presses a key where the keyboard is, as the window does. */
  async function press(key: string, keyCode: number, modifiers: KeyboardEventInit = {}) {
    const target = document.activeElement ?? view.contentDOM;
    const Key = view.dom.ownerDocument.defaultView!.KeyboardEvent;
    target.dispatchEvent(
      new Key("keydown", { key, keyCode, bubbles: true, cancelable: true, ...modifiers }),
    );
    await nextFrame();
  }

  const text = (): string => view.state.doc.toString();
  const place = (): string => {
    const { head } = view.state.selection.main;
    return `${text().slice(0, head)}^${text().slice(head)}`;
  };
  const caretIsIn = (word: string, offset: number): void => {
    assert.equal(place(), text().replace(word, `${word.slice(0, offset)}^${word.slice(offset)}`));
  };

  it("goes through the cells of a column and out of the table", async function () {
    await open("one");
    while (cellEditor()?.hasFocus !== true) {
      await nextFrame();
    }
    await press("ArrowDown", 40);
    caretIsIn("red", 0);
    await press("ArrowDown", 40);
    caretIsIn("sky", 0);
    await press("ArrowDown", 40);
    assert.ok(view.state.selection.main.head > DOC.indexOf("| ash") + 5, place());
    assert.equal(cellEditor(), null);
    assert.ok(view.hasFocus);
    assert.equal(text(), DOC);
  });

  it("goes up out of the first row, and back into the table", async function () {
    await open("one");
    await press("ArrowUp", 38);
    assert.ok(view.state.selection.main.head < DOC.indexOf("| one"), place());
    assert.ok(view.hasFocus);
    view.dispatch({ selection: { anchor: DOC.indexOf("| one") - 1 } });
    await press("ArrowDown", 40);
    assert.match(place(), /\n\| (?:\^one \| two|one \| \^two) \|/u);
    assert.ok(cellEditor()?.hasFocus);
  });

  it("goes from the end of a cell to the next one, and back", async function () {
    await open("one", 3);
    await press("ArrowRight", 39);
    caretIsIn("two", 0);
    await press("ArrowLeft", 37);
    caretIsIn("one", 3);
    await press("ArrowLeft", 37);
    caretIsIn("one", 2);
  });

  it("goes from the last cell to the text below", async function () {
    await open("ash", 3);
    await press("ArrowRight", 39);
    assert.equal(view.state.selection.main.head, DOC.indexOf("\n\nBelow") + 1);
  });

  it("opens the bars of the document, and leaves them the keyboard", async function () {
    await open("red", 1);
    await press("f", 70, { ctrlKey: true });
    assert.equal(document.querySelectorAll(".cm-search").length, 1);
    assert.ok(!view.contentDOM.contains(document.querySelector(".cm-search")));
    assert.ok(view.dom.querySelector(".cm-search")?.contains(document.activeElement));
  });

  it("gives an undo, a format and a selection to the document", async function () {
    await open("red", 0);
    await press("a", 65, { ctrlKey: true });
    await press("b", 66, { ctrlKey: true });
    assert.equal(text(), DOC.replace("red", "**red**"));
    assert.equal(cellEditor()!.state.doc.toString(), text());
    await press("z", 90, { ctrlKey: true });
    assert.equal(text(), DOC);
  });

  it("adds the columns and rows of the table", async function () {
    await open("red", 1);
    const alt = { altKey: true, shiftKey: true };
    await press("ArrowRight", 39, alt);
    assert.equal(view.contentDOM.querySelectorAll("th").length, 3);
    await press("ArrowLeft", 37, alt);
    assert.equal(view.contentDOM.querySelectorAll("th").length, 4);
    await press("ArrowDown", 40, alt);
    assert.equal(view.contentDOM.querySelectorAll("tr").length, 4);
  });

  it("keeps the source around the cell", async function () {
    await open("red", 0);
    await press("Backspace", 8);
    await press("k", 75, { ctrlKey: true, shiftKey: true });
    await press("/", 191, { ctrlKey: true });
    await press("]", 221, { ctrlKey: true });
    await press("Enter", 13, { ctrlKey: true });
    assert.equal(text(), DOC);
    caretIsIn("red", 0);
  });

  it("adds and moves rows and columns with their keys", async function () {
    await open("red");
    await press("ArrowDown", 40, { altKey: true, shiftKey: true });
    assert.match(text(), /red \| tan \|\n\| +\| +\|\n\| sky/);
    await press("z", 90, { ctrlKey: true });
    await press("ArrowDown", 40, { altKey: true });
    assert.match(text(), /sky \| ash \|\n\| red \| tan \|/);
    await press("ArrowRight", 39, { altKey: true, shiftKey: true });
    assert.match(text(), /sky \| +\| ash \|\n\| red \| +\| tan \|/);
  });

  it("opens the same column of a new row, whatever the cells hold", async function () {
    const doc = "| a | b | c |\n|---|---|---|\n| a long cell | `x|y` | z |\n";
    const [headerRow, dashes, row] = doc.split("\n");
    await open("x|y", 1, doc);
    await press("ArrowDown", 40, { altKey: true, shiftKey: true });
    assert.equal(place(), `${headerRow}\n${dashes}\n${row}\n|  | ^ |  |\n`);
    await press("z", 90, { ctrlKey: true });
    await press("ArrowUp", 38, { altKey: true, shiftKey: true });
    assert.equal(text(), `${headerRow}\n${dashes}\n|  |  |  |\n${row}\n`);
  });

  it("types into the next cell after an undo took a row away", async function () {
    await open("ash", 3);
    await press("Tab", 9);
    assert.match(text(), /\| sky \| ash \|\n\| +\| +\|\n/, "the last cell makes a new row");
    await press("z", 90, { ctrlKey: true });
    assert.equal(text(), DOC);

    view.focus();
    view.dispatch({ selection: { anchor: DOC.indexOf("red") } });
    await nextFrame();
    assert.equal(cellEditor()?.hasFocus, true, "the cell with the caret has the keyboard");
  });

  it("goes to the start and the end of the document", async function () {
    await open("red", 0);
    await press("End", 35, { ctrlKey: true });
    assert.equal(view.state.selection.main.head, DOC.length);
  });

  it("takes the caret of a change that the document makes in the cell", async function () {
    await open("red", 0);
    view.dispatch({ selection: { anchor: DOC.indexOf("red") + 2 } });
    assert.equal(cellEditor()!.state.selection.main.head, DOC.indexOf("red") + 2);
    cellEditor()!.dispatch({ selection: { anchor: DOC.indexOf("red") + 1 } });
    caretIsIn("red", 1);
  });

  it("opens a panel in the document, not in the cell", async function () {
    await open("red", 1);
    for (let time = 0; time < 2; time++) {
      await press("g", 71, { ctrlKey: true, altKey: true });
      assert.equal(document.querySelectorAll(".cm-dialog, .cm-panel").length, 1);
      assert.equal(cellEditor()?.dom.querySelector(".cm-panels") ?? null, null);
      await press("Escape", 27);
    }
  });
});
