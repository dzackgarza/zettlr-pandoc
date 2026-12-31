/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Jumps in a document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The arrow beside a footnote goes to the mark of the footnote
 *                  in the text. The next letter must not delete that mark
 *                  (#298). The mark has the color of a match for a moment.
 *                  A jump remembers the place that the author leaves, and that
 *                  place moves with the text (#312).
 *
 * END HEADER
 */

import assert from "node:assert/strict";
import { ensureSyntaxTree } from "@codemirror/language";
import { findNext, SearchQuery, search, selectMatches, setSearchQuery } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { mainEditorKeybindings } from "source/common/modules/markdown-editor/keymaps/default";
import { footnoteGutter } from "source/common/modules/markdown-editor/plugins/footnote-gutter";
import {
  dispatchTransactions,
  goToLine,
  jumpTarget,
  leavesPlace,
} from "source/common/modules/markdown-editor/plugins/jump";
import { placeMarks } from "source/common/modules/markdown-editor/plugins/place-marks";
import { getDefaultConfig } from "source/common/modules/markdown-editor/util/configuration";
import {
  captureDocumentLocation,
  footnoteBody,
  markLocation,
  selectLocation,
} from "source/common/modules/markdown-editor/util/reference-navigation";

const TEXT = "Text with a footnote.[^n] More text.\n\n[^n]: The footnote text.\n";

describe("A jump in a document", function () {
  let view: EditorView;

  beforeEach(function () {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: TEXT,
        extensions: [markdownParser(), footnoteGutter, jumpTarget],
      }),
    });
  });

  afterEach(function () {
    view.destroy();
  });

  const marked = (): string =>
    [...view.contentDOM.querySelectorAll(".cm-selectionMatch")]
      .map(({ textContent }) => textContent)
      .join("");

  it("goes from the arrow beside a footnote to the end of its mark, which stays", async function () {
    const gutter = view.dom.querySelector(".cm-footnote-gutter");
    assert.ok(gutter?.querySelector("cds-icon") != null, "the footnote has an arrow");
    const { MouseEvent } = view.dom.ownerDocument.defaultView!;
    // The gutter finds the line by the height of the pointer: jsdom has no
    // layout, so the arrow itself has none.
    const { top } = view.lineBlockAt(TEXT.indexOf("[^n]:"));
    const clientY = view.documentTop + top + 1;
    gutter.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY }));

    const { main } = view.state.selection;
    assert.ok(main.empty, "nothing is selected");
    assert.equal(marked(), "[^n]");
    view.dispatch(view.state.replaceSelection("Z"));
    assert.equal(view.state.doc.line(1).text, "Text with a footnote.[^n]Z More text.");

    while (marked() !== "") {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });

  it("finds the text of a footnote after its label", function () {
    const mark = ensureSyntaxTree(view.state, TEXT.length)?.resolve(TEXT.indexOf("[^n]"), 1);
    assert.ok(mark !== undefined);
    assert.equal(footnoteBody(view.state, mark)?.text, TEXT.indexOf("The footnote text."));
  });
});

describe("The place that a jump leaves", function () {
  const LINES = Array.from({ length: 60 }, (_, index) => `Line ${index + 1} word`).join("\n");
  let view: EditorView;
  /** The lines that the author left, counted from 1. */
  let left: number[];

  beforeEach(function () {
    left = [];
    view = new EditorView({
      parent: document.body,
      dispatchTransactions,
      state: EditorState.create({
        doc: LINES,
        selection: { anchor: lineStart(LINES, 5) },
        extensions: [
          search(),
          placeMarks,
          jumpTarget,
          keymap.of(mainEditorKeybindings([], getDefaultConfig())),
          leavesPlace.of((editor) => {
            const { number } = editor.state.doc.lineAt(editor.state.selection.main.head);
            return () => left.push(number);
          }),
        ],
      }),
    });
  });

  afterEach(function () {
    view.destroy();
  });

  function lineStart(text: string, line: number): number {
    return text.split("\n", line - 1).join("\n").length + (line > 1 ? 1 : 0);
  }
  const caretLine = (): number => view.state.doc.lineAt(view.state.selection.main.head).number;
  const press = (key: string, ctrlKey = false): void => {
    const { KeyboardEvent } = view.dom.ownerDocument.defaultView!;
    runScopeHandlers(view, new KeyboardEvent("keydown", { key, ctrlKey }), "editor");
  };

  it("is kept for Go to line", async function () {
    goToLine(view);
    const field = view.dom.querySelector<HTMLInputElement>(".cm-goto-line input");
    assert.ok(field !== null, "the panel asks for the line");
    field.value = "40";
    field.form?.requestSubmit();
    // CodeMirror answers the dialog through a promise.
    await new Promise((resolve) => setTimeout(resolve));
    assert.equal(caretLine(), 40);
    assert.deepEqual(left, [5]);
  });

  it("is kept for a step to a match, and not for marking all matches", function () {
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "Line 30" })) });
    findNext(view);
    assert.equal(caretLine(), 30);
    assert.deepEqual(left, [5]);
    selectMatches(view);
    assert.deepEqual(left, [5]);
  });

  it("is kept for the start and the end of the document, and not for one line down", function () {
    press("End", true);
    assert.equal(caretLine(), 60);
    press("Home", true);
    assert.equal(caretLine(), 1);
    press("ArrowDown");
    assert.deepEqual(left, [5, 60]);
  });

  it("is not kept for a click or for typing", function () {
    view.dispatch({ selection: { anchor: 400 }, userEvent: "select.pointer" });
    view.dispatch(view.state.replaceSelection("Z"));
    assert.deepEqual(left, []);
  });

  it("moves with the text when lines are added above it", function () {
    const place = markLocation(view, captureDocumentLocation(view, "/note.md"));
    view.dispatch({ changes: { from: 0, insert: "New\nNew\n" }, selection: { anchor: 0 } });
    view.dispatch(selectLocation(view.state, place));
    assert.equal(view.state.doc.lineAt(view.state.selection.main.head).text, "Line 5 word");
  });
});
