import "./provision-renderer-window-seams";
import { strict as assert } from "node:assert";
import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { LanguageClient } from "@common/modules/language-client/language-client";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { getConfigTemplate } from "@providers/config/get-config-template";
import { rm } from "fs/promises";
import { completionSourceOf } from "source/common/modules/markdown-editor/autocomplete/completion-presentation";
import {
  phraseCompletionSource,
  phraseCompletionsField,
} from "source/common/modules/markdown-editor/autocomplete/phrases";
import { texCommandCompletionSource } from "source/common/modules/markdown-editor/autocomplete/tex";
import { languageDocument } from "source/common/modules/markdown-editor/plugins/language-document";
import type { TexCommandVocabulary } from "source/types/common/tex-vocabulary";
import { ServiceConfig } from "source/workspace-service/service-config";
import { flowmarkTexVocabulary } from "./flowmark-tex-vocabulary-fixture";
import {
  IndexedFiles,
  LanguageService,
  openTestDocument,
  type TestDocument,
} from "./language-service-seam";

const bs = String.fromCharCode(92);

/** A text in a document of `kind`, and the vocabulary that Flowmark gives. */
interface Written {
  doc: string;
  vocabulary: TexCommandVocabulary;
  extension: string;
}

function written(
  doc: string,
  vocabulary: TexCommandVocabulary,
  extension: "md" | "tex" | "yaml" = "md",
): Written {
  return { doc, vocabulary, extension };
}

/** The document at a language server whose Flowmark gives the vocabulary. */
async function withDocument<Result>(
  { doc, extension }: Pick<Written, "doc" | "extension">,
  texVocabulary: () => Promise<TexCommandVocabulary>,
  ask: (document: TestDocument) => Promise<Result>,
): Promise<Result> {
  const config = new ServiceConfig(getConfigTemplate("en-US"));
  const service = new LanguageService(new IndexedFiles(), config, "", { texVocabulary });
  const client = new LanguageClient((take) => {
    take(service.connect());
  });
  try {
    return await ask(openTestDocument(client, `/notes/typing.${extension}`, doc));
  } finally {
    service.close();
  }
}

async function completionFor(
  { doc, vocabulary, extension }: Written,
  pos = doc.length,
  explicit = true,
): Promise<CompletionResult | null> {
  return await withDocument(
    { doc, extension },
    async () => vocabulary,
    async (document) => {
      const state = EditorState.create({
        doc,
        extensions: languageDocument.of(() => document.languageDocument ?? null),
      });
      return await texCommandCompletionSource(new CompletionContext(state, pos, explicit));
    },
  );
}

function optionLabels(result: CompletionResult | null): string[] {
  return result?.options.map((option) => option.label) ?? [];
}

