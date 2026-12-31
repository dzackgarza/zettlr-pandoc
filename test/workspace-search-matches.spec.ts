/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Marks of the workspace search in an open document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The marks follow the text of the editor. Letters that the
 *                  author types stay in the document, also when it became
 *                  shorter than the text that the search read (#306).
 *
 * END HEADER
 */

import assert from "node:assert/strict";
import { history, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  workspaceSearchEffect,
  workspaceSearchMatches,
} from "source/common/modules/markdown-editor/plugins/workspace-search-matches";

describe("The marks of the workspace search in an open document", function () {
  let view: EditorView;

  beforeEach(function () {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: "A lattice.\n",
        extensions: [history(), workspaceSearchMatches],
      }),
    });
  });

  afterEach(function () {
    view.destroy();
  });

  const marked = (): string[] =>
    [...view.contentDOM.querySelectorAll(".cm-selectionMatch")].map(
      ({ textContent }) => textContent,
    );

  const insert = (text: string): void => {
    view.dispatch({ changes: { from: view.state.doc.length, insert: text }, userEvent: "input" });
  };

  it("stay on the matches while the text changes, and no letter is lost", function () {
    insert("Another lattice here.");
    view.dispatch({ effects: workspaceSearchEffect.of(/lattice/gi) });
    assert.deepEqual(marked(), ["lattice", "lattice"]);

    undo(view);
    assert.deepEqual(marked(), ["lattice"]);

    insert("NO Lattice");
    assert.equal(view.state.doc.toString(), "A lattice.\nNO Lattice");
    assert.deepEqual(marked(), ["lattice", "Lattice"]);
  });

  it("go away with the results", function () {
    view.dispatch({ effects: workspaceSearchEffect.of(/lattice/g) });
    view.dispatch({ effects: workspaceSearchEffect.of(null) });
    assert.deepEqual(marked(), []);
  });

  it("follow an expression for the start and the end of a line", function () {
    insert("lattice\nlattice end");
    view.dispatch({ effects: workspaceSearchEffect.of(/^lattice$/gm) });
    assert.deepEqual(marked(), ["lattice"]);
  });
});
