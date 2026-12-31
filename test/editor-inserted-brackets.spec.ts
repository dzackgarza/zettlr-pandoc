/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the brackets the editor inserts
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     After text is typed letter by letter, the document holds
 *                  that text and no bracket that nobody typed.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { json } from "@codemirror/lang-json";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { StreamLanguage } from "@dzack/pandoc-editor/language";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import assert from "assert";
import { zettlrKeymap } from "source/common/modules/markdown-editor/keymaps";
import {
  bracketsOfText,
  insertedBrackets,
} from "source/common/modules/markdown-editor/plugins/inserted-brackets";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

const MARKDOWN = [markdownParser(), bracketsOfText];
const TEX = [StreamLanguage.define(stex), bracketsOfText];

describe("The brackets the editor inserts", function () {
  let view: EditorView;

  afterEach(function () {
    view.destroy();
  });

  function open(language: Extension = MARKDOWN): void {
    const config = getDefaultConfig();
    config.autocorrect.active = false;
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        extensions: [
          language,
          configField.init(() => config),
          zettlrKeymap([], config),
          insertedBrackets(),
        ],
      }),
    });
  }

  function press(key: string, keyCode: number): boolean {
    const Key = view.dom.ownerDocument.defaultView!.KeyboardEvent;
    return !view.contentDOM.dispatchEvent(
      new Key("keydown", { key, keyCode, bubbles: true, cancelable: true }),
    );
  }

  /** Types as the browser does: the keymap first, then the input handlers. */
  function type(text: string): void {
    for (const letter of text) {
      if (letter === "\n") {
        press("Enter", 13);
        continue;
      }
      if (letter === " " && press(" ", 32)) {
        continue;
      }
      const { from, to } = view.state.selection.main;
      const insert = () => view.state.update(view.state.replaceSelection(letter));
      if (
        !view.state
          .facet(EditorView.inputHandler)
          .some((handler) => handler(view, from, to, letter, insert))
      ) {
        view.dispatch(insert());
      }
    }
  }

  const doc = (): string => view.state.doc.toString();
  const place = (): string => {
    const { head } = view.state.selection.main;
    return `${doc().slice(0, head)}^${doc().slice(head)}`;
  };

  const TYPED = [
    "On $[a,b)$ we have",
    "On $(a,b]$ we have",
    "$\\left[ 0, 1 \\right)$ end",
    "$\\left( 0, 1 \\right]$ end",
    "$\\left[ 0, 1 \\right.$ end",
    "$\\left[ 0, 1 \\right|$ end",
    "$\\left\\{ x \\right.$ end",
    "$\\left\\{ x \\right\\}$ end",
    "$\\bigl[ 0, 1 \\bigr)$ end",
    "$]a,b[$ end",
    "$]a,b]$ end",
    "$]a,b[ \\cup ]c,d[$ end",
    "\\(]a,b[ \\cap [c,d]\\) end",
    "$$\nf(x)' = 1\n$$\nend",
    "$[(0,1],(2,3)]$ end",
    "$\\{[a,b)\\}$ end",
    "$\\frac{[a}{b)}$ end",
    "$f(x[1])$ end",
    "$f(x)' + g(x)''$ end",
    "\\[\na = b\n\\]\nThen.",
    "\\[\n\\sum_{i} (a_i)\n\\]\nThen.",
    "\\[a = b\\]\nThen.",
    "\\(a + (b)\\) end",
    "\\[ a \\\\[2pt] b \\] end",
    "\\[ \\{x\\} \\cap [0,1) \\] end",
    "[link](target.md) and [^1] and [[page]]",
    "[a \\] b](c.md)",
    "[0,1) in prose (see [1])",
    "{\na\n}\nend",
    '"a\nb"\nend',
    "`a[0)` end",
    '<div class="m2">\na\n</div>\nThen.',
    "<details>\n<summary>a</summary>\n\nb\n\n</details>\nThen.",
    "<div>\n<div>\na\n</div>\n</div>\nThen.",
    'a <span class="q">c</span> and <br> b',
  ];
  for (const text of TYPED) {
    it(`leaves ${JSON.stringify(text)} as it is typed`, function () {
      open();
      type(text);
      assert.equal(doc(), text);
    });
  }

  it("leaves TeX as it is typed", function () {
    open(TEX);
    const text = "\\section{A}\n\\[\n[a,b) \\cup \\{c\\}\n\\]\nOn \\(x\\).";
    type(text);
    assert.equal(doc().replaceAll(/^ +/gmu, ""), text);
  });

  it("closes a tag, and completes the closing tag of an open one", function () {
    open();
    type("<div>");
    assert.equal(place(), "<div>^</div>");
    view.dispatch({ changes: { from: 0, to: doc().length, insert: "<div>\na\n" } });
    view.dispatch({ selection: { anchor: doc().length } });
    type("</");
    assert.equal(place(), "<div>\na\n</div>^");
    type("div>");
    assert.equal(place(), "<div>\na\n</div>^");
  });

  it("closes a bracket of JSON on a later line", function () {
    open([json()]);
    type('{\n"a": [\n1\n]\n}');
    assert.deepEqual(JSON.parse(doc()), { a: [1] });
  });

  it("closes brackets as they are opened", function () {
    for (const [typed, expected] of [
      ["(", "(^)"],
      ["a [", "a [^]"],
      ["$\\frac{", "$\\frac{^}"],
      ["\\[", "\\[^\\]"],
      ["\\(", "\\(^\\)"],
      ["\\(\\{", "\\(\\{^\\}\\)"],
      ["\\(f(", "\\(f(^)\\)"],
      ["\\\\[", "\\\\[^]"],
      ['say "', 'say "^"'],
    ] as const) {
      open();
      type(typed);
      assert.equal(place(), expected);
      view.destroy();
    }
    open();
  });

  it("opens a line in an empty formula", function () {
    open();
    type("- one \\[\n");
    assert.equal(place(), "- one \\[\n  ^\n  \\]");
    type("a\n\\]");
    assert.equal(doc(), "- one \\[\n  a\n  \\]");
  });

  it("deletes an empty pair whole", function () {
    open();
    type("a \\[");
    press("Backspace", 8);
    assert.equal(place(), "a \\^");
  });

  it("leaves a bracket alone after the caret has left the pair", function () {
    open();
    type("[a");
    view.dispatch({ selection: { anchor: 0 } });
    view.dispatch({ selection: { anchor: 2 } });
    type(")");
    assert.equal(doc(), "[a)]");
  });
});
