/**
 * Differential oracle for the remaining Pandoc-owned syntax in the vendored
 * Lezer fork. Feature-specific suites cover fenced divs, citations, tables,
 * math, and raw TeX; this suite covers spans, footnotes, wikilinks, ordinary
 * links, YAML metadata, and the Pandoc inline/list extensions reused from
 * upstream Lezer.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918.
 */

import { strict as assert } from "node:assert";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import type { Tree } from "@lezer/common";
import { execPandocReference } from "./pandoc-reference";

const READER = [
  "markdown",
  "+bracketed_spans",
  "+footnotes",
  "+inline_notes",
  "+wikilinks_title_after_pipe",
  // The Markdown reader of the exports (`writeDefaults`) reads `\(` and `\[`
  "+tex_math_single_backslash",
].join("");

function pandocDocument(source: string): unknown {
  return JSON.parse(
    execPandocReference(["-f", READER, "-t", "json"], { input: source }),
  ) as unknown;
}

function pandocTypeCount(document: unknown, type: string): number {
  let count = 0;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const child of value) {
        visit(child);
      }
      return;
    }
    if (typeof value !== "object" || value === null) {
      return;
    }
    const record = value as Record<string, unknown>;
    if (record.t === type) {
      count++;
    }
    for (const child of Object.values(record)) {
      visit(child);
    }
  };
  visit(document);
  return count;
}

function pandocTaskMarkerCount(document: unknown): number {
  let count = 0;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const child of value) {
        visit(child);
      }
      return;
    }
    if (typeof value !== "object" || value === null) {
      return;
    }
    const record = value as Record<string, unknown>;
    if (record.t === "Str" && (record.c === "☐" || record.c === "☒")) {
      count++;
    }
    for (const child of Object.values(record)) {
      visit(child);
    }
  };
  visit(document);
  return count;
}

function editorTree(source: string): Tree {
  const state = EditorState.create({
    doc: source,
    extensions: [markdownParser({ zknLinkParserConfig: { format: "link|title" } })],
  });
  return syntaxTree(state);
}

function editorNodeCount(source: string, nodeName: string): number {
  let count = 0;
  editorTree(source).iterate({
    enter(node) {
      if (node.name === nodeName) {
        count++;
      }
    },
  });
  return count;
}

function editorNodeRanges(source: string, nodeName: string): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  editorTree(source).iterate({
    enter(node) {
      if (node.name === nodeName) {
        ranges.push({ from: node.from, to: node.to });
      }
    },
  });
  return ranges;
}

function pandocMetaKeys(document: unknown): string[] {
  if (typeof document !== "object" || document === null) {
    return [];
  }
  const meta = (document as { meta?: unknown }).meta;
  return typeof meta === "object" && meta !== null ? Object.keys(meta).sort() : [];
}

