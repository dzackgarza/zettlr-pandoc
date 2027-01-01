/**
 * An author who changes the label of a definition is offered the rename of its
 * uses when the caret leaves the label, and not before, and not for a label
 * that did not exist until then. The offer takes no key that means something
 * in the text (#340).
 */

import { history, redo, undo } from "@codemirror/commands";
import { EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import referenceRenameOffer, {
  type ReferenceRenameIntent,
  renameOfferDone,
  renameOffers,
  takeRenameOffer,
} from "source/common/modules/markdown-editor/plugins/reference-rename-offer";

const PATH = "/tmp/labels.md";

function editor(doc: string) {
  const taken: ReferenceRenameIntent[] = [];
  const extensions = [
    markdownParser(),
    history(),
    referenceRenameOffer({ documentPath: PATH, onRename: (intent) => taken.push(intent) }),
  ];
  const view = new EditorView({ state: EditorState.create({ doc, extensions }) });
  const named = (offers: readonly Omit<ReferenceRenameIntent, "documentPath">[]) =>
    offers.map(({ oldKey, newKey, range }) => {
      const source = view.state.sliceDoc(range.from, range.to);
      return `${oldKey} -> ${newKey} at ${source}`;
    });
  return {
    view,
    offers: () => named(renameOffers(view.state)),
    taken: () => named(taken),
    leave() {
      view.dispatch({ selection: { anchor: 0 } });
    },
    type(at: number, text: string) {
      for (const [index, char] of [...text].entries()) {
        view.dispatch({
          changes: { from: at + index, insert: char },
          selection: { anchor: at + index + 1 },
          userEvent: "input.type",
        });
      }
    },
  };
}

const LABELS: Record<string, [doc: string, key: string]> = {
  heading: ["Text.\n\n# Title {#sec:one}\n", "sec:one"],
  "theorem in a div": [
    "Text.\n\n:::: {.wrapper}\n\nBefore.\n\n::: {.theorem #thm:one}\nBody.\n:::\n\n::::\n",
    "thm:one",
  ],
  equation: ["Text.\n\n$$x = y$$ {#eq:one}\n", "eq:one"],
  "code block": ["Text.\n\n```{.python #lst:one}\npass\n```\n", "lst:one"],
  "figure in a list": ["Text.\n\n- Item\n\n  ![Alt](a.png){#fig:one}\n", "fig:one"],
  "table caption": ["Text.\n\n| a |\n|---|\n| b |\n\n: Caption {#tbl:one}\n", "tbl:one"],
};

const HEADING = LABELS.heading[0];
const END = HEADING.indexOf("sec:one") + "sec:one".length;

describe("Offer to rename a changed definition label", function () {
  for (const [name, [doc, key]] of Object.entries(LABELS)) {
    it(`stands when the caret has left the changed label: ${name}`, function () {
      const scene = editor(doc);
      scene.type(doc.indexOf(key) + key.length, "more");
      assert.deepEqual(scene.offers(), []);
      scene.leave();
      assert.deepEqual(scene.offers(), [`${key} -> ${key}more at #${key}more`]);
    });
  }

  it("leaves every key to the text, and stands until it is taken", function () {
    const scene = editor(`${HEADING}\nNext.\n`);
    scene.type(END, "x");
    const end = scene.view.state.doc.length;
    scene.view.dispatch({ selection: { anchor: end } });
    scene.type(end, "A new sentence. \n\n");

    assert.equal(
      scene.view.state.doc.toString(),
      `${HEADING.replace("sec:one", "sec:onex")}\nNext.\nA new sentence. \n\n`,
    );
    assert.deepEqual(scene.offers(), ["sec:one -> sec:onex at #sec:onex"]);
    assert.deepEqual(scene.taken(), []);

    assert.equal(takeRenameOffer(scene.view), true);
    assert.deepEqual(scene.taken(), ["sec:one -> sec:onex at #sec:onex"]);
  });

  it("is taken by a press of its button, which leaves the keyboard in the text", function () {
    const scene = editor(HEADING);
    scene.type(END, "x");
    scene.leave();
    const button = scene.view.contentDOM.querySelector<HTMLElement>(
      "button.reference-rename-offer",
    );
    assert.ok(button !== null);
    const press = new window.MouseEvent("mousedown", { bubbles: true, cancelable: true });
    button.dispatchEvent(press);
    button.click();
    assert.equal(press.defaultPrevented, true);
    assert.equal(button.tabIndex, -1);
    assert.deepEqual(scene.taken(), ["sec:one -> sec:onex at #sec:onex"]);
  });

  it("is not there when the author restores the label, by hand or by undo", function () {
    const scene = editor(HEADING);
    scene.type(END, "x");
    scene.view.dispatch({ changes: { from: END, to: END + 1 } });
    scene.leave();
    assert.deepEqual(scene.offers(), []);

    scene.type(END, "y");
    scene.leave();
    assert.equal(scene.offers().length, 1);
    undo(scene.view);
    scene.leave();
    assert.equal(scene.view.state.doc.toString(), HEADING);
    assert.deepEqual(scene.offers(), []);
  });

  it("knows the old label when the author replaces all of it", function () {
    const scene = editor(HEADING);
    const from = HEADING.indexOf("sec:one");
    scene.view.dispatch({
      changes: { from, to: from + "sec:one".length },
      selection: { anchor: from },
    });
    scene.type(from, "sec:two");
    scene.leave();
    assert.deepEqual(scene.offers(), ["sec:one -> sec:two at #sec:two"]);
  });

  it("is not there for a label that the author writes", function () {
    const doc = "Text.\n\n# Title {}\n";
    const scene = editor(doc);
    scene.type(doc.indexOf("}"), "#sec:new");
    scene.leave();
    assert.deepEqual(scene.offers(), []);
    assert.equal(takeRenameOffer(scene.view), false);
  });

  it("is not there for a change of another window", function () {
    const scene = editor(HEADING);
    scene.view.dispatch({ selection: { anchor: END } });
    scene.view.dispatch({
      changes: { from: END, insert: "x" },
      annotations: Transaction.remote.of(true),
    });
    scene.leave();
    assert.deepEqual(scene.offers(), []);
  });

  it("is one offer from the first label after a second change", function () {
    const scene = editor(HEADING);
    scene.type(END, "a");
    scene.leave();
    scene.type(END + 1, "b");
    assert.deepEqual(scene.offers(), [], "the caret is in the label again");
    scene.leave();
    assert.deepEqual(scene.offers(), ["sec:one -> sec:oneab at #sec:oneab"]);
  });

  it("goes when its rename is done, and a later change offers the rename of the new label", function () {
    const scene = editor(HEADING);
    scene.type(END, "a");
    scene.leave();
    scene.view.dispatch({ effects: renameOfferDone("sec:one", "step") });
    assert.deepEqual(scene.offers(), []);
    scene.type(END + 1, "b");
    scene.leave();
    assert.deepEqual(scene.offers(), ["sec:onea -> sec:oneab at #sec:oneab"]);
  });

  it("stays with the edit when the tab is hidden and shown", function () {
    const scene = editor(HEADING);
    scene.type(END, "x");
    const hidden = scene.view.state;
    scene.view.setState(EditorState.create({ doc: "Another document" }));
    scene.view.setState(hidden);
    scene.leave();
    assert.deepEqual(scene.offers(), ["sec:one -> sec:onex at #sec:onex"]);
  });

  it("does not come back with a redo of the edit that begins outside the label", function () {
    const scene = editor(HEADING);
    scene.type(END, "x");
    scene.leave();
    undo(scene.view);
    scene.leave();
    redo(scene.view);
    scene.leave();
    assert.deepEqual(scene.offers(), ["sec:one -> sec:onex at #sec:onex"]);
  });
});
