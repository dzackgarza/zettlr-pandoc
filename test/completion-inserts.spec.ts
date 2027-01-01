/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of what the completion list inserts
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Takes every TeX entry of the completion list at each kind of
 *                  place: a closed and an open formula, a TikZ figure, and
 *                  after a typed `\begin{` with and without the brace that the
 *                  editor writes. The text has balanced braces and nothing of
 *                  the snippet syntax, and its last field leaves the entry.
 *
 * END HEADER
 */

// Installs process-wide test doubles; it must load before the modules that read them.
import "./provision-renderer-window-seams";
import { strict as assert } from "node:assert";
import {
  type Completion,
  CompletionContext,
  type CompletionSource,
  nextSnippetField,
} from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { documentTexCommands } from "@dzack/pandoc-editor/util/document-tex-commands";
import { AUTOCOMPLETE_SOURCES } from "source/common/modules/markdown-editor/autocomplete";
import { phraseCompletionsField } from "source/common/modules/markdown-editor/autocomplete/phrases";
import { __resetProseCompletionCacheForTests } from "source/common/modules/markdown-editor/autocomplete/prose-dictionary";
import { snippetsUpdateField } from "source/common/modules/markdown-editor/autocomplete/snippets";
import {
  __resetTikzTemplateCompletionCacheForTests,
  texCommandSource,
} from "source/common/modules/markdown-editor/autocomplete/tex-commands";
import {
  __texConstructionsForTests,
  texConstructionSource,
} from "source/common/modules/markdown-editor/autocomplete/tex-constructions";
import { configField } from "source/common/modules/markdown-editor/util/configuration";

/** A document with `|` at the caret. */
function open(marked: string): EditorView {
  const pos = marked.indexOf("|");
  return new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: marked.slice(0, pos) + marked.slice(pos + 1),
      selection: { anchor: pos },
      extensions: [
        markdownParser(),
        configField,
        documentTexCommands,
        snippetsUpdateField,
        phraseCompletionsField,
      ],
    }),
  });
}

/** The entries of a source at the caret of a document, each with where it starts. */
async function entriesAt(
  source: CompletionSource,
  marked: string,
): Promise<Array<{ from: number; option: Completion }>> {
  const view = open(marked);
  const { state } = view;
  const result = await source(new CompletionContext(state, state.selection.main.head, false));
  view.destroy();
  return result?.options.map((option) => ({ from: result.from, option })) ?? [];
}

/** What the document is after an entry was taken, with `|` at the caret after the last field. */
function taken(marked: string, { from, option }: { from: number; option: Completion }): string {
  const view = open(marked);
  const to = view.state.selection.main.head;
  if (typeof option.apply === "function") {
    option.apply(view, option, from, to);
  } else {
    const insert = option.apply ?? option.label;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
    });
  }
  for (let fields = 0; nextSnippetField(view); fields++) {
    assert.ok(fields < 20, `${option.label} has no last field`);
  }
  const { head } = view.state.selection.main;
  const text = view.state.doc.toString();
  view.destroy();
  return `${text.slice(0, head)}|${text.slice(head)}`;
}

/** How far the braces that TeX groups with are from balance. */
function openBraces(text: string): number {
  const groups = text.replace(/\\\\/gu, "").replace(/\\[{}]/gu, "");
  return groups.split("{").length - groups.split("}").length;
}