describe("Pandoc core syntax differential oracle", function () {
  this.timeout(60000);

  it("matches bracketed-span admission and its immediate-attribute boundary", function () {
    for (const source of [
      "[small]{.smallcaps #x}",
      "[nested *content*]{#id .feature}",
      "[small] {.not-a-span}",
    ]) {
      const pandoc = pandocDocument(source);
      assert.equal(editorNodeCount(source, "PandocSpan"), pandocTypeCount(pandoc, "Span"), source);
    }
  });

  it("matches reference and inline footnote admission", function () {
    for (const source of [
      "Text[^a].\n\n[^a]: Note body.\n",
      "Text ^[inline *note*].",
      "Not a note [^bad id].",
    ]) {
      const pandoc = pandocDocument(source);
      assert.equal(editorNodeCount(source, "Footnote"), pandocTypeCount(pandoc, "Note"), source);
    }
  });

  for (const [name, source] of Object.entries({
    "its text under the label": "Text[^a].\n\n[^a]:\nBody\ngoes on.\n\nAfter.\n",
    "its text after an empty line": "Text[^a].\n\n[^a]:\n\nBody.\n\nAfter.\n",
    "more blocks in it":
      "Text[^a].\n\n[^a]: Body\n- item\n\n\n    - one\n    lazy\n\n        code\n\nAfter.\n",
    "no space after the label": "Text[^a].\n\n  [^a]:Body.\nAfter\n",
    "the next note right after it": "Text[^a][^b].\n\n[^a]: First\n[^b]: Second\n",
    "a note inside it": "Text[^a][^b].\n\n[^a]: First\n\n    [^b]: Second\n",
    "a theorem around it": "::: {.theorem}\nText[^a].\n\n[^a]: \nBody.\n:::\n\nAfter.\n",
    "a list around it": "- Text[^a].\n\n    [^a]: Body\n\n        more\n\n- After.\n",
    "a quote around it": "> Text[^a].\n>\n> [^a]: Body\n>\n>     more\n\nAfter.\n",
    "a paragraph right before it": "Text[^a]\n[^a]: Body.\n",
    "the indentation of code": "Text[^a].\n\n    [^a]: Body.\n",
  })) {
    it(`matches the text of a note with ${name}`, function () {
      const notes: string[] = [];
      const textOf = (value: unknown): string => {
        if (typeof value !== "object" || value === null) return "";
        if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(" ");
        const { t, c } = value as { t?: string; c?: unknown };
        if (t === "Str") return String(c);
        if (t === "CodeBlock") return String((c as unknown[])[1]);
        if (t !== "Note") return textOf(c ?? Object.values(value));
        notes.push(textOf(c));
        return "";
      };
      textOf(pandocDocument(source));
      const bodies: string[] = [];
      editorTree(source).iterate({
        enter: ({ name, node, to }) => {
          if (name === "FootnoteRef") {
            const body = source.slice(node.getChild("FootnoteRefLabel")!.to, to);
            const own = body.replace(/\n> ?|\n +- |\[\^b\]:[^]*/gu, " ").trim();
            bodies.push(own.replace(/\s+/gu, " "));
          }
        },
      });
      assert.deepEqual(bodies, notes);
    });
  }

  it("matches wikilinks_title_after_pipe admission", function () {
    for (const source of ["[[Target|Shown]]", "[[Target]]", "[[Target\nShown]]"]) {
      const pandoc = pandocDocument(source);
      const wikilinks = pandocTypeCount(pandoc, "Link");
      assert.equal(editorNodeCount(source, "ZknLink"), wikilinks, source);
    }
  });

  it("matches Pandoc ordinary-link admission for readable destinations", function () {
    for (const source of [
      "[label]()",
      '[label](my file.md "Title")',
      "[label](path(with-parens).md)",
      "[label](https://example.com/a%20b)",
    ]) {
      const pandoc = pandocDocument(source);
      assert.equal(editorNodeCount(source, "Link"), pandocTypeCount(pandoc, "Link"), source);
    }
  });

  it("matches YAML metadata-block admission and keys", function () {
    const valid = "---\ntitle: Hello\nauthor: Zack\n---\n\nBody\n";
    const validPandoc = pandocDocument(valid);
    assert.equal(editorNodeCount(valid, "YAMLFrontmatter"), 1);
    assert.deepEqual(pandocMetaKeys(validPandoc), ["author", "title"]);

    const laterMetadata = "Before\n\n---\ntitle: Later\n---\n";
    assert.equal(editorNodeCount(laterMetadata, "YAMLFrontmatter"), 1);
    assert.deepEqual(editorNodeRanges(laterMetadata, "YAMLFrontmatter"), [
      {
        from: laterMetadata.indexOf("---"),
        to: laterMetadata.length - 1,
      },
    ]);
    assert.deepEqual(pandocMetaKeys(pandocDocument(laterMetadata)), ["title"]);

    // `---` followed by a blank line is Pandoc's horizontal-rule boundary,
    // not a YAML metadata opener (`yamlMetaBlock`'s notFollowedBy blankline).
    const horizontalRule = "---\n\nBody\n";
    assert.equal(editorNodeCount(horizontalRule, "YAMLFrontmatter"), 0);
    assert.deepEqual(pandocMetaKeys(pandocDocument(horizontalRule)), []);
  });

  it("matches Pandoc strikeout, superscript, and subscript nodes", function () {
    const source = "~~strike~~ x^2^ H~2~O";
    const pandoc = pandocDocument(source);
    assert.equal(editorNodeCount(source, "Strikethrough"), pandocTypeCount(pandoc, "Strikeout"));
    assert.equal(editorNodeCount(source, "Superscript"), pandocTypeCount(pandoc, "Superscript"));
    assert.equal(editorNodeCount(source, "Subscript"), pandocTypeCount(pandoc, "Subscript"));
  });

  it("matches Pandoc task-list marker admission", function () {
    const source = "- [ ] todo\n- [x] done\n- ordinary\n";
    const pandoc = pandocDocument(source);
    assert.equal(editorNodeCount(source, "Task"), pandocTaskMarkerCount(pandoc));
  });

  it("matches Pandoc Setext admission after one line but not a multiline paragraph", function () {
    const singleLine = "Title\n=====\n";
    assert.equal(
      editorNodeCount(singleLine, "SetextHeading1"),
      pandocTypeCount(pandocDocument(singleLine), "Header"),
    );

    const multiline = "first line\nsecond line\n=====\n";
    assert.equal(pandocTypeCount(pandocDocument(multiline), "Header"), 0);
    assert.equal(editorNodeCount(multiline, "SetextHeading1"), 0);
  });

  // The inlines of the heading line end at its line end: math that goes on
  // over the `=` line makes no heading, and display math in the line does (#203)
  it("matches Pandoc Setext admission for a line with math", function () {
    for (const source of [
      "$x\n=\ny$\n",
      "\\(x\n=\ny\\)\n",
      "Text $x\n=\ny$ more\n",
      "$$a$$\n=\n",
      "\\[a\\]\n=\n",
      "Title $$a$$\n===\n",
      "Price $5\n===\n",
    ]) {
      assert.equal(
        editorNodeCount(source, "SetextHeading1"),
        pandocTypeCount(pandocDocument(source), "Header"),
        source,
      );
    }
  });
});
