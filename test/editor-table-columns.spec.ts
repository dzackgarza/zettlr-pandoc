/**
 * The alignment of a table column is a part of the column: it goes where the
 * column goes, as in the Markdown mode of Emacs (#331).
 */

import "./provision-renderer-window-seams";
import { history, undo } from "@codemirror/commands";
import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import {
  addColAfter,
  addColBefore,
  deleteCol,
  swapNextCol,
  swapPrevCol,
} from "source/common/modules/markdown-editor/table-editor/commands/columns";
import {
  swapNextRow,
  swapPrevRow,
} from "source/common/modules/markdown-editor/table-editor/commands/rows";
import { setAlignment } from "source/common/modules/markdown-editor/table-editor/commands/tables";

const PIPES = "| a | bb | c |\n|:--|:--:|---:|\n| 1 | 2 | 3 |";

describe("The commands for table columns", function () {
  let view: EditorView;

  afterEach(function () {
    view.destroy();
  });

  /** Runs a command with the caret at the `^`, and shows where the caret is then. */
  function run(marked: string, ...commands: Array<(view: EditorView) => boolean>): string {
    const doc = marked.replace("^", "");
    view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: marked.indexOf("^") },
        extensions: [markdownParser(), history()],
      }),
    });
    for (const command of commands) {
      assert.ok(forceParsing(view, view.state.doc.length, 5000));
      assert.ok(command(view));
    }
    return shown();
  }

  function shown(): string {
    const { doc, selection } = view.state;
    return `${doc.sliceString(0, selection.main.head)}^${doc.sliceString(selection.main.head)}`;
  }

  it("move the alignment with its column", function () {
    const moved = "| bb | a | c |\n|:--:|:--|---:|\n| 2 | 1^ | 3 |";
    assert.equal(run(PIPES.replace("1", "1^"), swapNextCol), moved);
    undo(view);
    assert.equal(shown(), PIPES.replace("1", "1^"));
    view.destroy();
    assert.equal(run(moved, swapPrevCol), PIPES.replace("1", "1^"));
    view.destroy();
    assert.equal(
      run(PIPES.replace("a", "a^"), swapNextCol, swapNextCol),
      "| bb | c | a^ |\n|:--:|---:|:--|\n| 2 | 3 | 1 |",
    );
  });

  for (const [name, before, after] of [
    ["without outer pipes", "^a | b\n:-- | ---:\n1 | 2", " b|^a \n ---:|:-- \n 2|1 "],
    [
      "in the form of Emacs",
      "| ^a | b |\n|:--+--:|\n| 1 | 2 |",
      "| b | ^a |\n|--:+:--|\n| 2 | 1 |",
    ],
    [
      "in a list",
      "- | ^a | b |\n  |:--|--:|\n  | 1 | 2 |",
      "- | b | ^a |\n  |--:|:--|\n  | 2 | 1 |",
    ],
  ]) {
    it(`move the alignment in a table ${name}`, function () {
      assert.equal(run(before, swapNextCol), after);
    });
  }

  it("leave the alignment of the other columns to them", function () {
    assert.equal(
      run(PIPES.replace("1", "1^"), addColAfter),
      "| a |  | bb | c |\n|:--|--|:--:|---:|\n| 1 | ^ | 2 | 3 |",
    );
    view.destroy();
    assert.equal(
      run("- | a | b |\n  |:--|--:|\n  | 1 | 2^ |", addColBefore).replace("^", ""),
      "- | a |  | b |\n  |:--|--|--:|\n  | 1 |  | 2 |",
    );
    view.destroy();
    assert.equal(
      run("- | a | b |\n  |:--+--:|\n  | 1^ | 2 |", deleteCol).replace("^", ""),
      "- | b |\n  |--:|\n  | 2 |",
    );
    view.destroy();
    assert.equal(
      run("a | b\n:--|--:\n1 | 2^", setAlignment("center")).replace("^", ""),
      "a | b\n:--|:-:\n1 | 2",
    );
  });

  it("keep the caret in a row that moves over the row of dashes", function () {
    const head = "| 1^ | 2 |\n|:-------|---:|\n| long | b |";
    const row = "| long | b |\n|:-------|---:|\n| 1^ | 2 |";
    assert.equal(run(head, swapNextRow), row);
    view.destroy();
    assert.equal(run(row, swapPrevRow), head);
  });
});