describe("package-aware TeX command completion", function () {
  this.timeout(60_000);

  // A central macro tree that loads no package, and one that loads mathtools
  let bare: TexCommandVocabulary;
  let withMathtools: TexCommandVocabulary;
  const homes: string[] = [];

  // The macros that the author has for each document
  let invoke: typeof window.ipc.invoke;
  before(function () {
    invoke = window.ipc.invoke;
    window.ipc.invoke = (async (channel: string) => {
      assert.equal(channel, "mathjax-macros");
      return { xauthored: bs + "xfoo" };
    }) as typeof window.ipc.invoke;
  });

  after(function () {
    window.ipc.invoke = invoke;
  });

  before(async function () {
    for (const [file, text] of [
      ["base.tex", bs + "newcommand{" + bs + "ZZ}{x}\n"],
      ["base.sty", bs + "RequirePackage{mathtools}\n"],
    ]) {
      const fixture = await flowmarkTexVocabulary(file, text);
      homes.push(fixture.home);
      if (file === "base.tex") {
        bare = fixture.vocabulary;
      } else {
        withMathtools = fixture.vocabulary;
      }
    }
  });

  after(async function () {
    for (const home of homes) {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("tells the author once that Flowmark gives no vocabulary", async function () {
    let asked = 0;
    await withDocument(
      { doc: "$" + bs + "xma", extension: "md" },
      async () => {
        asked += 1;
        throw new Error("Flowmark is not installed");
      },
      async ({ languageDocument }) => {
        assert.ok(languageDocument !== undefined);
        await assert.rejects(languageDocument.completions(5), ({ message }) =>
          /Flowmark is not installed/.test(message),
        );
        assert.deepEqual(await languageDocument.completions(5), []);
        assert.equal(asked, 1);
      },
    );
  });

  it("opens the list by itself after the first letter", async function () {
    const command = written("$" + bs + "x", bare);
    assert.equal(await completionFor(command, 2, false), null);
    assert.notEqual(await completionFor(command, 2, true), null);
    assert.notEqual(await completionFor(command, 3, false), null);
  });

  it("puts the macros of the document before the commands of its packages", async function () {
    const doc = [bs + "newcommand{" + bs + "xmine}{x}", "$" + bs + "x"].join("\n");
    const options = (await completionFor(written(doc, withMathtools)))?.options ?? [];
    const best = [...options].sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0))[0];
    assert.equal(best.label, bs + "xmine");
    assert.equal(completionSourceOf(best), "Macro");
  });

  it("puts the commands that the document uses before those that nothing uses", async function () {
    const doc = ["$" + bs + "xmapsto{f}$", "", "$" + bs + "x"].join("\n");
    const options = (await completionFor(written(doc, withMathtools)))?.options ?? [];
    const best = [...options].sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0))[0];
    assert.equal(best.label, bs + "xmapsto");
  });

  it("offers the commands of the packages that the central macro tree loads", async function () {
    const doc = "$" + bs + "xma";
    assert.ok(!optionLabels(await completionFor(written(doc, bare))).includes(bs + "xmapsto"));
    const option = (await completionFor(written(doc, withMathtools)))?.options.find(
      (candidate) => candidate.label === bs + "xmapsto",
    );
    assert.equal(option?.detail, "[mathtools]");
  });

  it("activates mathtools and its amsmath/amsopn closure from header-includes", async function () {
    const doc = [
      "---",
      "header-includes:",
      "  - " + bs + "usepackage{mathtools}",
      "---",
      "",
      "$" + bs + "xma",
    ].join("\n");
    const result = await completionFor(written(doc, bare));
    const labels = optionLabels(result);
    assert.ok(labels.includes(bs + "xmapsto"));
    assert.ok(labels.includes(bs + "operatorname"));
    assert.equal(result?.from, doc.lastIndexOf(bs));
  });

  it("offers the commands of the class entry of a document class", async function () {
    const doc = [bs + "documentclass{amsart}", bs + "MRh"].join("\n");
    assert.ok(optionLabels(await completionFor(written(doc, bare, "tex"))).includes(bs + "MRhref"));
    assert.ok(
      !optionLabels(await completionFor(written(bs + "MRh", bare, "tex"))).includes(bs + "MRhref"),
    );
  });

  it("offers commands in raw TeX but never in ordinary code examples", async function () {
    const ordinary = ["~~~tex", bs + "usepackage{mathtools}", bs + "xma", "~~~"].join("\n");
    const ordinaryPos = ordinary.indexOf(bs + "xma") + 4;
    assert.equal(await completionFor(written(ordinary, bare), ordinaryPos), null);

    const raw = ["~~~{=latex}", bs + "usepackage{mathtools}", bs + "xma", "~~~"].join("\n");
    const rawPos = raw.indexOf(bs + "xma") + 4;
    assert.ok(
      optionLabels(await completionFor(written(raw, bare), rawPos)).includes(bs + "xmapsto"),
    );
  });

  // Pandoc reads TeX from header-includes only; another key of the block is a string
  it("reads only header-includes of the metadata block", async function () {
    const doc = [
      "---",
      "title: " + bs + "xma",
      "header-includes:",
      "  - " + bs + "usepackage{mathtools}",
      "---",
      "",
      "$" + bs + "xma",
    ].join("\n");
    const titlePos = doc.indexOf(bs + "xma") + 4;
    assert.equal(await completionFor(written(doc, bare), titlePos), null);
    assert.ok(optionLabels(await completionFor(written(doc, bare))).includes(bs + "xmapsto"));
  });

  it("works in LaTeX documents and Pandoc YAML header-includes", async function () {
    const latex = [bs + "usepackage{mathtools}", bs + "xma"].join("\n");
    assert.ok(
      optionLabels(await completionFor(written(latex, bare, "tex"))).includes(bs + "xmapsto"),
    );

    const yaml = [
      "header-includes:",
      "  - " + bs + "usepackage{mathtools}",
      "  - " + bs + "xma",
    ].join("\n");
    assert.ok(
      optionLabels(await completionFor(written(yaml, bare, "yaml"))).includes(bs + "xmapsto"),
    );
  });

  it("does not interpret unrelated YAML or frontmatter strings as TeX", async function () {
    const yaml = [
      "windows-path: C:" + bs + "Users" + bs + "notes",
      "other: " + bs + "xma",
      "header-includes:",
      "  - " + bs + "usepackage{mathtools}",
      "  - " + bs + "xma",
    ].join("\n");
    const otherPos = yaml.indexOf("other: ") + "other: ".length + 4;
    const headerPos = yaml.lastIndexOf(bs + "xma") + 4;
    assert.equal(await completionFor(written(yaml, bare, "yaml"), otherPos), null);
    assert.ok(
      optionLabels(await completionFor(written(yaml, bare, "yaml"), headerPos)).includes(
        bs + "xmapsto",
      ),
    );
  });

  it("does not interpret path fragments as raw TeX commands in Markdown", async function () {
    const doc = "Windows path C:" + bs + "Users" + bs + "notes and prose.";
    const pos = doc.indexOf(bs + "Users") + 4;
    assert.equal(await completionFor(written(doc, bare), pos), null);
  });

  // The declaration forms of the central macro tree, without braces around the name (#203)
  it("offers each macro that the document declares, in each declaration form", async function () {
    const doc = [
      bs + "newcommand" + bs + "Restriction[2]{" + bs + "mathrm{Res}^{#1}_{#2}}",
      bs + "renewcommand*" + bs + "Rring{" + bs + "mathbb{R}}",
      bs + "DeclareMathOperator" + bs + "Rank{rank}",
      bs + "DeclarePairedDelimiter" + bs + "Rabs{" + bs + "lvert}{" + bs + "rvert}",
      bs + "NewDocumentCommand" + bs + "Rset{m}{" + bs + "{#1" + bs + "}}",
      bs + "newcommand{" + bs + "Rbraced}{x}",
      bs + "R",
    ].join("\n");
    const userMacros = (await completionFor(written(doc, bare, "tex")))?.options
      .filter((option) => option.detail === "[user macro]")
      .map((option) => option.label)
      .sort();
    assert.deepEqual(
      userMacros,
      ["Rabs", "Rank", "Rbraced", "Restriction", "Rring", "Rset"].map((name) => bs + name),
    );
  });

  it("keeps prose dictionaries out of backslash command contexts", async function () {
    const phraseState = EditorState.create({
      doc: bs + "Sm",
      extensions: [
        markdownParser({ zknLinkParserConfig: { format: "link|title" } }),
        phraseCompletionsField.init(() => [{ text: "Smith-Minkowski-Siegel", source: "math.txt" }]),
      ],
    });
    const phraseResult = await phraseCompletionSource(
      new CompletionContext(phraseState, phraseState.doc.length, true),
    );
    assert.equal(phraseResult, null);
  });
});
