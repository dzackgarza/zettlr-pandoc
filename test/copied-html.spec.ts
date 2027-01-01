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
import { markedHtml, markParts } from "@common/modules/markdown-editor/util/copied-html";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { writeDefaults } from "source/app/service-providers/commands/exporter";
import {
  leadingFilters,
  syntaxFiltersOf,
} from "source/app/service-providers/commands/exporter/resolve-export";
import YAML from "yaml";

const run = promisify(execFile);
const PANDOC_DIRECTORY = path.join(homedir(), ".pandoc");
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

describe("The HTML of a part of a document", function () {
  this.timeout(120_000);
  let directory: string;
  let runs = 0;
  const { parser } = markdownParser().language;
  // The parser loads the language of a code block when it first meets it.
  parser.parse("```js\n```");

  before(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-copied-html-"));
  });

  after(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  /** The HTML of a text, as a fragment of the HTML export. */
  async function exported(text: string): Promise<string> {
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
          stripLinks: "no",
          enforceMarkSupport: true,
          htmlTemplate: "",
          latexTemplate: "",
        },
        zkn: { linkFormat: "link|title" },
      },
      leadingFilters(syntaxFiltersOf("markdown", PANDOC_DIRECTORY), []),
      [],
      folder,
      { mathJaxDirectory: folder, pandocDirectory: PANDOC_DIRECTORY },
      folder,
      {},
      true,
    );
    await run("pandoc", ["--defaults", defaults], { cwd: folder });
    return await readFile(output, "utf8");
  }

  /** The HTML that the selections between « and » give, without white space between elements. */
  async function copied(document: string): Promise<string | undefined> {
    const parts: Array<{ from: number; to: number }> = [];
    let text = "";
    for (const piece of document.split(/(?=[«»])/)) {
      if (piece.startsWith("«")) {
        parts.push({ from: text.length, to: text.length });
      } else if (piece.startsWith("»")) {
        parts[parts.length - 1].to = text.length;
      }
      text += piece.replace(/[«»]/, "");
    }
    const marked = markParts(text, parser.parse(text), parts);
    return markedHtml(await exported(marked.text), BASE, marked.parts)
      ?.replace(/\n+(?=<)|(?<=>)\n+/g, "")
      .replace(/\n/g, " ");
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

  it("leaves the document as it is, wherever the marks stand", async function () {
    const tree = parser.parse(SAMPLE);
    const withoutMarks = (html: string): string =>
      html
        .replace(/<!--zettlr-copy-\d+-(?:start|end)-->|[\u{100000}-\u{10FFFD}]/gu, "")
        .replace(/\s+/g, " ")
        .replace(/> | (?=<)/g, (space) => space.trim())
        // The head of a theorem goes into its first paragraph, and a mark in
        // front of that paragraph is a block of its own.
        .replace(/(<span class="theorem-head">.*?<\/span>)<\/p><p>/g, "$1");
    const whole = withoutMarks(await exported(SAMPLE));
    const LENGTH = 9;
    await Promise.all(
      [0, 3, 6].map(async (first) => {
        const parts: Array<{ from: number; to: number }> = [];
        for (let from = first; from < SAMPLE.length; from += LENGTH) {
          parts.push({ from, to: from + LENGTH });
        }
        const marked = markParts(SAMPLE, tree, parts);
        const html = await exported(marked.text);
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
