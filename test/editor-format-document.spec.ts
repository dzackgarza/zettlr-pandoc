/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor "Format document" command contract (issue #26)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Locks the editor-side contract of the flowmark "Format
 *                  document" command against a REAL CodeMirror EditorView with
 *                  a REAL undo history: the changes of the formatter are a
 *                  SINGLE undo step apart from the typed text around them, the
 *                  caret stays between the same two letters, and a typed
 *                  formatter failure leaves the document byte-identical
 *                  rather than silently doing nothing. The formatter is
 *                  injected so this spec exercises the production transaction
 *                  path without reaching for uvx/flowmark or IPC; the
 *                  language server is proven separately.
 *
 * END HEADER
 */

import { history, redo, undo } from "@codemirror/commands";
import { ChangeSet, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { strict as assert } from "assert";
import {
  formatDocument,
  type MarkdownFormatter,
} from "source/common/modules/markdown-editor/commands/format-document";
import { formatChanges } from "source/common/util/text-changes";

const views: EditorView[] = [];

function createEditor(doc: string, anchor = doc.length): EditorView {
  const state = EditorState.create({ doc, selection: { anchor }, extensions: [history()] });
  const view = new EditorView({ state, parent: document.body });
  views.push(view);
  return view;
}

/** A formatter that gives the edits from the text of the view to `formatted`. */
function formatterTo(view: EditorView, formatted: string): MarkdownFormatter {
  return async (_document, apply) => {
    const text = view.state.doc.toString();
    apply(ChangeSet.of(formatChanges(text, formatted), text.length));
    return { ok: true, applied: true };
  };
}

/** Types at the caret, as the input of a key does. */
function type(view: EditorView, insert: string): void {
  const { head } = view.state.selection.main;
  view.dispatch({
    changes: { from: head, insert },
    selection: { anchor: head + insert.length },
    userEvent: "input.type",
  });
}

describe('Editor "Format document" command (issue #26)', function () {
  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
  });

  it("applies the reformat as a SINGLE undo step that restores the original byte-identically", async function () {
    const doc = "The cat sat.  The dog ran.\n";
    const formatted = "The cat sat.\nThe dog ran.\n";
    const view = createEditor(doc);

    const result = await formatDocument(view, formatterTo(view, formatted));
    assert.equal(result.ok, true);
    assert.equal(view.state.doc.toString(), formatted);

    assert.equal(undo(view), true, "one undo must be available");
    assert.equal(
      view.state.doc.toString(),
      doc,
      "a single undo must restore the original bytes exactly",
    );
    // No SECOND undo of our making should exist (the format is one step).
    assert.equal(undo(view), false, "the reformat must not have produced more than one undo step");

    assert.equal(redo(view), true);
    assert.equal(view.state.doc.toString(), formatted, "redo must reapply the reformat");
  });

  it("is an undo step apart from the letters typed before and after it (#338)", async function () {
    const view = createEditor("The cat sat.  The dog");
    type(view, " ran");
    await formatDocument(view, formatterTo(view, "The cat sat.\nThe dog ran"));
    type(view, " off");

    const texts: string[] = [];
    while (undo(view)) {
      texts.push(view.state.doc.toString());
    }
    assert.deepEqual(texts, [
      "The cat sat.\nThe dog ran",
      "The cat sat.  The dog ran",
      "The cat sat.  The dog",
    ]);
  });

  it("keeps the caret between the same two letters, also when the format adds other characters (#338)", async function () {
    const doc = "The cat  sat.  The dog ran.\n\n|a|b|\n|--|--|\n|x|y|\n\nLast line here";
    const formatted =
      "The cat sat.\nThe dog ran.\n\n| a | b |\n| --- | --- |\n| x | y |\n\nLast line here\n";
    for (const [before, after] of [
      ["The cat", "  sat."],
      ["sat.  The ", "dog"],
      ["The d", "og ran"],
      ["|x", "|y|"],
      ["Last li", "ne here"],
      ["Last line here", ""],
    ]) {
      const caret = doc.indexOf(before + after) + before.length;
      const view = createEditor(doc, caret);
      await formatDocument(view, formatterTo(view, formatted));
      assert.equal(view.state.doc.toString(), formatted);
      const { head } = view.state.selection.main;
      const letters = (text: string): string => text.replaceAll(/[\s|-]/gu, "");
      assert.equal(
        letters(formatted.slice(0, head)),
        letters(doc.slice(0, caret)),
        `the caret after "${before}"`,
      );
    }
  });

  it("leaves the document untouched and creates no undo step when the formatter reports it is absent", async function () {
    const doc = "The cat sat.\n";
    const view = createEditor(doc);
    const absent: MarkdownFormatter = async () => ({
      ok: false,
      kind: "flowmark-absent",
      message: "flowmark not found",
    });

    const result = await formatDocument(view, absent);

    assert.deepEqual(
      result,
      { ok: false, kind: "flowmark-absent", message: "flowmark not found" },
      "the typed failure must be surfaced, not swallowed",
    );
    assert.equal(view.state.doc.toString(), doc, "a failed format must not mutate the buffer");
    assert.equal(undo(view), false, "a failed format must not push an undo step");
  });

  it("does not push an undo step when the formatted output is identical to the buffer", async function () {
    const doc = "Already normalized.\n";
    const view = createEditor(doc);

    const result = await formatDocument(view, formatterTo(view, doc));

    assert.equal(result.ok, true);
    assert.equal(view.state.doc.toString(), doc);
    assert.equal(undo(view), false, "a no-op format must not pollute the undo history");
  });
});
