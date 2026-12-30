/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor word count tests
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     The editor counts a document block by block. These tests
 *                  state that its counts are the counts of the document and
 *                  of a selection, before and after edits. Each test runs
 *                  with a parser that ends within its time and with a parser
 *                  that is behind when the state is made (#229).
 *
 * END HEADER
 */

import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import { countDocument, countRange } from "source/common/modules/markdown-editor/util/word-count";
import { countAll } from "source/common/util/counter";
import { withParserTimePassed, withParserTimeStopped } from "./parser-clock";

const DOC = `---
title: "A title"
keywords:
  - one
---

# First heading

A paragraph with *emphasis*, a [link](https://example.com "and a title") and
a second line with \`code\` in it.

* one item
* another item with **strong words**

::: {.theorem #thm:main}
Every statement of the theorem has words.
:::

| Name  | Value |
|-------|-------|
| alpha | one   |

> A quotation that spans
> two lines.

## Second heading

The last paragraph.
`;

type ParserClock = <T>(run: () => T) => T;

function parsed(doc: string, clock: ParserClock): EditorState {
  const state = clock(() => EditorState.create({ doc, extensions: [markdownParser()] }));
  assert.ok(
    ensureSyntaxTree(state, doc.length, 5000) !== null,
    "the syntax tree must be fully parsed",
  );
  // ensureSyntaxTree completes the parse in the parse context of the state;
  // syntaxTree(state) is the tree of the 20 ms of the new state until a
  // transaction takes the tree of the context.
  return state.update({}).state;
}

function afterChange(
  state: EditorState,
  from: number,
  to: number,
  insert: string,
  clock: ParserClock,
): EditorState {
  const next = clock(() => state.update({ changes: { from, to, insert } }).state);
  assert.ok(
    ensureSyntaxTree(next, next.doc.length, 5000) !== null,
    "the syntax tree must be fully parsed",
  );
  return next.update({}).state;
}

const PARSERS: Array<[string, ParserClock]> = [
  ["a parser that ends within its time", withParserTimeStopped],
  ["a parser that is behind when the state is made", withParserTimePassed],
];

for (const [parser, clock] of PARSERS) {
  describe(`Editor word count with ${parser}`, function () {
    it("counts the words and characters of the document", function () {
      const state = parsed(DOC, clock);
      assert.deepEqual(countDocument(state, "en"), countAll(markdownToAST(DOC), "en"));
      assert.ok(countDocument(state, "en").words > 40);
    });

    it("counts the document that an edit made", function () {
      let state = parsed(DOC, clock);
      countDocument(state, "en");

      const paragraph = DOC.indexOf("A paragraph");
      state = afterChange(state, paragraph, paragraph, "Three new words. ", clock);
      const item = state.sliceDoc().indexOf("* another item");
      state = afterChange(state, item, item + "* another item".length, "* item", clock);
      state = afterChange(
        state,
        state.doc.length,
        state.doc.length,
        "\nOne more paragraph.\n",
        clock,
      );

      assert.deepEqual(countDocument(state, "en"), countAll(markdownToAST(state.sliceDoc()), "en"));
    });

    it("counts a selection", function () {
      const state = parsed(DOC, clock);
      const ranges: Array<[number, number]> = [
        [0, DOC.length],
        [DOC.indexOf("paragraph"), DOC.indexOf("emphasis") + 3],
        [DOC.indexOf("with *emphasis*"), DOC.indexOf("strong words") + 6],
        [DOC.indexOf("# First heading"), DOC.indexOf("## Second heading")],
        [DOC.indexOf("alpha"), DOC.indexOf("two lines") + 3],
        [DOC.indexOf("The last"), DOC.length],
      ];
      for (const [from, to] of ranges) {
        assert.deepEqual(
          countRange(state, "en", from, to),
          countAll(markdownToAST(DOC), "en", from, to),
          `the counts of ${from}-${to}`,
        );
      }
    });
  });
}
