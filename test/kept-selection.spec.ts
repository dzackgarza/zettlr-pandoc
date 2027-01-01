/**
 * Where a text goes that arrives later than the author asked for it (#338).
 */

import "./provision-renderer-window-seams";
import { strict as assert } from "node:assert";
import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { mdPasteDropHandlers } from "source/common/modules/markdown-editor/plugins/md-paste-drop-handlers";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import { keepNode, keepSelection } from "source/common/modules/markdown-editor/util/kept-selection";

/** An editor for the text, in which `^` marks both ends of the selection. */
function editorFor(marked: string): EditorView {
  const [before, selected = "", after = ""] = marked.split("^");
  return new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: before + selected + after,
      selection: { anchor: before.length, head: before.length + selected.length },
      extensions: [
        markdownParser(),
        configField.init(() => getDefaultConfig()),
        EditorView.domEventHandlers(mdPasteDropHandlers),
      ],
    }),
  });
}

/** The text with `^` at the caret. */
function shown({ state }: EditorView): string {
  const { from, to } = state.selection.main;
  assert.equal(from, to);
  return `${state.sliceDoc(0, from)}^${state.sliceDoc(from)}`;
}

function type(view: EditorView, text: string): void {
  for (const letter of text) {
    view.dispatch(view.state.replaceSelection(letter), { userEvent: "input.type" });
  }
}

/** Keeps the selection, lets the author go on, and writes `late` there. */
function afterwards(marked: string, goOn: (view: EditorView) => void, late = "LATE"): string {
  const view = editorFor(marked);
  const place = keepSelection(view);
  goOn(view);
  place.replace(late);
  const result = shown(view);
  view.destroy();
  return result;
}

const spec = (change: TransactionSpec) => (view: EditorView) => view.dispatch(change);

describe("A text that arrives later", function () {
  it("takes the caret along when the author waits for it", function () {
    assert.equal(
      afterwards("one ^^two", () => {}),
      "one LATE^two",
    );
    assert.equal(
      afterwards("one ^two^ three", () => {}),
      "one LATE^ three",
    );
  });

  it("comes before what the author typed meanwhile", function () {
    assert.equal(
      afterwards("one ^^two", (view) => type(view, "abc")),
      "one LATEabc^two",
    );
    assert.equal(
      afterwards("one ^two^ three", (view) => type(view, "abc")),
      "one LATEabc^ three",
    );
  });

  it("goes to its place when the author went elsewhere", function () {
    assert.equal(afterwards("one ^^two", spec({ selection: { anchor: 1 } })), "o^ne LATEtwo");
    assert.equal(
      afterwards("one ^two^ three", (view) => {
        view.dispatch({ changes: { from: 0, insert: "zero " }, selection: { anchor: 18 } });
        type(view, "!");
      }),
      "zero one LATE three!^",
    );
  });

  it("replaces nothing that the author changed", function () {
    assert.equal(
      afterwards(
        "one ^two^ three",
        spec({ changes: { from: 5, insert: "X" }, selection: { anchor: 6 } }),
      ),
      "one LATEtX^wo three",
    );
  });

  it("is dropped with its place", function () {
    const view = editorFor("one ^^two");
    const place = keepSelection(view);
    assert.ok(place.release()?.eq(EditorSelection.single(4)));
    place.replace("LATE");
    assert.equal(shown(view), "one ^two");
    view.destroy();
  });

  it("is the node of a menu, when the text changed elsewhere alone", function () {
    for (const [from, insert, places] of [
      [0, "zero ", [9]],
      [6, "X", []],
    ] as const) {
      const view = editorFor("one [two](a.md) three^^");
      const link = syntaxTree(view.state).resolveInner(4, 1).parent;
      assert.ok(link?.name === "Link");
      const kept = keepNode(view, link);
      view.dispatch({ changes: { from, insert } });
      kept.release();
      const acted: number[] = [];
      kept.act((node) => acted.push(node.from));
      assert.deepEqual(acted, places);
      view.destroy();
    }
  });

  it("is the Markdown of a pasted page, before the letters typed after it", async function () {
    const view = editorFor("one ^^ two");
    const event = new view.dom.ownerDocument.defaultView!.Event("paste", {
      bubbles: true,
      cancelable: true,
    });
    const clipboard: Record<string, string> = { "text/plain": "a b", "text/html": "a <b>b</b>" };
    Object.assign(event, {
      clipboardData: {
        types: Object.keys(clipboard),
        files: [],
        getData: (type: string) => clipboard[type] ?? "",
      },
    });
    view.contentDOM.dispatchEvent(event);
    type(view, "xyz");
    while (!view.state.doc.toString().includes("b")) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(shown(view), "one a **b**xyz^ two");
    view.destroy();
  });
});
