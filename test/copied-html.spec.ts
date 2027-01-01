/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The HTML of a part of a document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     "Copy as HTML" gives the part of the HTML export of the
 *                  document that the selection covers. Each case goes through
 *                  Pandoc with the shipped `HTML.yaml` and the filters of
 *                  ~/.pandoc, as the application runs it. A selection stands
 *                  between « and ».
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { DocumentExcerpt } from "@common/language-server/document-excerpt";
import { fileUriOf } from "@common/language-server/file-uri";
import { markedHtml } from "@common/modules/markdown-editor/util/copied-html";
import { markParts, type Part } from "@common/util/marked-parts";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { writeDefaults } from "source/app/service-providers/commands/exporter";
import {
  leadingFilters,
  syntaxFiltersOf,
} from "source/app/service-providers/commands/exporter/resolve-export";
import { fragmentSources } from "source/workspace-service/fragment-sources";
import { documentExcerpt } from "source/workspace-service/language-server/document-excerpt";
import { TextDocument } from "source/workspace-service/language-server/text-document";
import { ReferenceTable } from "source/workspace-service/references/reference-table";
import YAML from "yaml";

const run = promisify(execFile);
const PANDOC_DIRECTORY = path.join(homedir(), ".pandoc");
const DOCUMENT = "/docs/a.md";
const BASE = "file:///docs/";

const TARGETS = `

# First {#sec:one}

$$ a^2 $$ {#eq:q}

::: {.theorem #thm:m title="Main"}
Statement.
:::

[^k]: A *note*.
`;

/** Every kind of block and inline element that a mark can stand in or beside. */
const SAMPLE = `---
title: Sample
---

# One **b** {#sec:one}

See @sec:one, [@eq:q; @thm:m] here.[^k] A <https://e.org>. Also $\\ZZ$ \`co\` ~~x~~ ==m== H~2~
[sp]{.c} [l](u.md) *e **f*** <b>z</b> \\emph{q} "quotes", don't -- and... &amp; \\* end\\
next ![i](p.png){width=1} line.

$$ a^2 $$ {#eq:q}

::: {.theorem #thm:m title="Main"}
Let $X$ be.

- a
- [ ] b

  ~~~
  code
  ~~~
:::

![A picture](pic.png){#fig:q width=3}

[^k]: A note.

    Second para.

> quote
> more
>
> 1. one
> 2. two

| a | b |
|---|---|
| 1 *x* | \`2\` |

: cap {#tbl:a}

+---+---+
| A | B |
+===+===+
| 1 | 2 |
+---+---+

\\begin{align}
a
\\end{align}

Term
: Def

<div>
html
</div>

***

Setext *two*
============

    indented

* loose

  para
* second
    1. inner

       > in list

Last.
`;

const WORKS = `@string{pub = {Press}}
@book{noether, author = {Noether, Emmy}, title = {Ideals}, year = 1921, publisher = pub}
@book{noether.b, author = {Noether, Emmy}, title = {Modules}, year = 1921, publisher = pub}
@incollection{weil, author = {Weil, André}, title = {Sur}, crossref = {volume}}
@collection{volume, editor = {Editor, Ed}, booktitle = {Volume}, title = {Volume}, year = 1950}
@book{unused, author = {Nobody}, title = {Nothing}, year = 1900}
`;

