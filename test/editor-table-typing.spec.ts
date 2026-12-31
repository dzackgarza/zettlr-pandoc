/**
 * A pipe table that the author types stays source until the caret leaves it
 * (#291), and the cell that holds the caret of a drawn table is always known:
 * a caret that moves between the cells goes into one.
 */

import "./provision-renderer-window-seams";
import "source/common/modules/markdown-editor/renderers";
import { history, undo } from "@codemirror/commands";
import { forceParsing } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import { renderTables } from "source/common/modules/markdown-editor/table-editor";
import { deleteCol } from "source/common/modules/markdown-editor/table-editor/commands/columns";
import { deleteRow } from "source/common/modules/markdown-editor/table-editor/commands/rows";
import {
  alignTables,
  insertEmptyTable,
} from "source/common/modules/markdown-editor/table-editor/commands/tables";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |";

describe("A pipe table that the author types", function () {
  let view: EditorView;

  afterEach(function () {
    view.destroy();
  });

  function open(doc: string, anchor = doc.length): void {
    const config = getDefaultConfig();
    config.renderingMode = "preview";
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: { anchor },
        extensions: [markdownParser(), configField.init(() => config), history(), renderTables],
      }),
    });
    assert.ok(forceParsing(view, doc.length, 5000));
  }

  function type(text: string, seen?: () => void): void {
    for (const letter of text) {
      view.dispatch(view.state.replaceSelection(letter), { userEvent: "input.type" });
      seen?.();
    }
  }

  const text = (): string => view.state.doc.toString();
  const drawn = (): number => view.dom.querySelectorAll("table").length;
  const caretIn = (needle: string): boolean => {
    const { head } = view.state.selection.main;
    const from = text().indexOf(needle);
    return head >= from && head <= from + needle.length;
  };

  it("is drawn when the author turns the drawn tables on", function () {
    const tables = new Compartment();
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: `Before.\n\n${TABLE}\n`,
        extensions: [markdownParser(), configField, tables.of([])],
      }),
    });
    assert.ok(forceParsing(view, view.state.doc.length, 5000));
    view.dispatch({ effects: tables.reconfigure(renderTables) });
    assert.equal(drawn(), 1);
  });

  for (const [name, table] of [
    ["with outer pipes", TABLE],
    ["without outer pipes", "a | b\n--|--\n1 | 2\n3 | 4"],
    ["with alignments", "| a | b |\n|:--|--:|\n| 1 | 2 |"],
  ]) {
    it(`stays source under the caret, ${name}, and is drawn after it`, function () {
      open("Before.\n\n\n\nBelow.\n", 9);
      type(table, () => {
        assert.equal(drawn(), 0, `drawn while typed: ${text()}`);
      });
      type("\n\nAfter.");
      assert.equal(text(), `Before.\n\n${table}\n\nAfter.\n\nBelow.\n`);
      assert.equal(drawn(), 1);
    });
  }

  it("stays source while the caret moves in it and is drawn when it leaves", function () {
    open("Before.\n\n");
    type(TABLE);
    view.dispatch({ selection: { anchor: text().indexOf("|---") + 2 } });
    assert.equal(drawn(), 0);
    view.dispatch({ selection: { anchor: 0 } });
    assert.equal(drawn(), 1);
    view.dispatch({ selection: { anchor: text().indexOf("3") } });
    assert.equal(drawn(), 1, "a caret that enters a drawn table edits a cell");
  });

  it("shows its source again when the author types a row below it", function () {
    open(`${TABLE}\n\n\nEnd.\n`, TABLE.length + 1);
    assert.equal(drawn(), 1);
    type("| 5 | 6 |");
    assert.equal(drawn(), 0);
    assert.equal(text(), `${TABLE}\n| 5 | 6 |\n\nEnd.\n`);
  });

  it("is drawn at once when it comes as a whole", function () {
    open("Before.\n\n");
    view.dispatch(view.state.replaceSelection(TABLE), { userEvent: "input.paste" });
    assert.equal(drawn(), 1);
  });

  it("stays drawn when its cell is edited, also by an undo from elsewhere", function () {
    open(`Before.\n\n${TABLE}\n`, `Before.\n\n${TABLE}`.indexOf("1") + 1);
    type("x");
    assert.equal(drawn(), 1);
    view.dispatch({ selection: { anchor: 0 } });
    undo(view);
    assert.equal(text(), `Before.\n\n${TABLE}\n`);
    assert.equal(drawn(), 1);
  });

  it("puts a caret that goes to a row or the row of dashes into a cell", function () {
    open(`Before.\n\n${TABLE}\n\nAfter.\n`, 0);
    view.dispatch({ selection: { anchor: text().indexOf("| 3") } });
    assert.equal(view.state.selection.main.head, text().indexOf("3"));
    view.dispatch({ selection: { anchor: text().indexOf("|---") } });
    assert.equal(view.state.selection.main.head, text().indexOf("1"));
    view.dispatch({ selection: { anchor: text().indexOf("| a") } });
    assert.equal(view.state.selection.main.head, text().indexOf("a |"));
  });

  it("leaves the start of the document before a table to the caret", function () {
    open(`${TABLE}\n`, 5);
    view.dispatch({ selection: { anchor: 0 } });
    assert.equal(view.state.selection.main.head, 0);
  });

  it("puts text typed after the last table, or before the first, in a paragraph there", function () {
    open(TABLE);
    // The browser reports another place for a caret that has no line.
    for (const letter of "After") {
      const handled = view.state
        .facet(EditorView.inputHandler)
        .some((handler) => handler(view, 0, 0, letter, () => view.state.update({})));
      if (!handled) {
        type(letter);
      }
    }
    assert.equal(text(), `${TABLE}\n\nAfter`);
    view.dispatch({ selection: { anchor: 0 } });
    type("Above");
    assert.equal(text(), `Above\n\n${TABLE}\n\nAfter`);
    assert.equal(view.state.selection.main.head, 5);
  });

  it("puts the caret in the first cell of an inserted table", function () {
    open("Before.\n\n");
    insertEmptyTable(view, 2, 2);
    type("x");
    assert.equal(text(), "Before.\n\n| x  |   |\n|---|---|\n|   |   |");
    assert.equal(drawn(), 1);
  });

  it("gives an inserted table blank lines to the text around it", function () {
    const empty = "| x  |   |\n|---|---|\n|   |   |";
    for (const [before, after, expected] of [
      ["Before.", "", `Before.\n\n${empty}`],
      ["Before.\n", "", `Before.\n\n${empty}`],
      ["Before.\n", "\n", `Before.\n\n${empty}\n`],
      ["Be", "fore.\n", `Be\n\n${empty}\n\nfore.\n`],
      ["", "\nAfter.", `${empty}\n\nAfter.`],
      ["Before.\n\n", "\n\nAfter.", `Before.\n\n${empty}\n\nAfter.`],
    ]) {
      open(before + after, before.length);
      insertEmptyTable(view, 2, 2);
      type("x");
      assert.equal(text(), expected);
      assert.equal(drawn(), 1);
      view.destroy();
    }
  });

  it("shows the source of a row with a cell too many", function () {
    open("Before.\n\n| a | b |\n|---|---|\n| 1 | 2 | 3 |");
    assert.equal(drawn(), 0);
    view.destroy();
    open("Before.\n\n| a | b |\n|---|---|\n| 1 |");
    assert.equal(drawn(), 1);
    view.destroy();
    open("Before.\n\na | b\n--|--\n1 | `|x|`\n\nAfter.");
    assert.equal(drawn(), 1);
  });

  it("keeps the caret in a cell when a row or a column goes or the table is aligned", function () {
    open(`Before.\n\n${TABLE}\n`, `Before.\n\n${TABLE}`.indexOf("2"));
    alignTables(view);
    assert.ok(caretIn("2"), "after the alignment");
    deleteRow(view);
    assert.ok(caretIn("4"), "after the row went");
    deleteRow(view);
    assert.ok(caretIn("b"), "after the last row went");
    deleteCol(view);
    assert.ok(caretIn("a"), "after the column went");
    assert.equal(drawn(), 1);
  });
});
