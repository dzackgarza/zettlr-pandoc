/**
 * An author who changes the label of a definition is offered the rename of its
 * uses when the caret leaves the label, and not before, and not for a label
 * that did not exist until then.
 */

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import referenceKeyEditPrompt, {
  type ReferenceKeyEditPromptIntent,
} from "source/common/modules/markdown-editor/plugins/reference-key-edit-prompt";

const PATH = "/tmp/labels.md";

function editor(doc: string) {
  const intents: ReferenceKeyEditPromptIntent[] = [];
  const extensions = [
    markdownParser(),
    referenceKeyEditPrompt({ documentPath: PATH, onPrompt: (intent) => intents.push(intent) }),
  ];
  const view = new EditorView({ state: EditorState.create({ doc, extensions }) });
  return {
    view,
    async prompts() {
      await Promise.resolve();
      return intents.map(({ oldKey, newKey, range }) => {
        const source = view.state.sliceDoc(range.from, range.to);
        return `${oldKey} -> ${newKey} at ${source}`;
      });
    },
    leave() {
      view.dispatch({ selection: { anchor: 0 } });
    },
    type(at: number, text: string) {
      for (const [index, char] of [...text].entries()) {
        view.dispatch({
          changes: { from: at + index, insert: char },
          selection: { anchor: at + index + 1 },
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

describe("Prompt for a changed definition label", function () {
  for (const [name, [doc, key]] of Object.entries(LABELS)) {
    it(`asks once when the caret leaves the changed label: ${name}`, async function () {
      const scene = editor(doc);
      scene.type(doc.indexOf(key) + key.length, "more");
      assert.deepEqual(await scene.prompts(), []);
      scene.leave();
      scene.leave();
      assert.deepEqual(await scene.prompts(), [`${key} -> ${key}more at #${key}more`]);
    });
  }

  it("says nothing when the author restores the label", async function () {
    const doc = LABELS.heading[0];
    const scene = editor(doc);
    const end = doc.indexOf("sec:one") + "sec:one".length;
    scene.type(end, "x");
    scene.view.dispatch({ changes: { from: end, to: end + 1 } });
    scene.leave();
    assert.deepEqual(await scene.prompts(), []);
  });

  it("knows the old label when the author replaces all of it", async function () {
    const doc = LABELS.heading[0];
    const scene = editor(doc);
    const from = doc.indexOf("sec:one");
    scene.view.dispatch({
      changes: { from, to: from + "sec:one".length },
      selection: { anchor: from },
    });
    scene.type(from, "sec:two");
    scene.leave();
    assert.deepEqual(await scene.prompts(), ["sec:one -> sec:two at #sec:two"]);
  });

  it("says nothing about a label that the author writes", async function () {
    const doc = "Text.\n\n# Title {}\n";
    const scene = editor(doc);
    scene.type(doc.indexOf("}"), "#sec:new");
    scene.leave();
    assert.deepEqual(await scene.prompts(), []);
  });

  it("asks again after a second change", async function () {
    const doc = LABELS.heading[0];
    const scene = editor(doc);
    const end = doc.indexOf("sec:one") + "sec:one".length;
    scene.type(end, "a");
    scene.leave();
    scene.type(end + 1, "b");
    scene.leave();
    assert.deepEqual(await scene.prompts(), [
      "sec:one -> sec:onea at #sec:onea",
      "sec:onea -> sec:oneab at #sec:oneab",
    ]);
  });

  it("keeps an edit that is still open when the tab is hidden and shown", async function () {
    const doc = LABELS.heading[0];
    const scene = editor(doc);
    scene.type(doc.indexOf("sec:one") + "sec:one".length, "x");
    const hidden = scene.view.state;
    scene.view.setState(EditorState.create({ doc: "Another document" }));
    scene.view.setState(hidden);
    scene.leave();
    assert.deepEqual(await scene.prompts(), ["sec:one -> sec:onex at #sec:onex"]);
  });
});
