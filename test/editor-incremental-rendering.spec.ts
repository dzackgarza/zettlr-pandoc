import "./provision-renderer-window-seams";
import { deleteLine, undo } from "@codemirror/commands";
import { ensureSyntaxTree, forceParsing, syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  EditorState,
  type Extension,
  type TransactionSpec,
} from "@codemirror/state";
import { type Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import type { EditorReferences } from "@common/modules/language-client/document-workspace";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { renderBlockWidgets } from "@dzack/pandoc-editor/renderers/base-renderer";
import { strict as assert } from "assert";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import {
  documentReferencesField,
  showDocumentReferences,
} from "source/common/modules/markdown-editor/plugins/document-references-field";
import { renderers } from "source/common/modules/markdown-editor/renderers";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import { undoHistory } from "source/common/modules/markdown-editor/util/undo-history";
import { initializeMathJax } from "source/common/util/mathtex-to-html";
import { AnsweredReferences } from "./document-references-seam";
import { withParserTimePassed } from "./parser-clock";

class MathMarker extends WidgetType {
  constructor(readonly source: string) {
    super();
  }

  eq(other: MathMarker): boolean {
    return other.source === this.source;
  }

  toDOM(): HTMLElement {
    return document.createElement("span");
  }
}

function parsed(state: EditorState): EditorState {
  assert.notEqual(
    ensureSyntaxTree(state, state.doc.length, 60_000),
    null,
    "the document must parse",
  );
  return state.update({}).state;
}

function mathEditor(doc: string, anchor: number): EditorState {
  const renderer = renderBlockWidgets(
    ["InlineCode", "FencedCode"],
    () => true,
    (state, node) => new MathMarker(state.sliceDoc(node.from, node.to)),
  );
  return parsed(
    EditorState.create({
      doc,
      selection: { anchor },
      extensions: [markdownParser(), configField, renderer],
    }),
  );
}

function paragraphs(count: number): string {
  let doc = "";
  for (let i = 0; i < count; i++) {
    doc += `Paragraph ${i} holds $x_{${i}}$ and $y_{${i}}$ in a sentence.\n\n`;
  }
  return doc;
}

function widgets(state: EditorState): string[] {
  const found: string[] = [];
  for (const source of state.facet(EditorView.decorations)) {
    const set = source as DecorationSet;
    const cursor = set.iter();
    while (cursor.value !== null) {
      found.push(`${cursor.from}-${cursor.to}:${state.sliceDoc(cursor.from, cursor.to)}`);
      cursor.next();
    }
  }
  return found.sort();
}

describe("Block widgets follow a change", function () {
  this.timeout(120_000);

  it("keeps each widget below a change that the parser has not reached yet", function () {
    const count = 400;
    const doc = paragraphs(count);
    const editor = mathEditor(doc, 0);
    const position = doc.indexOf("holds", doc.length / 2);
    const typed = withParserTimePassed(
      () =>
        editor.update({
          changes: { from: position, insert: "x" },
          selection: { anchor: position + 1 },
        }).state,
    );

    assert.ok(
      syntaxTree(typed).length < typed.doc.length,
      "the parser did not reach the end of the document",
    );
    assert.equal(
      widgets(typed).length,
      2 * count,
      "each formula keeps its widget while the parser has not reached it",
    );

    const whole = mathEditor(typed.doc.toString(), position + 1);
    assert.deepEqual(widgets(parsed(typed)), widgets(whole));
  });

  it("shows the source under the cursor and renders it again when the cursor leaves", function () {
    const doc = paragraphs(3);
    const math = doc.indexOf("$x_{1}$");
    const editor = mathEditor(doc, 0);
    const inside = editor.update({ selection: { anchor: math + 2 } }).state;
    assert.deepEqual(widgets(inside), widgets(mathEditor(doc, math + 2)));
    assert.equal(widgets(inside).length, 5);
    const outside = inside.update({ selection: { anchor: 0 } }).state;
    assert.equal(widgets(outside).length, 6);
  });

  it("has the widgets of a new editor after each of a sequence of edits", function () {
    const doc = paragraphs(30);
    const at = (needle: string, state: EditorState): number => {
      const position = state.sliceDoc().indexOf(needle);
      assert.notEqual(position, -1, `the document must contain ${needle}`);
      return position;
    };
    const edits: Array<(state: EditorState) => TransactionSpec> = [
      (state) => ({ changes: { from: at("holds $x_{4}$", state), insert: "now " } }),
      (state) => ({
        changes: { from: at("$y_{7}$", state), to: at("$y_{7}$", state) + 7, insert: "" },
      }),
      (state) => ({ changes: { from: at("Paragraph 9 ", state), insert: "New $z$ block.\n\n" } }),
      (state) => ({
        changes: { from: at("Paragraph 12 ", state), to: at("Paragraph 14 ", state), insert: "" },
      }),
      (state) => ({ changes: { from: at(" and $y_{15}$", state), insert: "\n\n" } }),
      (state) => ({
        changes: { from: at("Paragraph 18 ", state), insert: "```\ncode $a$\n```\n\n" },
      }),
      (state) => ({
        changes: { from: at("```\ncode", state), to: at("```\ncode", state) + 1, insert: "" },
      }),
      (state) => ({ selection: { anchor: at("$x_{20}$", state) + 3 } }),
      (state) => ({ changes: { from: at("x_{20}", state), insert: "q" } }),
      () => ({ selection: { anchor: 0 } }),
      (state) => ({ changes: { from: state.doc.length, insert: "Last $w$ line.\n" } }),
      (state) => ({ changes: { from: 0, to: at("Paragraph 2 ", state), insert: "" } }),
      (state) => ({
        changes: [
          { from: at("$x_{3}$", state) + 1, insert: "a" },
          { from: at("$x_{25}$", state) + 1, insert: "b" },
        ],
      }),
    ];

    let state = mathEditor(doc, 0);
    for (const [index, edit] of edits.entries()) {
      state = parsed(state.update(edit(state)).state);
      const fresh = mathEditor(state.sliceDoc(), state.selection.main.anchor);
      assert.deepEqual(widgets(state), widgets(fresh), `edit ${index}`);
    }
  });
});

const AGGREGATE_DOC = `---
title: Lattices
tags: [forms, surfaces]
---

# Lattices {#sec:lattices}

A paragraph with $x^2$ and *emphasis* and a [link](https://example.org).

::: {.theorem #thm:main title="Main theorem"}
Every even unimodular lattice $L$ of signature $(1, 9)$ is isometric to $E_{10}$.

$$
q(x) = x^2
$$
:::

| Lattice | Rank |
|---------|------|
| $U$     | 2    |
| $E_8$   | 8    |

- [ ] an open task
- [x] a done task

> A quotation with **strong** text.

---

See [@Ols04] and @thm:main for the proof.

\`\`\`python
print(1)
\`\`\`

Closing paragraph.
`;

interface Drawn {
  from: number;
  to: number;
  decoration: Decoration;
}

describe("The production renderers", function () {
  this.timeout(120_000);
  const views: EditorView[] = [];

  before(async function () {
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function answerFor(doc: string): EditorReferences {
    const documentPath = "edited-document.md";
    return new AnsweredReferences([extractReferences(documentPath, doc)]).of(documentPath);
  }

  function parsedView(view: EditorView): EditorView {
    assert.ok(forceParsing(view, view.state.doc.length, 60_000), "the document must parse");
    showDocumentReferences(view, answerFor(view.state.sliceDoc()));
    return view;
  }

  function createEditor(
    doc: string,
    selection: EditorSelection,
    extensions: Extension = [],
  ): EditorView {
    const config = getDefaultConfig();
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection,
        extensions: [
          EditorState.allowMultipleSelections.of(true),
          markdownParser(),
          configField.init(() => config),
          documentReferencesField,
          renderers(config),
          extensions,
        ],
      }),
      parent: document.body,
    });
    views.push(view);
    return parsedView(view);
  }

  /** What a view draws. Some renderers draw the page only: of theirs, the part in `page`. */
  function drawn(view: EditorView, page: { from: number; to: number } = view.viewport): Drawn[] {
    const found: Drawn[] = [];
    for (const source of view.state.facet(EditorView.decorations)) {
      const drawsPage = typeof source === "function";
      const cursor = (drawsPage ? source(view) : source).iter();
      while (cursor.value !== null) {
        const { from, to, value: decoration } = cursor;
        if (!drawsPage || (from >= page.from && to <= page.to)) {
          found.push({ from, to, decoration });
        }
        cursor.next();
      }
    }
    return found;
  }

  function scrollTo(view: EditorView, position: number): void {
    view.dispatch({ effects: EditorView.scrollIntoView(position) });
  }

  /** The decorations that a state field gives, without those of the viewport. */
  function storedDecorations(view: EditorView): Drawn[] {
    const found: Drawn[] = [];
    for (const source of view.state.facet(EditorView.decorations)) {
      if (typeof source !== "function") {
        source.between(0, view.state.doc.length, (from, to, decoration) => {
          found.push({ from, to, decoration });
        });
      }
    }
    return found;
  }

  function describeDrawn(view: EditorView, item: Drawn | undefined): string {
    if (item === undefined) {
      return "nothing";
    }
    const widget: WidgetType | undefined = item.decoration.spec.widget;
    const kind = widget?.constructor.name ?? JSON.stringify(item.decoration.spec);
    return `${kind} at ${item.from}-${item.to} (${JSON.stringify(view.state.sliceDoc(item.from, item.to).slice(0, 40))})`;
  }

  function sameDecoration(a: Decoration, b: Decoration): boolean {
    const widget: WidgetType | undefined = a.spec.widget;
    const other: WidgetType | undefined = b.spec.widget;
    if (widget !== undefined && other !== undefined && widget.eq === WidgetType.prototype.eq) {
      return widget.constructor === other.constructor;
    }
    return a.eq(b);
  }

  function assertSameDrawing(edited: EditorView, fresh: EditorView, step: string): void {
    // Two editors at the same place can have pages of a different length, since
    // an editor that was at work knows the heights of more lines.
    const page = {
      from: Math.max(edited.viewport.from, fresh.viewport.from),
      to: Math.min(edited.viewport.to, fresh.viewport.to),
    };
    const a = drawn(edited, page);
    const b = drawn(fresh, page);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const same =
        a[i] !== undefined &&
        b[i] !== undefined &&
        a[i].from === b[i].from &&
        a[i].to === b[i].to &&
        sameDecoration(a[i].decoration, b[i].decoration);
      assert.ok(
        same,
        `${step}: the edited editor draws ${describeDrawn(edited, a[i])}, a new editor draws ${describeDrawn(fresh, b[i])}`,
      );
    }
  }

  function assertEditedEditorDrawsAsNewEditor(parserBehind: boolean): void {
    const at = (needle: string, state: EditorState): number => {
      const position = state.sliceDoc().indexOf(needle);
      assert.notEqual(position, -1, `the document must contain ${needle}`);
      return position;
    };
    const steps: Array<[string, (state: EditorState) => TransactionSpec]> = [
      [
        "text typed in a paragraph",
        (state) => ({ changes: { from: at("with $x^2$", state), insert: "now " } }),
      ],
      [
        "a front matter value changed",
        (state) => ({ changes: { from: at("Lattices\ntags", state), insert: "Even " } }),
      ],
      [
        "the caret in the front matter",
        (state) => ({ selection: { anchor: at("tags:", state) + 2 } }),
      ],
      [
        "the caret in the last paragraph",
        (state) => ({ selection: { anchor: at("Closing", state) + 3 } }),
      ],
      [
        "the title of a div changed",
        (state) => ({ changes: { from: at("Main theorem", state) + 4, insert: " structure" } }),
      ],
      [
        "text typed in a div",
        (state) => ({ changes: { from: at("Every even", state), insert: "Up to isometry. " } }),
      ],
      [
        "the caret in a div header",
        (state) => ({ selection: { anchor: at(".theorem", state) + 2 } }),
      ],
      [
        "the closing fence of a div deleted",
        (state) => ({
          changes: { from: at("$$\n:::", state) + 3, to: at("$$\n:::", state) + 6, insert: "" },
        }),
      ],
      [
        "a quotation in the div without an end changed",
        (state) => ({ changes: { from: at("**strong**", state), insert: "$y$ and " } }),
      ],
      [
        "a list item in the div without an end taken out of the list",
        (state) => ({
          changes: { from: at("- [x] a done", state), to: at("[x] a done", state), insert: "\n" },
        }),
      ],
      [
        "the list item written again",
        (state) => ({
          changes: {
            from: at("\n[x] a done", state),
            to: at("[x] a done", state),
            insert: "- ",
          },
        }),
      ],
      [
        "the class of the div without an end changed",
        (state) => ({
          changes: { from: at(".theorem", state), to: at(" #thm:main", state), insert: ".lemma" },
        }),
      ],
      [
        "the class written again",
        (state) => ({
          changes: { from: at(".lemma", state), to: at(" #thm:main", state), insert: ".theorem" },
        }),
      ],
      [
        "the closing fence written again",
        (state) => ({ changes: { from: at("$$\n\n\n| Lattice", state) + 3, insert: ":::" } }),
      ],
      ["the caret in a table cell", (state) => ({ selection: { anchor: at("| 8 ", state) + 2 } })],
      [
        "a table cell changed",
        (state) => ({
          changes: { from: at("| 8 ", state) + 2, to: at("| 8 ", state) + 3, insert: "9" },
        }),
      ],
      [
        "a table row added",
        (state) => ({
          changes: { from: at("- [ ] an open", state) - 1, insert: "| $D_4$   | 4    |\n" },
        }),
      ],
      ["the caret in inline math", (state) => ({ selection: { anchor: at("$x^2$", state) + 2 } })],
      [
        "inline math changed",
        (state) => ({ changes: { from: at("x^2$ and", state) + 3, insert: "0" } }),
      ],
      [
        "a task checked",
        (state) => ({
          changes: {
            from: at("[ ] an open", state) + 1,
            to: at("[ ] an open", state) + 2,
            insert: "x",
          },
        }),
      ],
      [
        "a paragraph added before the first heading",
        (state) => ({
          changes: { from: at("# Lattices", state), insert: "An opening $a$ paragraph.\n\n" },
        }),
      ],
      [
        "a heading deleted",
        (state) => ({
          changes: { from: at("# Lattices", state), to: at("A paragraph", state), insert: "" },
        }),
      ],
      [
        "a label changed",
        (state) => ({ changes: { from: at("#thm:main", state) + 9, insert: "-result" } }),
      ],
      [
        "a reference changed to the new label",
        (state) => ({ changes: { from: at("@thm:main for", state) + 9, insert: "-result" } }),
      ],
      [
        "a div added at the end",
        (state) => ({
          changes: { from: state.doc.length, insert: "\n::: {.remark}\nA remark with $r$.\n:::\n" },
        }),
      ],
      [
        "two carets",
        (state) => ({
          selection: EditorSelection.create([
            EditorSelection.cursor(at("Up to isometry", state) + 2),
            EditorSelection.cursor(at("A remark", state) + 2),
          ]),
        }),
      ],
      [
        "two changes in one transaction",
        (state) => ({
          changes: [
            { from: at("An opening", state), insert: "X" },
            { from: at("A remark", state), insert: "Y" },
          ],
        }),
      ],
      [
        "the front matter deleted",
        (state) => ({
          changes: { from: 0, to: at("An opening", state), insert: "" },
          selection: { anchor: 0 },
        }),
      ],
      ["the caret at the end", (state) => ({ selection: { anchor: state.doc.length } })],
    ];

    const edited = createEditor(AGGREGATE_DOC, EditorSelection.single(AGGREGATE_DOC.length));
    assert.ok(drawn(edited).length > 20, "the renderers must draw the document");
    for (const [step, spec] of steps) {
      if (parserBehind) {
        withParserTimePassed(() => edited.dispatch(spec(edited.state)));
      } else {
        edited.dispatch(spec(edited.state));
      }
      parsedView(edited);
      const fresh = createEditor(edited.state.sliceDoc(), edited.state.selection);
      for (const [place, position] of [
        ["the first page", 0],
        ["the last page", edited.state.doc.length],
      ] as const) {
        scrollTo(edited, position);
        scrollTo(fresh, position);
        assertSameDrawing(edited, fresh, `${step}, ${place}`);
      }
      fresh.destroy();
      views.pop();
    }
  }

  it("draw an edited document as a new editor draws it, after each of a sequence of edits and caret moves", function () {
    assertEditedEditorDrawsAsNewEditor(false);
  });

  it("draw an edited document as a new editor draws it when the parser is behind after each edit", function () {
    assertEditedEditorDrawsAsNewEditor(true);
  });

  it("let an undo and a deleted line take away a drawn formula with the text that touches it", function () {
    const before = "A paragraph.";
    const view = createEditor(before, EditorSelection.single(before.length), undoHistory());
    for (const letter of "\n\nHence $x^2$.") {
      view.dispatch(
        view.state.update(view.state.replaceSelection(letter), { userEvent: "input.type" }),
      );
    }
    parsedView(view);
    assert.notEqual(view.dom.querySelector(".preview-math"), null, "the formula must be drawn");
    const typed = view.state.sliceDoc();

    while (undo(view)) {
      // Each undo takes back a part of the typed text.
    }
    assert.equal(view.state.sliceDoc(), before);

    const line = createEditor(typed, EditorSelection.single(typed.length));
    assert.equal(deleteLine(line), true);
    assert.equal(line.state.sliceDoc(), `${before}\n`);
  });

  it("replace only the decorations that show a changed value from outside the document", function () {
    const view = createEditor(AGGREGATE_DOC, EditorSelection.single(AGGREGATE_DOC.length));
    const chipText = (): string | undefined => {
      scrollTo(view, view.state.doc.length);
      return view.dom.querySelector(".reference-chip")?.textContent ?? undefined;
    };
    const before = storedDecorations(view);
    assert.equal(chipText(), "theorem 1.1");

    const renumbered = AGGREGATE_DOC.replace(
      "::: {.theorem #thm:main",
      "::: {.theorem #thm:earlier}\nA statement.\n:::\n\n$&",
    );
    showDocumentReferences(view, answerFor(renumbered));

    assert.equal(chipText(), "theorem 1.2");
    const replaced = storedDecorations(view).filter(
      ({ decoration }, index) => decoration !== before[index].decoration,
    );
    assert.deepEqual(
      replaced.map(({ from, to }) => view.state.sliceDoc(from, to)),
      ["@thm:main"],
    );
  });
});