describe("What the completion list inserts", function () {
  let originalInvoke: typeof window.ipc.invoke;

  beforeEach(function () {
    originalInvoke = window.ipc.invoke;
    __resetTikzTemplateCompletionCacheForTests();
    __resetProseCompletionCacheForTests();
    window.ipc.invoke = (async (channel: string) => {
      switch (channel) {
        case "tikz-completion-commands":
          return [
            { label: "\\tikzfig", argumentCount: 2 },
            { label: "\\QHS", argumentCount: 0 },
          ];
        case "mathjax-macros":
          return {
            ZZ: "\\mathbb{Z}",
            pair: ["#1#2", 2],
            optpair: ["#1:#2", 2, "left"],
          };
        case "tex-macro-commands":
          return { commands: ["\\CompilerOnly"], notRead: [] };
        default:
          return undefined;
      }
    }) as typeof window.ipc.invoke;
  });
  afterEach(function () {
    window.ipc.invoke = originalInvoke;
    document.body.replaceChildren();
  });

  const PLACES = [
    "Let $x + @$ be",
    "Let $x + @",
    "$$\nx + @\n$$",
    "$$\nx + @",
    "Let \\(x + @\\) be",
    "Let \\(x + @",
    "```tikz\n@\n```",
    "```tikzcd\n@\n```",
  ];

  for (const place of PLACES) {
    it(`each command at ${JSON.stringify(place)}`, async function () {
      const marked = place.replace("@", "\\|");
      const entries = await entriesAt(texCommandSource, marked);
      assert.ok(entries.length > 300, String(entries.length));
      const outside = openBraces(marked);
      const wrong = entries.filter((entry) => {
        const text = taken(marked, entry);
        // `\begin{` opens the list of the environments, which closes it.
        const braces = text.includes("\\begin{|") ? 1 : 0;
        return (
          /\$(?:\d|\{)/u.test(text) ||
          openBraces(text) !== outside + braces ||
          !text.startsWith(place.split("@")[0]) ||
          !text.endsWith(place.split("@")[1])
        );
      });
      assert.deepEqual(
        wrong.map((entry) => taken(marked, entry)),
        [],
      );
    });

    it(`each construction at ${JSON.stringify(place)}`, async function () {
      const outside = openBraces(place);
      const [before, after] = place.split("@");
      let count = 0;
      for (const { triggers, body } of __texConstructionsForTests) {
        for (const trigger of triggers) {
          const marked = place.replace("@", `${trigger}|`);
          for (const entry of await entriesAt(texConstructionSource, marked)) {
            if (entry.option.label !== trigger) {
              continue;
            }
            count++;
            // The body as the author reads it: the fields with their names.
            const expected = body
              .replace(/\$\{\d+:([^}]*)\}/gu, "$1")
              .replace(/\$\{\d+\}/gu, "")
              .replace(/\$0$/u, "|")
              .replaceAll("\t", "  ");
            const text = taken(marked, entry);
            assert.equal(text, `${before}${expected}${after}`);
            assert.equal(openBraces(text), outside);
          }
        }
      }
      assert.ok(count > 0);
    });

    for (const brace of ["", "}"]) {
      it(`each environment after \\begin{${brace} at ${JSON.stringify(place)}`, async function () {
        const marked = place.replace("@", `\\begin{|${brace}`);
        const [before, after] = place.split("@");
        const entries = await entriesAt(texCommandSource, marked);
        assert.ok(entries.some(({ option }) => option.label === "align"));
        for (const entry of entries) {
          const text = taken(marked, entry);
          const { label } = entry.option;
          assert.ok(text.startsWith(`${before}\\begin{${label}}`), text);
          assert.ok(text.endsWith(`\n\\end{${label}}${after}`), text);
          assert.equal(openBraces(text), openBraces(place), text);
          assert.ok(!/\$(?:\d|\{)/u.test(text), text);
        }
      });
    }
  }

  it("shows in the panel of an entry the text and not the marks of its fields", async function () {
    const entries = [
      ...(await entriesAt(texCommandSource, "Let $\\|$ be")),
      ...(await entriesAt(texCommandSource, "Let $\\begin{|}$ be")),
      ...(await entriesAt(texConstructionSource, "Let $vmatrix|$ be")),
    ];
    assert.ok(entries.length > 300);
    for (const { option } of entries) {
      assert.ok(typeof option.info === "function", option.label);
      const panel = (await option.info(option)) as HTMLElement;
      const shown = panel.textContent ?? "";
      assert.ok(shown.includes("Inserts"), shown);
      assert.ok(!/\$(?:\d|\{)/u.test(shown), shown);
    }
  });

  it("offers only environments after \\begin{ and no word after \\end{", async function () {
    const labels = async (marked: string): Promise<string[]> => {
      const lists = await Promise.all(
        AUTOCOMPLETE_SOURCES.filter((source) => source !== AUTOCOMPLETE_SOURCES[7]).map((source) =>
          entriesAt(source, marked),
        ),
      );
      return lists.flat().map(({ option }) => option.label);
    };
    const pmatrix = await labels("$$\npmat pmatter \\begin{pmat|}\n$$");
    assert.ok(pmatrix.includes("pmatrix"));
    assert.ok(!pmatrix.includes("pmat") && !pmatrix.includes("pmatter"), pmatrix.join());
    assert.deepEqual(await labels("$$\npmatter \\end{pmat|}\n$$"), []);
  });

  const LISTED: ReadonlyArray<readonly [string, string]> = [
    ["a formula on the line", "Let $x + @"],
    ["a formula after an amount", "It costs $5 and $x + @"],
    ["a formula after a closed one", "With $a$ and $x + @"],
    ["a formula in a list", "- One\n- Let $x + @"],
    ["a display formula", "Some text.\n\n$$\nx + @"],
    ["a display formula on its second line", "$$\nx\n+ @"],
    ["a formula in \\(", "Let \\(x + @"],
    ["a formula in \\[", "\\[\nx + @"],
  ];
  for (const [name, place] of LISTED) {
    it(`offers in ${name} that is not closed what it offers in a closed one`, async function () {
      for (const typed of ["\\Z", "\\begin{ali", "pmat"]) {
        const at = async (marked: string): Promise<string[]> => {
          const lists = await Promise.all(
            [texCommandSource, texConstructionSource].map((source) => entriesAt(source, marked)),
          );
          return lists.flat().map(({ option }) => option.label);
        };
        const closed = await at(`Let $x + ${typed}|$ be`);
        assert.ok(closed.length > 0);
        assert.deepEqual(await at(place.replace("@", `${typed}|`)), closed);
      }
    });
  }

  const NOT_LISTED = {
    prose: "Some @",
    "prose after an amount": "It costs $5 and @",
    "prose after a closed formula": "With $a$ and @",
    "the paragraph after an open formula": "Let $x\n\nand @",
    code: "Write `$x + @` here",
    "a code block": "```sh\necho $x @\n```",
  };
  for (const [name, place] of Object.entries(NOT_LISTED)) {
    it(`offers no construction in ${name}`, async function () {
      assert.deepEqual(await entriesAt(texConstructionSource, place.replace("@", "pmat|")), []);
      assert.deepEqual(await entriesAt(texCommandSource, place.replace("@", "\\Z|")), []);
    });
  }

  it("changes both names of an environment that has an end, and no other one", async function () {
    const take = async (marked: string): Promise<string> => {
      const entries = await entriesAt(texCommandSource, marked);
      const entry = entries.find(({ option }) => option.label === "pmatrix");
      assert.ok(entry !== undefined);
      return taken(marked, entry);
    };
    assert.equal(
      await take("$$\n\\begin{b|matrix} a \\end{bmatrix}\n$$"),
      "$$\n\\begin{pmatrix}| a \\end{pmatrix}\n$$",
    );
    assert.equal(
      await take("$$\n\\begin{pm|} a \\begin{pm} b \\end{pm} \\end{pm}\n$$"),
      "$$\n\\begin{pmatrix}| a \\begin{pm} b \\end{pm} \\end{pmatrix}\n$$",
    );
    // The end is that of the environment around it.
    assert.equal(
      await take("$$\n\\begin{pmatrix} \\begin{pmatrix|} \\end{pmatrix}\n$$"),
      "$$\n\\begin{pmatrix} \\begin{pmatrix}\n  |\n\\end{pmatrix} \\end{pmatrix}\n$$",
    );
  });
});
