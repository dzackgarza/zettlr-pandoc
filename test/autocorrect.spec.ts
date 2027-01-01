/**
 * What the file holds after an author types with autocorrect on (#318): in prose
 * the replacements of the table, and the typed characters in everything else.
 */

import { strict as assert } from "node:assert";
import { EditorState, type Transaction } from "@codemirror/state";
import autocorrectReplacements from "@dzack/pandoc-editor/autocorrect-replacements.json";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import {
  handleAutocorrectEnter,
  handleAutocorrectSpace,
  handleQuote,
} from "source/common/modules/markdown-editor/commands/autocorrect";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

/**
 * Types the letters one by one with the keys of the editor at the end of a
 * document, and returns the text of the file.
 */
function typed(text: string, autocorrect = {}, doc = ""): string {
  const config = getDefaultConfig();
  Object.assign(config.autocorrect, {
    active: true,
    replacements: autocorrectReplacements,
    ...autocorrect,
  });
  let state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [markdownParser(), configField.init(() => config)],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction | object) {
      state = state.update(tr).state;
    },
  };
  for (const letter of text) {
    if (letter === " ") {
      handleAutocorrectSpace(view as never);
    } else if (letter === "\n") {
      handleAutocorrectEnter(view as never);
    } else if (letter === '"' || letter === "'") {
      handleQuote(letter)(view as never);
    } else {
      view.dispatch({ ...state.replaceSelection(letter), userEvent: "input.type" });
    }
  }
  return state.doc.toString();
}

