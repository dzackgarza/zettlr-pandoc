/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Table widgets follow the size of a change
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A table widget stays in place while its table is unchanged.
 *                  These tests state what the author sees of that: a table
 *                  below an edit still edits its own cells, the cell that
 *                  holds the cursor is an editor, and a transaction that
 *                  cannot change a table does not render it again.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
// The renderers -> table-editor -> subview import cycle resolves only in the
// order of the application, which this import establishes.
import "source/common/modules/markdown-editor/renderers";
import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, type WidgetType } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import { renderTables } from "source/common/modules/markdown-editor/table-editor";
import { tableDecorations } from "source/common/modules/markdown-editor/table-editor/widget";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

const DOC = `Opening paragraph.

| Name  | Value |
|-------|-------|
| alpha | one   |
| beta  | two   |

Middle paragraph.

| Key | Note  |
|-----|-------|
| k   | gamma |

Closing paragraph.
`;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

describe("Table widgets follow the size of a change", function () {
  const views: EditorView[] = [];

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function createView(anchor: number): EditorView {
    const config = getDefaultConfig();
    config.renderingMode = "preview";
    const state = EditorState.create({
      doc: DOC,
      selection: { anchor },
      extensions: [markdownParser(), configField.init(() => config), renderTables],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(forceParsing(view, DOC.length, 5000), "the syntax tree must be fully parsed");
    views.push(view);
    return view;
  }

  function tableWidgets(view: EditorView): WidgetType[] {
    const found: WidgetType[] = [];
    const cursor = view.state.field(tableDecorations).decorations.iter();
    while (cursor.value !== null) {
      found.push(cursor.value.spec.widget as WidgetType);
      cursor.next();
    }
    return found;
  }

  function cellWithText(view: EditorView, text: string): HTMLTableCellElement {
    const cells = [...view.dom.querySelectorAll<HTMLTableCellElement>("td, th")];
    const cell = cells.find((candidate) => candidate.textContent?.trim() === text);
    assert.ok(cell !== undefined, `the editor must show a table cell with the text ${text}`);
    return cell;
  }

  // A document without layout has no character under the mouse, so the test
  // says which one it is: `offset` characters into the text of the cell.
  function click(cell: HTMLTableCellElement, offset = 0): void {
    const text = document.createTreeWalker(cell, 4 /* NodeFilter.SHOW_TEXT */).nextNode();
    assert.ok(text !== null, "the clicked cell must show text");
    Object.assign(document, {
      caretPositionFromPoint: () => ({ offsetNode: text, offset }),
    });
    const Mouse = cell.ownerDocument.defaultView?.MouseEvent;
    assert.ok(Mouse !== undefined, "the document must have a window");
    cell.dispatchEvent(new Mouse("mousedown", { bubbles: true, cancelable: true }));
  }

  it("shows each pipe table as a table", function () {
    const view = createView(0);
    assert.equal(view.dom.querySelectorAll("table").length, 2);
    assert.equal(cellWithText(view, "gamma").tagName, "TD");
    assert.equal(cellWithText(view, "Name").tagName, "TH");
  });

  it("keeps the tables when the cursor moves through text or text outside a table changes", function () {
    const view = createView(0);
    const before = tableWidgets(view);
    const tables = [...view.dom.querySelectorAll("table")];

    view.dispatch({ selection: { anchor: 5 } });
    view.dispatch({ changes: { from: 0, insert: "A new first paragraph.\n\n" } });
    view.dispatch({ changes: { from: view.state.doc.length, insert: "A new last line.\n" } });

    const after = tableWidgets(view);
    assert.equal(after.length, 2);
    assert.ok(
      after.every((widget, index) => widget === before[index]),
      "a table outside the edit keeps its widget",
    );
    assert.deepEqual([...view.dom.querySelectorAll("table")], tables);
  });

  it("puts the cursor into the clicked cell of a table that an earlier edit moved", function () {
    const view = createView(0);
    const inserted = "A new first paragraph.\n\n";
    view.dispatch({ changes: { from: 0, insert: inserted } });

    click(cellWithText(view, "gamma"));

    const from = view.state.sliceDoc().indexOf("gamma");
    const anchor = view.state.selection.main.anchor;
    assert.ok(
      anchor >= from && anchor <= from + "gamma".length,
      `the cursor is at ${anchor}, the cell starts at ${from}`,
    );
  });

  it("makes the cell with the cursor an editor and shows the cell again when the cursor leaves", async function () {
    const view = createView(0);
    const position = DOC.indexOf("beta") + 2;

    view.dispatch({ selection: { anchor: position } });
    await nextFrame();
    const editing = view.dom.querySelectorAll("td div.content.editing");
    assert.equal(editing.length, 1);
    assert.ok(editing[0].querySelector(".cm-editor") !== null, "the cell holds an editor");

    view.dispatch({ selection: { anchor: 0 } });
    await nextFrame();
    assert.equal(view.dom.querySelectorAll("td div.content.editing").length, 0);
    assert.equal(cellWithText(view, "beta").tagName, "TD");
  });

  it("puts the cursor at the clicked character, wherever the cursor was before", function () {
    const view = createView(3);

    click(cellWithText(view, "gamma"), 4);

    assert.equal(view.state.selection.main.anchor, DOC.indexOf("gamma") + 4);
  });

  it("keeps what is typed in a cell after the document changed around it", async function () {
    const view = createView(0);
    view.dispatch({ selection: { anchor: DOC.indexOf("beta") + 4 } });
    await nextFrame();
    const cell = view.dom.querySelector<HTMLElement>("td div.content.editing .cm-editor");
    assert.ok(cell !== null, "the cell holds an editor");
    const cellEditor = EditorView.findFromDOM(cell);
    assert.ok(cellEditor !== null, "the cell holds an editor");

    // As an undo does, the main view changes the text of the cell and before it.
    view.dispatch({
      changes: [
        { from: 0, insert: "New. " },
        { from: DOC.indexOf("beta"), to: DOC.indexOf("beta") + 4, insert: "zeta" },
      ],
    });
    assert.equal(cellEditor.state.sliceDoc(), view.state.sliceDoc(), "the cell shows the change");

    const end = view.state.sliceDoc().indexOf("zeta") + 4;
    cellEditor.dispatch({ changes: { from: end, insert: "!" } });
    assert.ok(view.state.sliceDoc().includes("| zeta! "), "the document has the typed character");
  });

  it("shows a changed cell of the table that an edit is in", function () {
    const view = createView(0);
    const widgets = tableWidgets(view);
    const position = DOC.indexOf("gamma");

    view.dispatch({ changes: { from: position, to: position + "gamma".length, insert: "delta" } });

    assert.equal(cellWithText(view, "delta").tagName, "TD");
    const after = tableWidgets(view);
    assert.equal(after[0], widgets[0], "the table before the edit keeps its widget");
  });
});
