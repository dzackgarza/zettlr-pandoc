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
import { deepStrictEqual, ok, strictEqual } from "assert";
import {
  moveSection,
  sameHeading,
  sectionLanding,
} from "source/common/modules/markdown-editor/commands/move-section";
import { type ToCEntry, tocOf } from "source/common/modules/markdown-editor/util/table-of-contents";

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

/** The state of a document, and its table of contents. */
function outlineOf(doc: string, caret = 0): { state: EditorState; toc: ToCEntry[] } {
  const state = EditorState.create({
    doc,
    selection: { anchor: caret },
    extensions: [markdownParser()],
  });
  const tree = ensureSyntaxTree(state, doc.length, 5000);
  ok(tree !== null);
  const headings = documentHeadings(state.doc, tree);
  return {
    state,
    toc: tocOf(
      state.doc,
      headings.map((heading) => ({ ...heading, number: "" })),
    ),
  };
}

describe("MarkdownEditor#moveSection()", function () {
  moveSectionTests.forEach((test, idx) => {
    it(`Move Sections: Test ${idx + 1}`, function () {
      const { state, toc } = outlineOf(baseDocument);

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

const outline = "# Aa\n\nText aa.\n\n## A1\n\nText a1.\n\n# Bb\n\nText bb.\n\n# Cc\n\nText cc.\n";

/** Drops a section on another one; returns the headings then, or undefined for no move. */
function headingsAfterDrop(
  doc: string,
  section: string,
  target: string | undefined,
  before = false,
): string[] | undefined {
  const { state, toc } = outlineOf(doc);
  const indexOf = (text: string): number => toc.findIndex((entry) => entry.text === text);
  const at = target === undefined ? toc.length : indexOf(target);
  const landing = sectionLanding(toc, indexOf(section), at, before || target === undefined);
  if (landing === undefined) {
    return undefined;
  }
  let result: string | undefined;
  const from = toc[indexOf(section)].line;
  moveSection(
    toc,
    from,
    toc[landing]?.line ?? -1,
  )({ state, dispatch: (tx) => (result = tx.newDoc.toString()) });
  return result?.split("\n").filter((line) => line.startsWith("#"));
}

describe("A section dropped in the outline", function () {
  it("comes after the last subsection of the section under the pointer", function () {
    deepStrictEqual(headingsAfterDrop(outline, "Cc", "Aa"), ["# Aa", "## A1", "# Cc", "# Bb"]);
  });

  it("takes its subsections along", function () {
    deepStrictEqual(headingsAfterDrop(outline, "Aa", "Bb"), ["# Bb", "# Aa", "## A1", "# Cc"]);
  });

  it("does not come between a section and its subsections", function () {
    deepStrictEqual(headingsAfterDrop(outline, "Cc", "A1", true), [
      "# Aa",
      "## A1",
      "# Cc",
      "# Bb",
    ]);
    const deep = "# T\n## A\n### a\n### b\n## X\n";
    deepStrictEqual(headingsAfterDrop(`${deep}# U\n`, "X", "a"), undefined, "It is there already");
    deepStrictEqual(headingsAfterDrop(`${deep}## Y\n`, "Y", "a"), [
      "# T",
      "## A",
      "### a",
      "### b",
      "## Y",
      "## X",
    ]);
  });

  it("becomes the first or the last one", function () {
    deepStrictEqual(headingsAfterDrop(outline, "Cc", "Aa", true), [
      "# Cc",
      "# Aa",
      "## A1",
      "# Bb",
    ]);
    deepStrictEqual(headingsAfterDrop(outline, "Aa", undefined), ["# Bb", "# Cc", "# Aa", "## A1"]);
  });

  it("lands before a heading on the last line of the document", function () {
    deepStrictEqual(headingsAfterDrop("# Aa\n# Bb\n# Cc", "Aa", "Bb"), ["# Bb", "# Aa", "# Cc"]);
  });

  it("stays when it is dropped on itself or one of its subsections", function () {
    strictEqual(headingsAfterDrop(outline, "Aa", "Aa"), undefined);
    strictEqual(headingsAfterDrop(outline, "Aa", "A1"), undefined);
    strictEqual(headingsAfterDrop(outline, "Bb", "Aa"), undefined);
  });

  it("keeps the caret at its place in the text", function () {
    for (const text of ["xt aa", "xt a1", "xt bb", "xt cc"]) {
      for (const [from, to] of [
        [13, 1],
        [1, 13],
        [1, -1],
        [9, 1],
      ]) {
        const { state, toc } = outlineOf(outline, outline.indexOf(text));
        let after = state;
        moveSection(toc, from, to)({ state, dispatch: (tx) => (after = tx.state) });
        strictEqual(after.sliceDoc(after.selection.main.head).startsWith(text), true, text);
      }
    }
  });
});

describe("A heading of an outline that is older than the text", function () {
  const earlier = outlineOf("# Cc\n\n# Aa\n\n## Proof\n\n# Bb\n\n## Proof\n\n## A1\n").toc;
  const now = outlineOf("# Aa\n\n## A1\n\n## Proof\n\n# Bb\n\n## Proof\n\n# Cc\n").toc;

  it("is the one with the same text and the same headings above it", function () {
    strictEqual(sameHeading(earlier, 0, now), 5);
    strictEqual(sameHeading(earlier, 2, now), 2);
    strictEqual(sameHeading(earlier, 4, now), 4);
  });

  it("is the only one with its text when its parent changed", function () {
    strictEqual(sameHeading(earlier, 5, now), 1);
  });

  it("is none when the text lacks it, and the end stays the end", function () {
    const without = outlineOf("# Aa\n\n## Proof\n\n### Proof\n").toc;
    strictEqual(sameHeading(earlier, 3, without), -1);
    strictEqual(sameHeading(earlier, 4, without), -1);
    strictEqual(sameHeading(earlier, earlier.length, without), without.length);
  });
});
