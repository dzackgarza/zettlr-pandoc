/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests for the transformations of selected text
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     States the text that an author gets from each entry of the
 *                  menu Transform, and what of a document no entry changes.
 *
 * END HEADER
 */

import { EditorSelection, EditorState, type StateCommand } from "@codemirror/state";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { equal } from "assert/strict";
import { addSpacesAroundEmdashes } from "source/common/modules/markdown-editor/commands/transforms/add-spaces-around-emdashes";
import { curlQuotes } from "source/common/modules/markdown-editor/commands/transforms/curl-quotes";
import { doubleQuotesToSingle } from "source/common/modules/markdown-editor/commands/transforms/double-quotes-to-single-quotes";
import { italicsToQuotes } from "source/common/modules/markdown-editor/commands/transforms/italics-to-quotes";
import { quotesToItalics } from "source/common/modules/markdown-editor/commands/transforms/quotes-to-italics";
import { removeLineBreaks } from "source/common/modules/markdown-editor/commands/transforms/remove-line-breaks";
import { removeSpacesAroundEmdashes } from "source/common/modules/markdown-editor/commands/transforms/remove-spaces-around-emdashes";
import { singleQuotesToDouble } from "source/common/modules/markdown-editor/commands/transforms/single-quotes-to-double-quotes";
import { straightenQuotes } from "source/common/modules/markdown-editor/commands/transforms/straighten-quotes";
import { stripDuplicateSpaces } from "source/common/modules/markdown-editor/commands/transforms/strip-duplicate-spaces";
import { toDoubleQuotes } from "source/common/modules/markdown-editor/commands/transforms/to-double-quotes";
import { toSentenceCase } from "source/common/modules/markdown-editor/commands/transforms/to-sentence-case";
import { toTitleCase } from "source/common/modules/markdown-editor/commands/transforms/to-title-case";
import { zapGremlins } from "source/common/modules/markdown-editor/commands/transforms/zap-gremlins";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

const configuration = configField.init(() => {
  const config = getDefaultConfig();
  config.autocorrect.magicQuotes.primary = "\u201c…\u201d";
  config.autocorrect.magicQuotes.secondary = "\u2018…\u2019";
  return config;
});

/** The document after a command on a selection, which `«` and `»` mark, or on the whole text. */
function transformed(command: StateCommand, marked: string): string {
  const [from, to] = [marked.indexOf("«"), marked.indexOf("»") - 1];
  const doc = from < 0 ? marked : marked.replace("«", "").replace("»", "");
  return afterCommand(command, doc, from < 0 ? 0 : from, from < 0 ? doc.length : to);
}

function afterCommand(command: StateCommand, doc: string, from: number, to: number): string {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.single(from, to),
    extensions: [markdownParser(), configuration],
  });
  command({ state, dispatch: (transaction) => (state = transaction.state) });
  return state.doc.toString();
}

const titleCase = toTitleCase("en-US");
const sentenceCase = toSentenceCase("en-US");

type Cases = Array<[string, string]>;

function describeCases(name: string, command: StateCommand, cases: Cases): void {
  describe(name, function () {
    for (const [input, output] of cases) {
      const title =
        input === output
          ? `leaves ${JSON.stringify(input)}`
          : `makes ${JSON.stringify(output)} of ${JSON.stringify(input)}`;
      it(title, function () {
        equal(transformed(command, input), output);
      });
    }
  });
}