/** Each block of this document has something from another one. */
const CONNECTED = `---
title: T
link-citations: true
---

\\newcommand{\\own}{\\mathfrak o}

# The start of it {#sec:start}

A first note^[As @noether says.] and a second.[^k]

## Below

$$ \\own^2 $$ {#eq:own}

![A picture](a.png){#fig:a}

See [the link][place], [place], [The start of it] and @sec:start; also [a link][The end].

Both of @noether.b and [@noether, p. 3; @weil].

::: {.theorem #thm:a}
Let $\\own$ be as in @eq:own.
:::

(@) One example.

(@good) Another example.

Between them, as (@good) and (@late) show.

(@) One more.

(@late) The last one.

::: {.lemma #lem:b}
By @thm:a and @thm:later.
:::

# The end

$$ \\own $$ {#eq:late}

## Of all

See [@eq:own; @eq:late] and [@fig:a; @fig:b], and another note.[^later]

![Another picture](b.png){#fig:b}

::: {.theorem #thm:later}
It is so.[^k2]
:::

Term

: Its definition, with $\\own$.

| a |
|---|
| [place] |

: A caption {#tbl:t}

[place]: https://example.org "The place"

[^k]: A *note* with @weil.

    Its second paragraph.

[^later]: See [place].

[^k2]: Short.

::: {#refs}
:::
`;

