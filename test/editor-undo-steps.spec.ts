/**
 * What one undo takes back (#279): the last word with the space before it, the
 * last deleted word, or what was typed since the author paused, as in VS Code.
 */

import { strict as assert } from "node:assert";
import {
  deleteCharBackward,
  deleteGroupBackward,
  insertNewlineAndIndent,
  redo,
  undo,
} from "@codemirror/commands";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { handleAutocorrectSpace } from "source/common/modules/markdown-editor/commands/autocorrect";
import { undoHistory } from "source/common/modules/markdown-editor/util/undo-history";

/** An author at an editor: every act comes 100 ms after the last one. */
class Author {
  private time = 0;
  state: EditorState;

  constructor(doc = "") {
    this.state = EditorState.create({
      doc,
      selection: EditorSelection.cursor(doc.length),
      extensions: [undoHistory()],
    });
  }

  private readonly dispatch = (tr: Transaction): void => {
    this.time += 100;
    // `Transaction.time` of the command is the time of the test.
    this.state = this.state.update({
      changes: tr.changes,
      selection: tr.newSelection,
      userEvent: tr.annotation(Transaction.userEvent),
      annotations: Transaction.time.of(this.time),
    }).state;
  };

  type(text: string): this {
    for (const letter of text) {
      this.dispatch(
        this.state.update({ ...this.state.replaceSelection(letter), userEvent: "input.type" }),
      );
    }
    return this;
  }

  run(command: typeof deleteCharBackward, times = 1): this {
    for (let i = 0; i < times; i++) {
      command({ state: this.state, dispatch: this.dispatch } as never);
    }
    return this;
  }

  undo(times = 1): string {
    for (let i = 0; i < times; i++) {
      undo({ state: this.state, dispatch: (tr) => (this.state = tr.state) });
    }
    return this.state.doc.toString();
  }

  redo(): string {
    redo({ state: this.state, dispatch: (tr) => (this.state = tr.state) });
    return this.state.doc.toString();
  }
}

describe("One undo", function () {
  it("takes back one word of a sentence that was typed without a pause", function () {
    const author = new Author().type("every even lattice");
    assert.equal(author.undo(), "every even");
    assert.equal(author.undo(), "every");
    assert.equal(author.undo(), "");
    assert.equal(author.redo(), "every");
  });

  it("takes back one word with the space before it, which the space key of the editor adds", function () {
    const author = new Author()
      .type("even")
      .run(handleAutocorrectSpace as never)
      .type("lattice");
    assert.equal(author.undo(), "even");
    assert.equal(author.undo(), "");
  });

  it("brings back one deleted word", function () {
    const author = new Author("one two three four").run(deleteGroupBackward, 3);
    assert.equal(author.state.doc.toString(), "one ");
    assert.equal(author.undo(), "one two ");
    assert.equal(author.undo(), "one two three ");
    assert.equal(author.undo(), "one two three four");
  });

  it("brings back a run of deleted characters, and leaves the text typed before it", function () {
    const author = new Author("a ").type("latice").run(deleteCharBackward, 3);
    assert.equal(author.undo(), "a latice");
    assert.equal(author.undo(), "a ");
  });

  it("separates what was typed after a deletion from the deletion", function () {
    const author = new Author("latice").run(deleteCharBackward, 3).type("tice");
    assert.equal(author.undo(), "lat");
    assert.equal(author.undo(), "latice");
  });

  it("takes back a new line with the word typed on it", function () {
    const author = new Author()
      .type("one")
      .run(insertNewlineAndIndent as never)
      .type("two");
    assert.equal(author.undo(), "one");
  });

  it("reaches back further than a hundred words", function () {
    const author = new Author().type("word ".repeat(300).trim());
    assert.equal(author.undo(299), "word");
  });
});
