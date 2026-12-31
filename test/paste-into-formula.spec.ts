/**
 * What a paste puts into a formula, code and TeX (#318): the text of the
 * clipboard, and neither the Markdown of its formatting nor a link.
 */

import "./provision-renderer-window-seams";
import { strict as assert } from "node:assert";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { mdPasteDropHandlers } from "source/common/modules/markdown-editor/plugins/md-paste-drop-handlers";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

/** Pastes into the document, in which `^` marks both ends of the selection. */
function pasted(marked: string, clipboard: Record<string, string>): string {
  const [before, selected = "", after = ""] = marked.split("^");
  const view = new EditorView({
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
  const event = new view.dom.ownerDocument.defaultView!.Event("paste", {
    bubbles: true,
    cancelable: true,
  });
  Object.assign(event, {
    clipboardData: {
      types: Object.keys(clipboard),
      files: [],
      getData: (type: string) => clipboard[type] ?? "",
    },
  });
  view.contentDOM.dispatchEvent(event);
  const doc = view.state.doc.toString();
  view.destroy();
  return doc;
}

describe("A paste", function () {
  it("puts the text of formatted text into a formula, code and TeX", function () {
    const clipboard = { "text/plain": "a_1 * b_2", "text/html": "<i>a_1</i> * b_2" };
    for (const [document, expected] of [
      ["Let $x + ^^$ be", "Let $x + a_1 * b_2$ be"],
      ["Let $x + ^^", "Let $x + a_1 * b_2"],
      ["Use `^^` here", "Use `a_1 * b_2` here"],
      ["```\n^^\n```\n", "```\na_1 * b_2\n```\n"],
      ["\\begin{align*}\n^^\n\\end{align*}\n", "\\begin{align*}\na_1 * b_2\n\\end{align*}\n"],
    ]) {
      assert.equal(pasted(document, clipboard), expected);
    }
  });

  it("makes a link of selected prose, and replaces the selection elsewhere", function () {
    const clipboard = { "text/plain": "https://example.org/a" };
    assert.equal(pasted("see ^this^ now", clipboard), "see [this](https://example.org/a) now");
    assert.equal(
      pasted("\\draw[->] (0,0);\n\n\\begin{a}\n^this^\n\\end{a}\n", clipboard),
      "\\draw[->] (0,0);\n\n\\begin{a}\nhttps://example.org/a\n\\end{a}\n",
    );
    assert.equal(pasted("see [a](^this^) now", clipboard), "see [a](https://example.org/a) now");
  });
});
