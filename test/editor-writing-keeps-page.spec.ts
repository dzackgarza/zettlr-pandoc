/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The page while the author writes
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A letter changes the line that it is typed in. The boxes,
 *                  bullets and checkboxes below it are the same elements as
 *                  before, and a click on one of them acts on its present
 *                  place in the text.
 *
 * END HEADER
 */

import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { renderBlockquotes } from "@dzack/pandoc-editor/renderers/render-blockquotes";
import { renderEmphasis } from "@dzack/pandoc-editor/renderers/render-emphasis";
import { headingGutter } from "@dzack/pandoc-editor/renderers/render-headings";
import { renderTasks } from "@dzack/pandoc-editor/renderers/render-tasks";
import { strict as assert } from "assert";
import { renderPandoc } from "source/common/modules/markdown-editor/renderers/render-pandoc-div-span";
import { configField } from "source/common/modules/markdown-editor/util/configuration";

const DOCUMENT = `Let L be a lattice

::: {.theorem title="Existence"}
There is one.
It has rank two.

::: {.proof}
Take the first.
Its genus is known.
:::
:::

::: {.theorem title="Uniqueness"}
There is at most one.
:::

::: {.proof}
Take the second.
:::

::: {.proof}
Take the third.
:::

## A section

> A quotation.

- [ ] Compute the genus
- [ ] Compute the group

The end.
`;

describe("Editor changes only the line that the author writes in", function () {
  let view: EditorView;

  function open(doc: string, anchor: number): EditorView {
    const opened = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor },
        extensions: [
          configField,
          markdownParser(),
          renderPandoc,
          renderEmphasis,
          renderBlockquotes,
          renderTasks,
          headingGutter,
        ],
      }),
      parent: document.body,
    });
    assert.ok(forceParsing(opened, doc.length, 5000));
    return opened;
  }

  beforeEach(async function () {
    view = open(DOCUMENT, DOCUMENT.indexOf("\n"));
    // The marks in the margin follow the text in an idle moment.
    await new Promise((resolve) => requestIdleCallback(resolve));
  });

  afterEach(function () {
    view.destroy();
    document.body.replaceChildren();
  });

  function write(text: string): void {
    for (const letter of text) {
      view.dispatch(view.state.replaceSelection(letter));
      assert.ok(forceParsing(view, view.state.doc.length, 5000));
    }
  }

  it("keeps each box, bullet, checkbox and line below", function () {
    const below = (): Element[] =>
      [...view.contentDOM.querySelectorAll("*"), ...headingMarks()].filter(
        (element) => element.closest(".cm-line") !== view.contentDOM.querySelector(".cm-line"),
      );
    const headingMarks = (): Element[] => [
      ...view.dom.querySelectorAll(".cm-heading-gutter .cm-gutterElement > *"),
    ];
    const before = below();
    // The first is the hidden one that holds the width of the gutter.
    assert.deepEqual(
      headingMarks().map((mark) => mark.textContent),
      ["h1", "h2"],
    );
    assert.equal(view.dom.querySelectorAll("pandoc-div-wrapper").length, 5);
    assert.equal(view.dom.querySelectorAll("blockquote-wrapper").length, 1);

    const moved: string[] = [];
    const observer = new MutationObserver(() => {});
    observer.observe(view.dom, { childList: true, subtree: true });
    write(" of rank two");
    for (const record of observer.takeRecords()) {
      for (const node of record.removedNodes) {
        if (before.includes(node as Element)) {
          moved.push((node as Element).outerHTML);
        }
      }
    }
    observer.disconnect();

    assert.deepEqual(moved, []);
    const after = below();
    assert.equal(after.length, before.length);
    assert.ok(after.every((element, index) => element === before[index]));
  });

  it("keeps the lines in a box in the page while the cursor enters and leaves it", function () {
    const lineOf = (text: string): Element | undefined =>
      [...view.contentDOM.querySelectorAll(".cm-line")].find((line) => line.textContent === text);
    const inside = ["It has rank two.", "Its genus is known."].map((text) => {
      const line = lineOf(text);
      assert.ok(line !== undefined);
      return line;
    });
    const box = inside[0].parentElement;
    assert.ok(box !== null);
    const observer = new MutationObserver(() => {});
    observer.observe(view.dom, { childList: true, subtree: true });

    const states: Array<string | null> = [];
    for (const text of [
      "It has rank two.",
      "Its genus is known.",
      "The end.",
      "It has rank two.",
    ]) {
      view.dispatch({ selection: { anchor: DOCUMENT.indexOf(text) } });
      states.push(box.getAttribute("data-pandoc-div-state"));
      assert.ok(lineOf("It has rank two.") === inside[0], text);
      assert.ok(lineOf("Its genus is known.") === inside[1], text);
      assert.ok(inside[0].parentElement === box, text);
    }
    assert.deepEqual(states, ["active", "ancestor", "inactive", "active"]);

    const moved = observer
      .takeRecords()
      .flatMap((record) => [...record.removedNodes])
      .filter((node) => inside.some((line) => node.contains(line)));
    observer.disconnect();
    assert.equal(moved.length, 0);
  });

  it("shows the page that an editor shows that is opened on the text", function () {
    // The cursor goes through the document, and on each third line that line goes.
    view.dispatch({ selection: { anchor: 0 } });
    for (let step = 0; view.state.selection.main.head < view.state.doc.length; step++) {
      const { doc, selection } = view.state;
      const line = doc.lineAt(selection.main.head);
      const next = Math.min(line.to + 1, doc.length);
      view.dispatch(
        step % 3 === 2 && next > line.from
          ? { changes: { from: line.from, to: next }, selection: { anchor: line.from } }
          : { selection: { anchor: next } },
      );
      assert.ok(forceParsing(view, view.state.doc.length, 5000));
      const opened = open(view.state.doc.toString(), view.state.selection.main.head);
      assert.equal(view.contentDOM.innerHTML, opened.contentDOM.innerHTML, `step ${step}`);
      opened.destroy();
    }
  });

  it("opens the source of the box whose label is chosen", function () {
    write(" of rank two");
    const labels = view.dom.querySelectorAll('pandoc-div-open-wrapper[role="button"]');
    const label = labels[2];
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.equal(
      view.state.doc.lineAt(view.state.selection.main.head).text,
      '::: {.theorem title="Uniqueness"}',
    );
  });

  it("ticks the checkbox that is clicked", function () {
    write(" of rank two");
    const boxes = view.dom.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    assert.equal(boxes.length, 2);
    boxes[1].click();
    assert.equal(
      view.state.doc.toString(),
      DOCUMENT.replace("lattice", "lattice of rank two").replace(
        "- [ ] Compute the group",
        "- [x] Compute the group",
      ),
    );
  });
});