describe("The transformations of selected text", function () {
  describeCases("To title case", titleCase, [
    ["A review of the literature", "A Review Of The Literature"],
    ["a", "A"],
    ["A review ✌️ of The Literature", "A Review ✌️ Of The Literature"],
    ["A review of ह Literature", "A Review Of ह Literature"],
    ["the fox of $x$ and K3", "The Fox Of $x$ And K3"],
    ["the $n$th term, un**believ**able", "The $n$th Term, Un**believ**able"],
    ["*all* of **the** ~~old~~ text", "*All* Of **The** ~~Old~~ Text"],
    ["a [link to it](http://a.org/b 'its title')", "A [Link To It](http://a.org/b 'its title')"],
    ["it«em one», item two", "itEm One, item two"],
  ]);

  describeCases("To sentence case", sentenceCase, [
    ["A Review of the Literature", "A review of the literature"],
    ["a", "A"],
    ["WRITE ONE SAMPLE SENTENCE.", "Write one sample sentence."],
    ["THE Quick Brown $X Y$ Surface", "The quick brown $X Y$ surface"],
    ["$K3$ Surfaces Are Here", "$K3$ surfaces are here"],
    ["*WRITE* A **SAMPLE**", "*Write* a **sample**"],
    ["WR**IT**E THIS", "Wr**it**e this"],
  ]);

  describeCases("Single quotes to double", singleQuotesToDouble, [
    ["'I love you,' said Elric", '"I love you," said Elric'],
    ["a 'quoted' word don't", 'a "quoted" word don\'t'],
    ["the authors' work, rock 'n' roll", 'the authors\' work, rock "n" roll'],
    ["'don't go,' and $f'(x) = 'a'$", '"don\'t go," and $f\'(x) = \'a\'$'],
    ["$f$'s zeros and $g$'s zeros", "$f$'s zeros and $g$'s zeros"],
    ["**'bold'** 'and **more**'", '**"bold"** "and **more**"'],
    ["the '90s\n\nand the '80s'", "the '90s\n\nand the \"80s\""],
    ["'", "'"],
  ]);

  describeCases("Ensure double quotes", toDoubleQuotes, [
    ["Oh 'such' joy & 'such' joy", 'Oh "such" joy & "such" joy'],
    ["The `code` of 'it'", 'The `code` of "it"'],
    ["Oh 'such joy", "Oh 'such joy"],
    ["Oh 'such' joy, «no» quotes", "Oh 'such' joy, no quotes"],
  ]);

  describeCases("Double quotes to single", doubleQuotesToSingle, [
    ['"I love you," said Elric', "'I love you,' said Elric"],
    ['"""', "'''"],
    ['`"a"` and "b"', "`\"a\"` and 'b'"],
  ]);

  describeCases("Straighten quotes", straightenQuotes, [
    ["“ ‘ ’ ”", `" ' ' "`],
    ["Ein „Testsatz mit ‚Anführungszeichen‘.“", `Ein "Testsatz mit 'Anführungszeichen'."`],
    ["Un «exemple de phrase» avec", "Un exemple de phrase avec"],
    ["avec des ‹guillemets›.", "avec des 'guillemets'."],
    ["「Japanese」 or 『Taiwanese』 marks", `"Japanese" or 'Taiwanese' marks`],
    ["`“a”` and “b”", '`“a”` and "b"'],
  ]);

  describeCases("Convert quotes to Magic Quotes", curlQuotes, [
    ['He said "hello" to her', "He said \u201chello\u201d to her"],
    ["He said 'hello' to her", "He said \u2018hello\u2019 to her"],
    ['He said ("hello") and-"hello"', "He said (\u201chello\u201d) and-\u201chello\u201d"],
    ['"It\'s here," he said', "\u201cIt\u2019s here,\u201d he said"],
    ['He said"hello"to her', "He said\u201dhello\u201dto her"],
    ['One\n"two"', "One\n\u201ctwo\u201d"],
    ['"«Hello» you"', '"Hello you"'],
    ['Hello«" you»', "Hello\u201d you"],
    ['**"bold"** and `"code"`', '**\u201cbold\u201d** and `"code"`'],
    ["$f$'s zeros", "$f$\u2019s zeros"],
  ]);

  describeCases("Double quotes to italics", quotesToItalics("_"), [
    ['"Cultures in Orbit" and "Orbit"', "_Cultures in Orbit_ and _Orbit_"],
    ['5" and 6" long', '5" and 6" long'],
    ['a "b\n\nc" d', 'a "b\n\nc" d'],
    ['`"a"` "«b»"', '`"a"` "b"'],
  ]);

  describeCases("Italics to quotes", italicsToQuotes, [
    ["_Cultures in Orbit_ and *Orbit*", '"Cultures in Orbit" and "Orbit"'],
    ["_Cultures **in** Orbit_", '"Cultures **in** Orbit"'],
    ["a rogue _ and a rogue *", "a rogue _ and a rogue *"],
    ["$a_1 b_1$ and `*x*` and snake_case_name", "$a_1 b_1$ and `*x*` and snake_case_name"],
    ["_Cultures_ in «Orbit»", "_Cultures_ in Orbit"],
  ]);

  describeCases("Remove line breaks", removeLineBreaks, [
    ["How\nhappy I am", "How happy I am"],
    ["How \n happy  \nI\nam \n        gone!", "How happy I am gone!"],
    ["One\n\n\n\nTwo\nthree", "One\n\nTwo three"],
    ["One\ntwo «three»", "One\ntwo three"],
    ["One\\\ntwo", "One\\\ntwo"],
    ["> One\n> two", "> One two"],
    ["- One\n  two\n- three", "- One two\n- three"],
    ["So\n$$\nx\n$$\nholds\nhere", "So\n$$\nx\n$$\nholds here"],
    ["a) one\nb) two", "a) one\nb) two"],
    ["Term\n: Its meaning", "Term\n: Its meaning"],
    ["# One\ntwo\nthree", "# One\ntwo three"],
  ]);

  describeCases("Strip duplicate spaces", stripDuplicateSpaces, [
    ["One (  ) two     three", "One ( ) two three"],
    ["- One\n    - two  three\nfour  \nfive", "- One\n    - two three\nfour  \nfive"],
    ["No \t \t\t change", "No \t \t\t change"],
    ["`a  b` $a  b$  c", "`a  b` $a  b$ c"],
  ]);

  describeCases("Add spaces around em-dashes", addSpacesAroundEmdashes, [
    ["blush—curious —a— b", "blush — curious — a — b"],
    ["blush — curious", "blush — curious"],
    ["«blush»—curious", "blush—curious"],
    ["`a—b`—c", "`a—b` — c"],
    ["**a**—b *—c—*", "**a** — b *— c —*"],
  ]);

  describeCases("Remove spaces around em-dashes", removeSpacesAroundEmdashes, [
    ["blush — curious    —   you", "blush—curious—you"],
    ["`a — b` — c", "`a — b`—c"],
  ]);

  describe("Zap gremlins", function () {
    it("removes the control characters, the soft hyphen and the hair space, in code too", function () {
      const kept = ["\t", "\n", "\f", "\r"];
      const control = Array.from({ length: 0x20 }, (_, code) => String.fromCharCode(code));
      const gremlins = [...control.filter((sign) => !kept.includes(sign)), "\u00AD", "\u200A"];
      for (const gremlin of gremlins) {
        equal(
          transformed(zapGremlins, `Te${gremlin}xt \`co${gremlin}de\``),
          "Text `code`",
          JSON.stringify(gremlin),
        );
      }
    });

    it("leaves tabs, page breaks and line breaks", function () {
      equal(transformed(zapGremlins, "One\ttwo\f\nthree"), "One\ttwo\f\nthree");
    });
  });

  const commands: Record<string, StateCommand> = {
    "To title case": titleCase,
    "To sentence case": sentenceCase,
    "Single quotes to double": singleQuotesToDouble,
    "Ensure double quotes": toDoubleQuotes,
    "Double quotes to single": doubleQuotesToSingle,
    "Straighten quotes": straightenQuotes,
    "Convert quotes to Magic Quotes": curlQuotes,
    "Double quotes to italics": quotesToItalics("*"),
    "Italics to quotes": italicsToQuotes,
    "Remove line breaks": removeLineBreaks,
    "Strip duplicate spaces": stripDuplicateSpaces,
    "Add spaces around em-dashes": addSpacesAroundEmdashes,
    "Remove spaces around em-dashes": removeSpacesAroundEmdashes,
  };

  // Each holds letters of both cases, all quotes, two spaces, an em-dash, and
  // an emphasis: what some transformation would take.
  const inner = `aB  'c' "d" ‘e’ “f” *g* H—i`;
  const objects: Record<string, string> = {
    "a formula": `$${inner}$`,
    "a displayed formula": `$$\n${inner}\nx\n$$`,
    "a formula in \\(…\\)": `\\(${inner}\\)`,
    code: `\`${inner}\``,
    "a code block": `\n\n~~~ {.python caption="A  b"}\n${inner}\nx\n~~~\n\n`,
    "an indented code block": `\n\n    ${inner}\n    x\n\n`,
    "raw TeX": `\n\n\\begin{equation}\n${inner}\nx\n\\end{equation}\n\n`,
    "a TeX command": `\\myCommand{aB}`,
    "a citation": "[@smithAb2020, p. 3]",
    "a citation in the text": "@smithAb2020",
    "a cross reference": "[-@fig:anAb]",
    "an address": "<http://a.org/aB>",
    "a link's address and title": `[1](http://a.org/aB "c  D")`,
    "a link by its label": "[1][aB  c]",
    "a figure's address and label": `![1](aB--c.png "d  E"){#fig:aB .cD width="5  em"}`,
    "a wiki link": "[[aB  c]]",
    "a tag": "#aB",
    "a comment": `<!-- ${inner} -->`,
    "an HTML tag": `<span class="aB  c">1</span>`,
    "a footnote's label": "[^aB]",
    "an entity": "&Eacute;",
  };

  for (const [name, command] of Object.entries(commands)) {
    describe(`${name} leaves`, function () {
      for (const [object, source] of Object.entries(objects)) {
        it(object, function () {
          const doc = `12 ${source} 34`;
          equal(transformed(command, doc), doc);
        });
      }

      it("the front matter", function () {
        const doc = `---\ntitle: "aB  c—d"\nmacros:\n  x: '\\aB'\n---\n\n12`;
        equal(transformed(command, doc), doc);
      });

      it("the label of a heading, of a block and of a link", function () {
        const doc = `# 1 {#sec:aB}\n\n::: {.theorem #thm:aB title="1  2"}\n3\n:::\n\n[aB  c]: http://a.org/aB "d  E"`;
        equal(transformed(command, doc), doc);
      });

      it("a text that is not selected", function () {
        const doc = `It's "so" *it* 'is'  a—b — c\nd`;
        equal(afterCommand(command, doc, 4, 4), doc);
      });
    });
  }
});
