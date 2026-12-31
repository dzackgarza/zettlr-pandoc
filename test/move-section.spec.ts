/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests for the moveSection function
 * CVM-Role:        TESTING
 * Maintainers:     Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file tests the moveSection function.
 *
 * END HEADER
 */

import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, Transaction } from "@codemirror/state";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { documentHeadings } from "@dzack/pandoc-editor/util/document-headings";
import { ok, strictEqual } from "assert";
import { moveSection } from "source/common/modules/markdown-editor/commands/move-section";
import { tocOf } from "source/common/modules/markdown-editor/util/table-of-contents";

const baseDocument = `\
# Section 1

This is the Section 1 body.

## Section 1.2

This is the Section 1.2 body.

# Section 2

This is the Section 2 body.

# Section 3

This is the Section 3 body.

## Section 3.1

This is the Section 3.1 body.

### Section 3.1.1

This is the Section 3.1.1 body.`;

const moveSectionTests = [
  {
    from: 1,
    to: 13,
    expected: `\
# Section 2

This is the Section 2 body.

# Section 1

This is the Section 1 body.

## Section 1.2

This is the Section 1.2 body.

# Section 3

This is the Section 3 body.

## Section 3.1

This is the Section 3.1 body.

### Section 3.1.1

This is the Section 3.1.1 body.`,
  },
  {
    from: 17,
    to: 5,
    expected: `\
# Section 1

This is the Section 1 body.

## Section 3.1

This is the Section 3.1 body.

### Section 3.1.1

This is the Section 3.1.1 body.

## Section 1.2

This is the Section 1.2 body.

# Section 2

This is the Section 2 body.

# Section 3

This is the Section 3 body.

`,
  },
  {
    from: 21,
    to: 9,
    expected: `\
# Section 1

This is the Section 1 body.

## Section 1.2

This is the Section 1.2 body.

### Section 3.1.1

This is the Section 3.1.1 body.

# Section 2

This is the Section 2 body.

# Section 3

This is the Section 3 body.

## Section 3.1

This is the Section 3.1 body.

`,
  },
  {
    from: 5,
    to: 17,
    expected: `\
# Section 1

This is the Section 1 body.

# Section 2

This is the Section 2 body.

# Section 3

This is the Section 3 body.

## Section 1.2

This is the Section 1.2 body.

## Section 3.1

This is the Section 3.1 body.

### Section 3.1.1

This is the Section 3.1.1 body.`,
  },
];

describe("MarkdownEditor#moveSection()", function () {
  moveSectionTests.forEach((test, idx) => {
    it(`Move Sections: Test ${idx + 1}`, function () {
      const state = EditorState.create({
        doc: baseDocument,
        extensions: [markdownParser()],
      });

      const tree = ensureSyntaxTree(state, baseDocument.length, 5000);
      ok(tree !== null);
      const toc = tocOf(
        state.doc,
        documentHeadings(state.doc, tree).map((heading) => ({ ...heading, number: "" })),
      );

      const { from, to, expected } = test;

      let wasDispatched = false;

      const dispatch = (tx: Transaction) => {
        wasDispatched = true;

        const contents = tx.newDoc.toString();
        strictEqual(contents, expected, "Sections were moved incorrectly.");
      };

      moveSection(toc, from, to)({ state, dispatch });

      strictEqual(wasDispatched, true, "A transaction must have been dispatched");
    });
  });
});
