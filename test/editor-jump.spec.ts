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
 *
 * END HEADER
 */

import assert from "node:assert/strict";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { footnoteGutter } from "source/common/modules/markdown-editor/plugins/footnote-gutter";
import { jumpTarget } from "source/common/modules/markdown-editor/plugins/jump";
import { footnoteBody } from "source/common/modules/markdown-editor/util/reference-navigation";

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