describe("Autocorrect", function () {
  it("replaces the keys of its table in prose", function () {
    for (const [keys, file] of [
      ["a -- b ", "a – b "],
      ["a--- b ", "a— b "],
      ["and so on... ", "and so on… "],
      ["a -> b --> c ", "a -> b → c "],
      ["10 km2 or 10km2 ", "10 km² or 10km² "],
      ["see (c) x ", "see © x "],
      ['1/2 (1/2 of *1/2 and "3/4 ', '½ (½ of *½ and "¾ '],
      ["1.5 m2 or 1.5m2 ", "1.5 m² or 1.5m² "],
      ["and/or... ", "and/or… "],
      ["*a -- b* ", "*a – b* "],
      ["[a -- b](x.md) ", "[a – b](x.md) "],
      ["`x` -- y ", "`x` – y "],
      ["$x$ -- y ", "$x$ – y "],
      ["see @a -- y ", "see @a – y "],
      ["$$\nx\n$$\n\na -- b ", "$$\nx\n$$\n\na – b "],
      // An amount of money begins no formula, and a formula may follow it.
      ["a $5 note -- b ", "a $5 note – b "],
      ["from $20,000, and more\nor ($5) here -- b ", "from $20,000, and more\nor ($5) here – b "],
      ["a $5 note and $x$ -- y ", "a $5 note and $x$ – y "],
    ]) {
      assert.equal(typed(keys), file);
    }
  });

  it("replaces the last word of a list item when Enter continues the list", function () {
    assert.equal(typed("- a ...\nb"), "- a …\n- b");
    assert.equal(typed("> a ...\nb"), "> a …\n> b");
  });

  it("leaves a word alone that only ends in a key", function () {
    for (const keys of ["item2 form3 lem2 ", "11/2 ", "x1/2 ", "h2-m2 ", "a_m2 "]) {
      assert.equal(typed(keys), keys);
    }
    assert.equal(typed("item2 ", { replacePartsOfWords: true }), "item² ");
  });

  const SOURCES: Record<string, string[]> = {
    "a citation": ["see @thm2 and ", "[see @m3; @lem2 and ", "[@thm2 -- b] "],
    "an attribute": [
      '::: {.thm2 #m2 k="a--b"} ',
      "::: {.x #y .m2 ",
      '::: {.x k="a -- b"}\na\n:::\n',
      "::: thm2 ",
      "[x]{#eq:m2 } y ",
      'a [b]{.m2 k="1/2"} x ',
      "# a {#b .m2 } ",
      "![a](b.png){width=1/2 } ",
    ],
    "a tag": ["a #item2 x ", "a #m2 x "],
    "the path of a file": [
      "in src/1/2 x ",
      "in ~/.m2 x ",
      "in ../notes/km2 x ",
      "in C:\\data\\m3 x ",
      "in /srv/v1/2\n",
      "in packages/... x ",
      "in app/(c) x ",
    ],
    "an address": [
      "see e.org/km2 x ",
      "see http://e.org/km2 x ",
      "see www.e.org/a-- x ",
      "[a](b-- c",
      "[a]: http://e.org/km2 x",
      "<http://e.org/km2 ",
      "[[a -- b]] ",
    ],
    "a comment": ["word <!-- a --> x ", "word <!-- a -- b m2 ", "<!-- a\n\nb -- c --> "],
    code: ["`a -> b -- m2 1/2` x ", "``a ` -- b`` x ", "```\na -- b m2 \n```\n", "    a -- b "],
    "a formula": [
      "$$\na --> b != m2\n$$\n",
      "$a --> b != m2$ x ",
      "$2 -- x$ and $10 m2 ",
      "a $5 note and $x -- y m2 ",
      "\\(a -- m2 \\) x ",
      "\\[\na -- m2 \n\\] ",
    ],
    TeX: [
      "\\begin{align*}\na &= m2 \\\\\nb &-- 1/2 c\n\\end{align*}\n",
      "\\begin{tikzpicture}\n\\draw[->] (0,0) -- (1,1);\n\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n",
      "a \\emph{b -- c m2 } x ",
      "a \\emph{\\textbf{b -- c} -- d} x ",
      "\\newcommand{\\a}{b -- c} ",
    ],
    "an HTML tag": ['a <span class="a -- b">c</span> ', '<div class="a -- b">\n'],
    "front matter": ["---\ntitle: a -- b\n---\n", "---\n"],
    "the line of a heading, a rule or a table": [
      "Title\n-----\n",
      "\n---\n",
      "a   b\n--- ---\n",
      "| a | b |\n| -- | -- |\n",
      "----- -----\n",
    ],
  };
  for (const [name, texts] of Object.entries(SOURCES)) {
    it(`leaves ${name} as it is typed`, function () {
      for (const text of texts) {
        assert.equal(typed(text), text);
      }
    });
  }

  it("leaves a formula in a list and in a quotation as it is typed", function () {
    const list = "- a\n\n  $$\n  ";
    assert.equal(typed("a -- m2 ", {}, list), `${list}a -- m2 `);
    assert.equal(typed("> $$\na -- m2 "), "> $$\n> a -- m2 ");
  });

  it("types curly quotes in prose and straight ones in everything else", function () {
    const magicQuotes = { primary: "“…”", secondary: "‘…’" };
    for (const [keys, file] of [
      ['a "b" c\'s', "a “b” c’s"],
      ['"see @thm2"', "“see @thm2”"],
      ['the "`x`"', "the “`x`”"],
      ['[b]{k="c"}', '[b]{k="c"}'],
      ["$f'$ and $$f'", "$f'$ and $$f'"],
      ['`a "b"', '`a "b"'],
      ['a `"b"` and ``"c"``', 'a `"b"` and ``"c"``'],
      ["$'$ and `x` @a's", "$'$ and `x` @a’s"],
      ['```\na "b"', '```\na "b"'],
      ['<span class="a"', '<span class="a"'],
      ["\\emph{it's", "\\emph{it's"],
    ]) {
      assert.equal(typed(keys, { magicQuotes }), file);
    }
  });

  it("leaves the text of another language alone", function () {
    const config = getDefaultConfig();
    Object.assign(config.autocorrect, { active: true, replacements: autocorrectReplacements });
    let state = EditorState.create({
      doc: "a --",
      selection: { anchor: 4 },
      extensions: [configField.init(() => config)],
    });
    const dispatch = (tr: Transaction): void => {
      state = state.update(tr as object).state;
    };
    handleAutocorrectSpace({
      get state() {
        return state;
      },
      dispatch,
    } as never);
    assert.equal(state.doc.toString(), "a -- ");
  });
});
