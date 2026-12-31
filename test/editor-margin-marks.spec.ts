import { codeFolding, forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { foldGutter } from "@dzack/pandoc-editor/plugins/fold-gutter";
import { headingGutter } from "@dzack/pandoc-editor/renderers/render-headings";
import { strict as assert } from "assert";
import { markdownFolding } from "source/common/modules/markdown-editor/code-folding/markdown";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { idlePeriod } from "./idle-period";

const DOCUMENT = "Lattices are free modules.\n\n# Discriminants\n\nThe form is even.\n";

describe("The margin of the editor", function () {
  let view: EditorView;

  beforeEach(function () {
    view = new EditorView({
      state: EditorState.create({
        doc: DOCUMENT,
        extensions: [
          configField,
          markdownParser(),
          codeFolding(),
          markdownFolding,
          foldGutter,
          headingGutter,
        ],
      }),
      parent: document.body,
    });
    assert.ok(forceParsing(view, DOCUMENT.length, 5000));
  });

  afterEach(function () {
    view.destroy();
    document.body.replaceChildren();
  });

  /** The signs of a gutter without the hidden one that holds its width. */
  function signs(gutter: string): HTMLElement[] {
    return [...view.dom.querySelectorAll<HTMLElement>(`.${gutter} .cm-gutterElement > *`)].slice(1);
  }

  function shown(gutter: string): Array<string | null> {
    return signs(gutter).map((sign) => sign.textContent);
  }

  function write(position: number, text: string): void {
    view.dispatch({ changes: { from: position, insert: text } });
    assert.ok(forceParsing(view, view.state.doc.length, 5000));
  }

  it("shows the level and the fold arrow of a heading that the author writes", async function () {
    await idlePeriod();
    assert.deepEqual(shown("cm-heading-gutter"), ["h1"]);
    write(view.state.doc.length, "\n## Isotropic groups\n\nEach one is an overlattice.\n");
    await idlePeriod();
    assert.deepEqual(shown("cm-heading-gutter"), ["h1", "h2"]);
    assert.deepEqual(shown("cm-foldGutter"), ["⌄", "⌄"]);
  });

  it("shows the new level of a heading", async function () {
    write(view.state.doc.toString().indexOf("# "), "##");
    await idlePeriod();
    assert.deepEqual(shown("cm-heading-gutter"), ["h3"]);
  });

  it("folds the section at a press on the arrow and opens it at the next", async function () {
    await idlePeriod();
    const press = async (): Promise<void> => {
      signs("cm-foldGutter")[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await idlePeriod();
    };
    view.lineBlockAtHeight = () => view.lineBlockAt(DOCUMENT.indexOf("# "));
    await press();
    assert.doesNotMatch(view.contentDOM.textContent ?? "", /The form is even/);
    assert.deepEqual(shown("cm-foldGutter"), ["›"]);
    await press();
    assert.match(view.contentDOM.textContent ?? "", /The form is even/);
    assert.deepEqual(shown("cm-foldGutter"), ["⌄"]);
  });
});