describe("The HTML of a part of a document", function () {
  this.timeout(120_000);
  let directory: string;
  let runs = 0;
  const { parser } = markdownParser().language;
  // The parser loads the language of a code block when it first meets it.
  parser.parse("```js\n```");

  before(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-copied-html-"));
    await writeFile(path.join(directory, "works.bib"), WORKS);
  });

  after(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  /** The HTML of a text, as a fragment of the HTML export. */
  async function exported({
    text,
    numbering,
  }: Pick<DocumentExcerpt, "text" | "numbering">): Promise<string> {
    const folder = await mkdtemp(path.join(directory, `${runs++}-`));
    const input = path.join(folder, "input.md");
    const output = path.join(folder, "output.html");
    await writeFile(input, text);
    const defaults = await writeDefaults(
      { ...YAML.parse(await readFile("static/defaults/HTML.yaml", "utf8")), writer: "html" },
      { "input-files": [input], "output-file": output },
      {
        export: {
          cslStyle: "",
          stripTags: false,
          internalLinks: "no",
          enforceMarkSupport: true,
          htmlTemplate: "",
          latexTemplate: "",
        },
        zkn: { linkFormat: "link|title" },
      },
      leadingFilters(
        syntaxFiltersOf("markdown", {
          pandoc: PANDOC_DIRECTORY,
          application: path.resolve("static/lua-filter"),
        }),
        [],
      ),
      [path.join(directory, "works.bib")],
      folder,
      { mathJaxDirectory: folder, pandocDirectory: PANDOC_DIRECTORY },
      folder,
      {},
      {
        numbering,
        sourcesOf: async (files) =>
          await fragmentSources({ text, ...files }, path.dirname(PANDOC_DIRECTORY)),
      },
    );
    await run("pandoc", ["--defaults", defaults], { cwd: folder });
    return await readFile(output, "utf8");
  }

  /** A document that is the only one of its workspace. */
  function excerptOf(text: string, parts: readonly Part[]): DocumentExcerpt {
    const document = TextDocument.create(fileUriOf(DOCUMENT), 0, text);
    const table = new ReferenceTable();
    table.setDocument(DOCUMENT, document.references("link|title"));
    return documentExcerpt(document, parts, "link|title", table);
  }

  /** The HTML of parts of an exported text, without white space between elements. */
  function partsOf(html: string, parts: DocumentExcerpt["parts"]): string | undefined {
    return markedHtml(html, BASE, parts)
      ?.replace(/\n+(?=<)|(?<=>)\n+/g, "")
      .replace(/\n/g, " ")
      .replaceAll("<p> ", "<p>");
  }

  /** The HTML that the selections between « and » give. */
  async function copied(document: string): Promise<string | undefined> {
    const parts: Part[] = [];
    let text = "";
    for (const piece of document.split(/(?=[«»])/)) {
      if (piece.startsWith("«")) {
        parts.push({ from: text.length, to: text.length });
      } else if (piece.startsWith("»")) {
        parts[parts.length - 1].to = text.length;
      }
      text += piece.replace(/[«»]/, "");
    }
    const excerpt = excerptOf(text, parts);
    return partsOf(await exported(excerpt), excerpt.parts);
  }

  const CASES: Array<[name: string, document: string, html: string | RegExp | undefined]> = [
    ["words", "Some «words of» a line.", "words of"],
    ["a paragraph", "One.\n\n«Two.»\n\nThree.", "<p>Two.</p>"],
    ["an element whose mark it cuts", "An «*em*» word.", "<em>em</em>"],
    ["a part of an element", "An *em«ph»asis*.", "ph"],
    [
      "an automatic link in its sentence",
      "See «<https://e.org> now».",
      '<a href="https://e.org" class="uri">https://e.org</a> now',
    ],
    ["a reference, with its number", `One «see [@thm:m]»!${TARGETS}`, "see theorem&nbsp;1.1"],
    [
      "a note, with the links between it and its mark",
      `A word.[^o] «Here.[^k]» End.${TARGETS}\n[^o]: Other.`,
      'Here.<a href="#fn2" class="footnote-ref" id="fnref2" role="doc-noteref"><sup>2</sup></a>' +
        '<section id="footnotes" class="footnotes footnotes-end-of-document" role="doc-endnotes">' +
        '<hr><ol><li id="fn2" value="2"><p>A <em>note</em>.<a href="#fnref2" class="footnote-back"' +
        ' role="doc-backlink">↩︎</a></p></li></ol></section>',
    ],
    [
      "a mark without a note, which is text",
      "Long ago.\n\n«A word.[^none]»",
      "<p>A word.[^none]</p>",
    ],
    [
      "a theorem with a note inside it",
      "::: {.remark}\nIt «is so.[^n]»\n\n[^n]: A note.\n:::\n\nEnd.[^n]",
      /^<p>is so\.<a href="#fn1".*<li id="fn1".*A note\./,
    ],
    ["the text of a note", "W.[^k]\n\n[^k]: A «note» here.", "note"],
    [
      "a theorem, with its name and title",
      'A.\n\n«::: {.theorem #thm:m title="Main"}\nLet it be.\n:::»\n\nB.',
      '<div id="thm:m" class="theorem proofenv" title="Main" data-number="0.1"><p><span' +
        ' class="theorem-head"><strong>Theorem 0.1 (Main).</strong></span> Let it be.</p></div>',
    ],
    ["a part of a theorem", "::: {.theorem}\nOne «two» three.\n:::", "two"],
    [
      "an image, from its real place",
      "A «![i](img/p q.png)» b.",
      '<img src="file:///docs/img/p%20q.png" alt="i">',
    ],
    ["a formula that it cuts", "Let $«x»^2$ be.", /^<math display="inline".*<\/math>$/],
    ["items of a list", "- one\n- t«wo\n- thr»ee", "<ul><li>wo</li><li>thr</li></ul>"],
    [
      "items of a numbered list, with their numbers",
      "3. a\n4. b\n5. «c\n6. d»",
      '<ol start="5" type="1"><li>c</li><li>d</li></ol>',
    ],
    [
      "a task, with its box",
      "- [x] d«one\n- [ ] op»en",
      '<ul class="task-list"><li><label><input type="checkbox" checked="">done</label></li>' +
        '<li><label><input type="checkbox">op</label></li></ul>',
    ],
    ["a quote", "A.\n\n«> one\n> two»\n\nB.", "<blockquote><p>one two</p></blockquote>"],
    ["a cell of a table", "| a | b |\n|---|---|\n| 1 | «2» |", "2"],
    [
      "cells of a table, as the whole table",
      "| a |\n|---|\n| «1 |\n| 2» |\n\n: Cap",
      /^<table>.*<caption[^>]*>.*Cap<\/caption>.*<td>1<\/td>.*<td>2<\/td>.*<\/table>$/,
    ],
    [
      "lines of code, without the links of the lines",
      "```python\ndef f(a):\n    re«turn 1\nx = 2»\n```",
      '<pre class="sourceCode python"><code class="sourceCode python">turn 1 x = 2</code></pre>',
    ],
    [
      "a code block",
      "A.\n\n«```python\nx = 2\n```»",
      '<pre class="sourceCode python"><code class="sourceCode python">x = 2</code></pre>',
    ],
    ["the words of a heading", "# A «head» {#h}\n\nText.", "head"],
    ["a heading", "«# Head {#h}»\n\nText.", /^<h1 data-number="1" id="h">.* Head<\/h1>$/],
    ["a definition", "Term\n: «Def»", "<dl><dd>Def</dd></dl>"],
    ["each of several selections", "A «one» two «three».", "onethree"],
    ["a selection of white space", "One« »two.", undefined],
    ["a selection that an export leaves out", "One.\n\n«[ref]: http://e.org»\n\nTwo.", undefined],
    [
      "the whole document",
      `«---\ntitle: T\n---\n\nSee [@eq:q].[^k]${TARGETS}»`,
      /^<header.*<p>See eq.*href="#eq:q".*<section id="footnotes".*<\/section>$/,
    ],
  ];
  for (const [name, document, html] of CASES) {
    it(`has ${name}`, async function () {
      const actual = await copied(document);
      if (html instanceof RegExp) {
        assert.match(actual ?? "", html);
      } else {
        assert.equal(actual, html);
      }
    });
  }

  it("is the same whether Pandoc reads the whole document or what the part needs", async function () {
    const tree = parser.parse(CONNECTED);
    const blocks: Part[] = [];
    for (let block = tree.topNode.firstChild; block !== null; block = block.nextSibling) {
      blocks.push({ from: block.from, to: block.to });
    }
    const whole = excerptOf(CONNECTED, [{ from: 0, to: CONNECTED.length }]);
    const queue = blocks.slice(1).entries();
    const compare = async (): Promise<void> => {
      for (const [, block] of queue) {
        const marked = markParts(CONNECTED, tree, [block]);
        const inWhole = await exported({ text: marked.text, numbering: whole.numbering });
        const excerpt = excerptOf(CONNECTED, [block]);
        assert.ok(excerpt.text.length < CONNECTED.length);
        assert.equal(
          partsOf(await exported(excerpt), excerpt.parts),
          partsOf(inWhole, marked.parts),
          CONNECTED.slice(block.from, block.to),
        );
      }
    };
    await Promise.all([compare(), compare(), compare(), compare()]);
  });

  it("leaves the document as it is, wherever the marks stand", async function () {
    const { numbering } = excerptOf(SAMPLE, [{ from: 0, to: SAMPLE.length }]);
    const tree = parser.parse(SAMPLE);
    const withoutMarks = (html: string): string =>
      html
        .replace(/<!--zettlr-copy-\d+-(?:start|end)-->|[\u{100000}-\u{10FFFD}]/gu, "")
        .replace(/\s+/g, " ")
        .replace(/> | (?=<)/g, (space) => space.trim())
        // The head of a theorem goes into its first paragraph, and a mark in
        // front of that paragraph is a block of its own.
        .replace(/(<span class="theorem-head">.*?<\/span>)<\/p><p>/g, "$1");
    const whole = withoutMarks(await exported({ text: SAMPLE, numbering }));
    const LENGTH = 9;
    await Promise.all(
      [0, 3, 6].map(async (first) => {
        const parts: Array<{ from: number; to: number }> = [];
        for (let from = first; from < SAMPLE.length; from += LENGTH) {
          parts.push({ from, to: from + LENGTH });
        }
        const marked = markParts(SAMPLE, tree, parts);
        const html = await exported({ text: marked.text, numbering });
        assert.equal(withoutMarks(html), whole);
        for (const [index, part] of marked.parts.entries()) {
          for (const [offset, side] of ["start", "end"].entries()) {
            assert.ok(
              html.includes(`<!--${part}-${side}-->`) ||
                html.includes(String.fromCodePoint(0x100000 + 2 * index + offset)),
              `the ${side} of part ${index}`,
            );
          }
        }
      }),
    );
  });
});
