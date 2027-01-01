/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the language server and its client
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A window's language client and the server of the workspace
 *                  service over a real message port: which text the server
 *                  answers from, and what the client gets.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { type Completion, CompletionContext } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { DiagnosticSource } from "@common/language-server/diagnostics";
import type {
  DefinitionMatches,
  DefinitionQuery,
} from "@common/language-server/document-references";
import { fileUriOf, pathOfFileUri } from "@common/language-server/file-uri";
import type { EditorReferences } from "@common/modules/language-client/document-workspace";
import { LanguageClient } from "@common/modules/language-client/language-client";
import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import type { PortEnd } from "@common/workspace-connection/port-end";
import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import type { ReferenceOccurrence } from "@dzack/pandoc-editor/references/types";
import { documentHeadings } from "@dzack/pandoc-editor/util/document-headings";
import { type ConfigOptions, getConfigTemplate } from "@providers/config/get-config-template";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { autocompleteSourceFor } from "source/common/modules/markdown-editor/autocomplete";
import { citing } from "source/common/modules/markdown-editor/autocomplete/citing";
import { files } from "source/common/modules/markdown-editor/autocomplete/files";
import { tags } from "source/common/modules/markdown-editor/autocomplete/tags";
import { languageDocument } from "source/common/modules/markdown-editor/plugins/language-document";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { countAll } from "source/common/util/counter";
import { ServiceConfig } from "source/workspace-service/service-config";
import { setFlagsFromString } from "v8";
import { runInNewContext } from "vm";
import type { DocumentSymbol } from "vscode-languageserver-protocol";
import {
  IndexedFiles,
  LanguageService,
  openTestDocument,
  type TestDocument,
} from "./language-service-seam";

const WORKS: CSLItem[] = [
  { id: "ito2019", type: "book", "container-title": "Compositio" },
  {
    id: "lin2001",
    type: "book",
    author: [{ family: "Lin" }, { literal: "NSF" }],
    title: "Lattices",
    issued: { "date-parts": [[2001, 3]] },
  },
  {
    id: "soto2020",
    type: "book",
    editor: [{ family: "Soto" }],
    title: "Moduli",
    issued: { literal: "in press" },
  },
  // A range without its start (`date = {/1990}`): the year 0 is none.
  {
    id: "weil1990",
    type: "book",
    author: [{ family: "Weil" }],
    title: "Lectures",
    issued: { "date-parts": [[0], [1990]] },
  },
];

/** Every file of the workspace is read, so no answer comes in parts. */
const noPart = (): never => assert.fail("An answer came in parts");

const LONG_TEXT = "A line of the text.\n".repeat(100);

describe("The language server", function () {
  let service: LanguageService;
  let directory: string;
  let config: ServiceConfig;
  let indexed: IndexedFiles;

  function configure(
    linkFormat: "link|title" | "title|link",
    change: (options: ConfigOptions) => void = () => {},
  ): void {
    const options = getConfigTemplate("en-US");
    change(options);
    options.zkn.linkFormat = linkFormat;
    options.app.openWorkspaces = [directory];
    config.replace(options, "zkn.linkFormat");
  }

  /** The port of a client to the server that runs now. */
  function connect(): PortEnd {
    return service.connect();
  }

  function open(client: LanguageClient, name: string, text: string): TestDocument {
    return openTestDocument(client, path.join(directory, name), text);
  }

  /** The names of the files that the targets of the document name, by target. */
  async function targetsOf(document: TestDocument): Promise<Record<string, string>> {
    const targets = (await document.languageDocument?.wikilinkTargets()) ?? new Map();
    return Object.fromEntries(
      [...targets].map(([target, file]) => [target, path.relative(directory, file)]),
    );
  }

  async function headingsOf(document: TestDocument): Promise<string[]> {
    const headings = await document.languageDocument?.headings();
    return headings?.map(({ text }) => text) ?? [];
  }

  beforeEach(function () {
    directory = mkdtempSync(path.join(tmpdir(), "language-server-"));
    config = new ServiceConfig(getConfigTemplate("en-US"));
    configure("link|title");
    indexed = new IndexedFiles();
    service = new LanguageService(indexed, config, directory, {
      unknownWords: ["wrod", "don’tt", "héllo"],
      works: WORKS,
    });
  });

  afterEach(function () {
    service.close();
    rmSync(directory, { recursive: true });
  });

  describe("a format while the author types", function () {
    afterEach(async () => await service.flowmark.shutdown());

    const text =
      "A  line   with blanks.\n\n| a | b |\n|--|--|\n| one | two |\n\nThe last paragraph\n";
    const formatted =
      "A line with blanks.\n\n| a | b |\n| --- | --- |\n| one | two |\n\nThe last paragraph\n";

    /** Formats the text, in which `type` puts a word during the format. */
    async function format(at: string, word: string, source = text) {
      const client = new LanguageClient((take) => take(connect()));
      const document = open(client, "a.md", source);
      let from = source.indexOf(at) + at.length;
      const applied = document.languageDocument?.format((changes) => {
        document.dispatch({ changes, userEvent: "format" });
      });
      for (const letter of word) {
        document.dispatch({
          changes: { from, insert: letter },
          selection: { anchor: from + 1 },
          userEvent: "input.type",
        });
        from++;
      }
      return { applied: await applied, state: document.state };
    }

    it("keeps each letter and the caret at their place", async function () {
      const { applied, state } = await format("last paragraph", " of it");
      assert.equal(applied, true);
      assert.equal(state.doc.toString(), formatted.replace("paragraph", "paragraph of it"));
      assert.ok(state.sliceDoc(0, state.selection.main.head).endsWith("paragraph of it"));
    });

    it("puts the line end behind what the author typed at the end of the text", async function () {
      const source = text.trimEnd();
      for (const word of [" of it", " of it\n"]) {
        const { applied, state } = await format("last paragraph", word, source);
        assert.equal(applied, true);
        const expected = formatted.replace("paragraph", "paragraph of it");
        assert.equal(state.doc.toString(), expected);
        assert.equal(
          state.selection.main.head,
          expected.indexOf(" of it") + word.length,
          "the caret stays behind the last letter",
        );
      }
    });

    it("changes nothing when the author wrote where the format changes the text", async function () {
      const { applied, state } = await format("A ", "long");
      assert.equal(applied, false);
      assert.equal(state.doc.toString(), text.replace("A  line", "A long line"));
    });
  });

  it("gives the headings that the syntax tree of the editor has", async function () {
    const source =
      "# One {#first}\n\n### Deep\n\ntext\n\n## Two\n\nSetext\n======\n\n::: {.x}\n\n## In a div\n\n:::\n";
    const client = new LanguageClient((take) => take(connect()));
    const document = open(client, "a.md", source);
    const state = EditorState.create({ doc: source, extensions: markdownParser() });
    const tree = ensureSyntaxTree(state, source.length, 5000);
    assert(tree !== null);
    assert.deepEqual(
      await document.languageDocument?.headings(),
      documentHeadings(state.doc, tree).map((heading, index) => ({
        ...heading,
        number: ["1", "1.1", "1A", "2", "2A"][index],
      })),
    );
  });

  it("nests the sections as the Markdown server of VS Code does", async function () {
    const client = new LanguageClient((take) => take(connect()));
    open(client, "a.md", "# A\n\n## B\n\ntext\n\n# C\n");
    const symbols = await client.request<unknown, DocumentSymbol[]>("textDocument/documentSymbol", {
      textDocument: { uri: fileUriOf(path.join(directory, "a.md")) },
    });
    assert.deepEqual(
      symbols.map(({ name, range }) => [name, range.start.line, range.end.line]),
      [
        ["# A", 0, 6],
        ["# C", 6, 7],
      ],
    );
    assert.deepEqual(
      symbols[0].children?.map(({ name, detail }) => [name, detail]),
      [["## B", "b"]],
    );
  });

  it("lets go of an answer that the one who asked no longer has, while the connection stays", async function () {
    const client = new LanguageClient((take) => take(connect()));
    open(client, "a.md", "# A\n\n## B\n");
    const ask = async (): Promise<WeakRef<DocumentSymbol[]>> =>
      new WeakRef(
        await client.request<unknown, DocumentSymbol[]>("textDocument/documentSymbol", {
          textDocument: { uri: fileUriOf(path.join(directory, "a.md")) },
        }),
      );
    const answers = [await ask(), await ask(), await ask()];
    await ask(); // The last message can stay in the port until the next one comes.
    await new Promise((resolve) => setImmediate(resolve));
    setFlagsFromString("--expose-gc");
    (runInNewContext("gc") as () => void)();
    assert.deepEqual(
      answers.map((answer) => answer.deref()),
      [undefined, undefined, undefined],
    );
  });

  it("answers from the edits, also where they change a parsed part", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const document = open(client, "a.md", `# A\n\n${LONG_TEXT}\n# B\n`);
    assert.deepEqual(await headingsOf(document), ["A", "B"]);
    const { length } = document.state.doc;
    document.dispatch({
      changes: [
        { from: 3, insert: "bc" },
        { from: length, insert: "\n# C\n" },
      ],
    });
    assert.deepEqual(await headingsOf(document), ["Abc", "B", "C"]);
    // The start of a code block takes the headings after it out of the text.
    document.dispatch({ changes: { from: document.state.doc.line(3).from, insert: "```\n" } });
    assert.deepEqual(await headingsOf(document), ["Abc"]);
  });

  it("follows the document of two that the author changed last", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const text = `# A\n\n${LONG_TEXT}`;
    const left = open(client, "a.md", text);
    const right = open(client, "a.md", text);
    right.dispatch({ changes: { from: 2, to: 3, insert: "Right" } });
    client.sync();
    const file = path.join(directory, "a.md");
    // The authority sends the change to the other pane, which is no edit of the author.
    left.dispatch({
      changes: { from: 2, to: 3, insert: "Right" },
      annotations: Transaction.remote.of(true),
    });
    right.dispatch({ changes: { from: 2, insert: "Far " } });
    client.sync();
    await client.request("textDocument/documentSymbol", { textDocument: { uri: fileUriOf(file) } });
    assert.equal(service.texts.openText(file)?.text.line(1).text, "# Far Right");
    right.languageDocument?.close();
    assert.deepEqual(await headingsOf(left), ["Right"]);
  });

  it("answers about a file that the client does not have open", async function () {
    const file = path.join(directory, "b ü.md");
    writeFileSync(file, "# On disk\r\n");
    const asking = new LanguageClient((take) => take(connect()));
    const other = new LanguageClient((take) => take(connect()));
    open(asking, "a.md", "");
    const ask = async (): Promise<string[]> =>
      (
        await asking.request<unknown, DocumentSymbol[]>("textDocument/documentSymbol", {
          textDocument: { uri: fileUriOf(file) },
        })
      ).map(({ name }) => name);
    assert.deepEqual(await ask(), ["# On disk"]);
    const unsaved = open(other, "b ü.md", "# Unsaved\n");
    assert.deepEqual(await headingsOf(unsaved), ["Unsaved"]);
    assert.deepEqual(await ask(), ["# Unsaved"]);
    unsaved.languageDocument?.close();
    service.ends[1].close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(await ask(), ["# On disk"]);
  });

  it("names the file of each wikilink that has one", async function () {
    const client = new LanguageClient((take) => take(connect()));
    for (const name of ["a.md", "b.md", "x/twice.md", "y/twice.md"]) {
      indexed.write(path.join(directory, name));
    }
    indexed.write(path.join(directory, "c.md"), { aliases: ["Cusps"] });
    const document = open(
      client,
      "a.md",
      "[[b#Part|c]] [[cusps]] [[x/twice]] [[twice]] [[none]] `[[c]]` [[#Here]]\n",
    );
    const targets = { cusps: "c.md", "x/twice": "x/twice.md", "": "a.md" };
    assert.deepEqual(await targetsOf(document), { ...targets, b: "b.md" });
    configure("title|link");
    assert.deepEqual(await targetsOf(document), {
      ...targets,
      c: "c.md",
    });
    document.dispatch({ changes: { from: 0, insert: "[[y/twice]]" } });
    assert.equal((await targetsOf(document))["y/twice"], "y/twice.md");
  });

  /** Opens documents, and gives those whose answer the server called outdated since the last call. */
  function listener(answer: "onLinksChanged" | "onReferencesChanged"): {
    listen: (client: LanguageClient, name: string, text: string) => TestDocument;
    toldSince: () => Promise<string[]>;
  } {
    const told: string[] = [];
    return {
      listen: (client, name, text) => {
        const document = open(client, name, text);
        assert(document.languageDocument !== undefined);
        document.languageDocument[answer] = () => {
          told.push(name);
        };
        return document;
      },
      toldSince: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return told.splice(0);
      },
    };
  }

  it("tells a window when a link of its open document resolves in another way", async function () {
    const { listen, toldSince } = listener("onLinksChanged");
    const client = new LanguageClient((take) => take(connect()));
    const linking = listen(client, "a.md", "[[b]] [[new]]\n");
    const other = listen(new LanguageClient((take) => take(connect())), "c.md", "[[b]]\n");
    const newFile = path.join(directory, "new.md");
    indexed.write(path.join(directory, "b.md"));
    assert.deepEqual(await targetsOf(linking), { b: "b.md" });
    assert.deepEqual(await targetsOf(other), { b: "b.md" });
    await toldSince();

    indexed.write(path.join(directory, "unrelated.md"));
    indexed.write(path.join(directory, "b.md"), { wordCount: 3 });
    assert.deepEqual(await toldSince(), []);
    indexed.write(newFile);
    assert.deepEqual(await toldSince(), ["a.md"]);
    assert.deepEqual(await targetsOf(linking), { b: "b.md", new: "new.md" });
    indexed.remove(newFile);
    assert.deepEqual(await toldSince(), ["a.md"]);
    linking.languageDocument?.close();
    indexed.write(newFile);
    assert.deepEqual(await toldSince(), []);
  });

  async function referencesOf(document: TestDocument): Promise<EditorReferences> {
    assert(document.languageDocument !== undefined);
    const references = await document.languageDocument.references();
    assert(references !== undefined);
    return references;
  }

  async function replaceText(document: TestDocument, insert: string): Promise<void> {
    document.dispatch({ changes: { from: 0, to: document.state.doc.length, insert } });
    await referencesOf(document); // An editor asks again after a change of its text.
  }

  it("numbers the references of a text, and tells each window whose references a change concerns", async function () {
    const { listen, toldSince } = listener("onReferencesChanged");
    const main = "::: {.theorem #thm:main}\nIt holds.\n:::\n";
    const defining = listen(new LanguageClient((take) => take(connect())), "b.md", main);
    const citing = listen(
      new LanguageClient((take) => take(connect())),
      "a.md",
      "By @thm:main and @thm:first.\n",
    );
    const numbers = async (): Promise<Array<[string, string]>> =>
      [...(await referencesOf(citing)).numbers].map(([key, { word, number }]) => [
        key,
        `${word} ${number}`,
      ]);
    const counts = async (): Promise<Array<[string, number]>> =>
      (await referencesOf(defining)).definitions.map(({ key, citations }) => [key, citations]);
    await counts();
    // Pandoc reads the citations once, and the server tells when it has.
    while ((await referencesOf(citing)).citations === undefined) {
      await toldSince();
    }
    await toldSince();
    assert.deepEqual(await numbers(), [["thm:main", "theorem 0.1"]]);
    assert.deepEqual(await counts(), [["thm:main", 1]]);

    await replaceText(defining, `Words before.\n\n${main}`);
    assert.deepEqual(await toldSince(), []);
    await replaceText(defining, `::: {.theorem #thm:first}\nA.\n:::\n\n${main}`);
    assert.deepEqual(await toldSince(), ["a.md"]);
    assert.deepEqual(await numbers(), [
      ["thm:main", "theorem 0.2"],
      ["thm:first", "theorem 0.1"],
    ]);
    indexed.write(path.join(directory, "c.md"), {
      references: extractReferences(path.join(directory, "c.md"), "::: {.lemma #lem:c}\nC.\n:::\n"),
    });
    assert.deepEqual(await toldSince(), []);
    indexed.writeProject(directory, ["c.md", "b.md"]);
    assert.deepEqual(await toldSince(), ["a.md"]);
    assert.deepEqual(await numbers(), [
      ["thm:main", "theorem 0.3"],
      ["thm:first", "theorem 0.2"],
    ]);

    await replaceText(citing, "By @thm:first, @thm:main and @thm:main.\n");
    assert.deepEqual(await toldSince(), ["b.md"]);
    assert.deepEqual(await counts(), [
      ["thm:first", 1],
      ["thm:main", 2],
    ]);

    // The unsaved text of a LaTeX file counts as well.
    open(new LanguageClient((take) => take(connect())), "d.tex", "By \\cref{thm:main}.\n");
    await replaceText(defining, main);
    assert.deepEqual(await counts(), [["thm:main", 3]]);
  });

  it("gives the definition of a label that has exactly one, with its place in the Projects", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const text = '::: {.theorem #thm:main title="Torelli"}\nIt holds.\n:::\n';
    open(client, "b.md", text);
    const citing = open(client, "a.md", "By @thm:main.\n");
    indexed.writeProject(directory, ["a.md"]);
    const located = await citing.languageDocument?.referenceDefinition("thm:main");
    assert.equal(located?.projectStatus, "omitted-from-active-project");
    assert.equal(located.definition.documentPath, path.join(directory, "b.md"));
    assert.equal(located.definition.title, "Torelli");
    const { from, to } = located.definition.range;
    assert.equal(text.slice(from, to), "#thm:main");
    assert.equal(await citing.languageDocument?.referenceDefinition("thm:none"), null);
    open(client, "c.md", text);
    assert.equal(await citing.languageDocument?.referenceDefinition("thm:main"), null);
  });

  it("lists the definitions and the references of a label, from the unsaved texts too", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const theorem = '::: {.theorem #thm:main title="Torelli"}\nIt holds.\n:::\n';
    const closed = path.join(directory, "c.md");
    indexed.write(closed, { references: extractReferences(closed, "By @thm:main.\n") });
    indexed.writeProject(directory, ["a.md"]);
    // No document is open: the launcher asks before an editor shows.
    const { signal } = new AbortController();
    const all: DefinitionQuery = { text: "", matches: "label", limit: 10 };
    assert.deepEqual(await client.searchDefinitions(all, undefined, signal, noPart), {
      definitions: [],
      total: 0,
    });
    assert.deepEqual(await client.definedLabels(), []);
    const places = async (): Promise<string[]> =>
      (await client.referenceOccurrences("thm:main", signal, noPart)).map(
        ({ documentPath, range }) => [path.relative(directory, documentPath), range.from].join(" "),
      );
    assert.deepEqual(await places(), ["c.md 3"]);

    open(client, "b.md", theorem);
    const citing = open(client, "a.md", "Nothing yet.\n");
    citing.dispatch({ changes: { from: 0, insert: "By @thm:main. " } });
    assert.deepEqual((await places()).sort(), ["a.md 3", "c.md 3"]);
    const listed = async (citingPath?: string): Promise<Array<[string, string | undefined]>> =>
      (await client.searchDefinitions(all, citingPath, signal, noPart)).definitions.map(
        ({ definition, projectStatus }) => [definition.key, projectStatus],
      );
    assert.deepEqual(await listed(), [["thm:main", undefined]]);
    assert.deepEqual(await listed(path.join(directory, "a.md")), [
      ["thm:main", "omitted-from-active-project"],
    ]);
    assert.deepEqual(await client.definedLabels(), ["thm:main"]);
  });

  it("finds definitions by their label or by the text of their block, and says how many there are", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const { signal } = new AbortController();
    open(
      client,
      "a.md",
      [
        '::: {.theorem #thm:first title="Torelli"}\nThe period map is injective.\n:::\n',
        "::: {.lemma #lem:second}\nThe moduli space has a period map.\n:::\n",
        "::: {.lemma #lem:third}\nThere are pencils of quartics.\n:::\n",
      ].join("\n"),
    );
    const found = async (
      text: string,
      matches: DefinitionQuery["matches"],
      limit = 10,
    ): Promise<[string[], number]> => {
      const { definitions, total } = await client.searchDefinitions(
        { text, matches, limit },
        undefined,
        signal,
        noPart,
      );
      return [definitions.map(({ definition }) => definition.key), total];
    };
    assert.deepEqual(await found("lem", "label"), [["lem:second", "lem:third"], 2]);
    assert.deepEqual(await found("lem", "label", 1), [["lem:second"], 2]);
    assert.deepEqual(await found("period", "label"), [[], 0]);
    assert.deepEqual(await found("Period MAP", "block"), [["thm:first", "lem:second"], 2]);
    assert.deepEqual(await found("lemma period", "block"), [["lem:second"], 1]);
    assert.deepEqual(await found("tor", "block"), [["thm:first"], 1]);
  });

  it("gives the definitions and the references in the files that are read, and the others as they are read", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const write = (name: string, text: string): void => {
      const filePath = path.join(directory, name);
      indexed.write(filePath, { references: extractReferences(filePath, text) });
    };
    indexed.startReading();
    write("a.md", "::: {.theorem #thm:first}\nIt holds.\n:::\n");

    /** What the parts of an answer have, and how to wait for the next one. */
    function parts<T>(ask: (onPart: (part: T) => void) => Promise<T>): {
      next: () => Promise<T>;
      whole: Promise<T>;
    } {
      const waiting: T[] = [];
      let arrived = Promise.withResolvers<void>();
      const whole = ask((part) => {
        waiting.push(part);
        arrived.resolve();
        arrived = Promise.withResolvers<void>();
      });
      const next = async (): Promise<T> => {
        while (waiting.length === 0) {
          await arrived.promise;
        }
        return waiting.splice(0, 1)[0];
      };
      return { next, whole };
    }
    const { signal } = new AbortController();
    const labels = ({ definitions, total }: DefinitionMatches): unknown => [
      definitions.map(({ definition }) => definition.key),
      total,
    ];
    const names = (occurrences: ReferenceOccurrence[]): string[] =>
      occurrences.map(({ documentPath }) => path.relative(directory, documentPath));

    const found = parts<DefinitionMatches>(
      async (onPart) =>
        await client.searchDefinitions(
          { text: "thm", matches: "label", limit: 2 },
          undefined,
          signal,
          onPart,
        ),
    );
    const uses = parts<ReferenceOccurrence[]>(
      async (onPart) => await client.referenceOccurrences("thm:first", signal, onPart),
    );
    assert.deepEqual(labels(await found.next()), [["thm:first"], 1]);
    assert.deepEqual(names(await uses.next()), []);

    write("plain.md", "No label.\n");
    write("b.md", "By @thm:first.\n\n::: {.theorem #thm:second}\nIt holds.\n:::\n");
    assert.deepEqual(labels(await found.next()), [["thm:first", "thm:second"], 2]);
    assert.deepEqual(names(await uses.next()), ["b.md"]);

    write("c.md", "::: {.theorem #thm:third}\nIt holds.\n:::\n");
    assert.deepEqual(labels(await found.next()), [["thm:first", "thm:second"], 3]);

    indexed.readAll();
    assert.deepEqual(labels(await found.whole), [["thm:first", "thm:second"], 3]);
    assert.deepEqual(names(await uses.whole), ["b.md"]);
  });

  it("previews a rename in the unsaved texts and the closed files, and gives the reason of a refusal", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const theorem = "::: {.theorem #thm:old}\nIt holds.\n:::\n";
    const closed = path.join(directory, "c.md");
    const closedText = "First.\r\n\r\nBy @thm:old.\r\n";
    writeFileSync(closed, closedText);
    // The index has the text with the line ends of an editor.
    indexed.write(closed, {
      references: extractReferences(closed, closedText.replaceAll("\r\n", "\n")),
    });
    const defining = open(client, "b.md", theorem);
    const citing = open(client, "a.md", "Nothing yet.\n");
    citing.dispatch({ changes: { from: 0, insert: "See @thm:old. " } });

    const preview = await client.renameReference("thm:old", "thm:new");
    assert.equal(preview.status, "ok");
    assert.deepEqual(
      Object.fromEntries(
        preview.documents.map(({ documentPath, changes }) => [
          path.relative(directory, documentPath),
          changes.map(({ line, after }) => [line, after.trimEnd()]),
        ]),
      ),
      {
        "b.md": [[1, "::: {.theorem #thm:new}"]],
        "a.md": [[1, "See @thm:new. Nothing yet."]],
        "c.md": [[3, "By @thm:new."]],
      },
    );

    assert.deepEqual(await client.renameReference("thm:none", "thm:new"), {
      status: "rejected",
      reason: { kind: "unknown-key", oldKey: "thm:none" },
    });
    open(client, "d.md", theorem.replace("old", "taken"));
    const collision = await client.renameReference("thm:old", "thm:taken");
    assert.equal(collision.status === "rejected" && collision.reason.kind, "collision");

    // The author wrote the new key into the definition (#339).
    const key = theorem.indexOf("old");
    defining.dispatch({ changes: { from: key, to: key + 3, insert: "typed" } });
    const rest = await client.renameReference("thm:old", "thm:typed", {
      documentPath: path.join(directory, "b.md"),
      range: { from: theorem.indexOf("#"), to: key + "typed".length },
    });
    assert.deepEqual(
      rest.status === "ok" &&
        rest.documents.map(({ documentPath }) => path.relative(directory, documentPath)).sort(),
      ["a.md", "c.md"],
    );
    defining.dispatch({ changes: { from: key, to: key + "typed".length, insert: "old" } });

    rmSync(closed);
    await assert.rejects(
      client.renameReference("thm:old", "thm:new"),
      (failure: Error) => failure instanceof Error && failure.message.includes(closed),
    );
  });

  it("renames the references of TeX too, and leaves a LaTeX document that has the label itself", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const inFolder = (name: string): string => path.join(directory, name);
    const latex = (name: string, text: string): void => {
      writeFileSync(inFolder(name), text);
      indexed.writeLatex(inFolder(name), text);
    };
    latex("figure.tex", "\\cref{lem:a,thm:old} \\hyperref[thm:old]{here}\n");
    latex("paper.tex", "\\input{intro}\n\\begin{thm}\\label{thm:old}\\end{thm}\n");
    latex("intro.tex", "See \\ref{thm:old}.\n");
    open(client, "slides.tex", "Nothing yet.\n").dispatch({
      changes: { from: 0, insert: "\\Cref{thm:old} " },
    });
    open(client, "a.md", "::: {.theorem #thm:old}\nIt holds.\n:::\n\nBy \\cref{thm:old}.\n");
    await client.definedLabels(); // Sends the texts before.

    const places = (
      await client.referenceOccurrences("thm:old", new AbortController().signal, noPart)
    ).map(({ documentPath }) => path.relative(directory, documentPath));
    assert.deepEqual(places.sort(), ["a.md", "figure.tex", "figure.tex", "slides.tex"]);

    const preview = await client.renameReference("thm:old", "thm:new");
    assert.equal(preview.status, "ok");
    assert.deepEqual(
      Object.fromEntries(
        preview.documents.map(({ documentPath, changes }) => [
          path.relative(directory, documentPath),
          changes.map(({ after }) => after),
        ]),
      ),
      {
        "a.md": ["::: {.theorem #thm:new}", "By \\cref{thm:new}."],
        "figure.tex": ["\\cref{lem:a,thm:new} \\hyperref[thm:new]{here}"],
        "slides.tex": ["\\Cref{thm:new} Nothing yet."],
      },
    );
    assert.deepEqual(preview.kept, [inFolder("intro.tex"), inFolder("paper.tex")]);

    // The label of the paper is no target of `figure.tex`, so the new key is free there.
    latex("other.tex", "\\label{thm:free}\n");
    assert.equal((await client.renameReference("thm:old", "thm:free")).status, "ok");
    latex("figure.tex", "\\input{other} \\cref{thm:old}\n");
    assert.deepEqual(await client.renameReference("thm:old", "thm:free"), {
      status: "rejected",
      reason: {
        kind: "collision",
        newKey: "thm:free",
        definitionPaths: [inFolder("other.tex")],
      },
    });
  });

  it("gives the citations of a text when Pandoc read them, and at once when it read them before", async function () {
    const { listen, toldSince } = listener("onReferencesChanged");
    const client = new LanguageClient((take) => take(connect()));
    const document = listen(client, "a.md", "See [@Nik79, p. 12].\n");
    const read = async (): Promise<unknown> => {
      const { citations } = await referencesOf(document);
      return citations && [...citations].map(([source, { items }]) => [source, items[0].locator]);
    };
    assert.equal(await read(), undefined);
    while ((await toldSince()).length === 0) {
      // Pandoc still reads.
    }
    assert.deepEqual(await read(), [["[@Nik79, p. 12]", "12"]]);
    document.dispatch({ changes: { from: 0, insert: "A new paragraph.\n\n" } });
    assert.deepEqual(await read(), [["[@Nik79, p. 12]", "12"]]);
  });

  /**
   * Chooses the completion `label` at the `¦` of a text. Gives the text with
   * the selection between two `¦`, or null when the list has no such label.
   */
  async function complete(
    client: LanguageClient,
    written: string,
    label: string,
    plugin = files,
  ): Promise<string | null> {
    const cursor = written.indexOf("¦");
    const document = open(client, "typing.md", written.replace("¦", ""));
    const view = new EditorView({
      doc: document.state.doc,
      selection: { anchor: cursor },
      extensions: [configField, languageDocument.of(() => document.languageDocument ?? null)],
    });
    try {
      const context = new CompletionContext(view.state, cursor, false);
      const result = await autocompleteSourceFor(plugin)(context);
      const option = result?.options.find(
        (candidate) => (candidate.displayLabel ?? candidate.label) === label,
      );
      if (result === null || typeof option?.apply !== "function") {
        return null;
      }
      option.apply(view, option, result.from, cursor);
      const { from, to } = view.state.selection.main;
      const text = view.state.doc.toString();
      return `${text.slice(0, from)}¦${text.slice(from, to)}¦${text.slice(to)}`;
    } finally {
      view.destroy();
      document.languageDocument?.close();
    }
  }

  it("completes a wikilink with a document or an unresolved target", async function () {
    const client = new LanguageClient((take) => take(connect()));
    indexed.write(path.join(directory, "x/genus.md"), { yamlTitle: "The $U_{10}$ \\ genus" });
    indexed.write(path.join(directory, "y/genus.md"), { id: "2026", links: ["to write#Part"] });
    const written = "a [[ge¦ b";
    const named = String.raw`The $U_{10}$ \ genus`;
    assert.equal(
      await complete(client, written, named),
      String.raw`a [[x/genus|¦The $U_{10}$ \ genus¦]] b`,
    );
    assert.equal(await complete(client, "[[¦]]", "genus"), "[[y/genus|¦genus¦]]");
    // The list names a file; the reader of the link sees its title.
    indexed.write(path.join(directory, "z/README.md"), { firstHeading: "Lattices" });
    assert.equal(await complete(client, "[[¦", "README"), "[[README|¦Lattices¦]]");
    assert.equal(await complete(client, "[[¦", "to write"), "[[to write|¦to write¦]]");
    assert.equal(await complete(client, "[[a]] ¦", "genus"), null);
    configure("title|link");
    assert.equal(await complete(client, "[[¦", "genus"), "[[¦genus¦|y/genus]]");
    configure("link|title", (options) => {
      options.zkn.linkAddFileTitle = false;
      options.zkn.linkWithIDIfPossible = true;
      options.display.markdownFileExtensions = true;
    });
    assert.equal(await complete(client, "[[¦]]", "genus.md"), "[[2026]]¦¦");
    assert.equal(await complete(client, "[[¦]]", named), "[[x/genus]]¦¦");
  });

  it("tells documents with one name apart, and finds each by its title or its file", async function () {
    const client = new LanguageClient((take) => take(connect()));
    indexed.write(path.join(directory, "x/README.md"), { firstHeading: "Lattices" });
    indexed.write(path.join(directory, "y/README.md"), { yamlTitle: "Genera" });
    const document = open(client, "typing.md", "[[");
    const options = await document.languageDocument?.completions(2);
    const shown = options?.map(({ displayLabel, detail }) => [displayLabel, detail]);
    assert.deepEqual(shown?.slice(0, 2), [
      ["README", "x/README · Lattices"],
      ["Genera", "y/README · README"],
    ]);
    // CodeMirror compares what the author types with the label.
    assert.match(options?.[0].label ?? "", /Lattices/);
    assert.match(options?.[1].label ?? "", /README/);
  });

  it("completes a tag with a tag of the workspace", async function () {
    const client = new LanguageClient((take) => take(connect()));
    indexed.write(path.join(directory, "a.md"), { tags: ["lattice", "two words"] });
    assert.equal(await complete(client, "a #la¦ b", "lattice", tags), "a #lattice¦¦ b");
    assert.equal(await complete(client, "(#¦)", "lattice", tags), "(#lattice¦¦)");
    assert.equal(await complete(client, "(#¦)", "two words", tags), null);
    assert.equal(await complete(client, "[[b #¦", "lattice", tags), null);
    assert.equal(await complete(client, "a#¦", "lattice", tags), null);
    indexed.write(path.join(directory, "a.md"));
    assert.equal(await complete(client, "#¦", "lattice", tags), null);
  });

  it("completes a citation with a work of the bibliography, the most cited first", async function () {
    const client = new LanguageClient((take) => take(connect()));
    assert.equal(await complete(client, "See [@so¦]", "soto2020", citing), "See [@soto2020¦¦]");
    assert.equal(await complete(client, "@so¦", "soto2020", citing), "[@soto2020¦¦]");
    assert.equal(await complete(client, "me@so¦", "soto2020", citing), null);
    // The target of a wikilink can name a work, and no work is a target of its own.
    assert.equal(await complete(client, "[[@¦", "soto2020", citing), "[[@soto2020¦¦");
    assert.equal(await complete(client, "[[@¦", "soto2020", files), null);

    const written = "[@ito2019] [@soto2020; @soto2020, p. 3] @";
    const works = await open(client, "a.md", written).languageDocument?.completions(written.length);
    assert.deepEqual(
      works?.map(({ label, info }) => [label, info]),
      [
        ["ito2019", "Compositio - Compositio"],
        ["lin2001", "Lin, NSF (2001) - Lattices"],
        ["soto2020", "Soto (in press) - Moduli"],
        ["weil1990", "Weil (1990) - Lectures"],
      ],
    );
    const place = ({ label, sortText }: Completion): string => sortText ?? label;
    assert.deepEqual(
      works?.sort((a, b) => place(a).localeCompare(place(b))).map(({ label }) => label),
      ["soto2020", "ito2019", "lin2001", "weil1990"],
    );
  });

  it("counts the words and characters of the text", async function () {
    const source =
      '---\ntitle: "A title"\n---\n\n# One\n\nA line with *emphasis*, a [link](https://example.com) and `code`.\n\n* an item\n\n| A | B |\n|---|---|\n| c | d |\n';
    const client = new LanguageClient((take) => take(connect()));
    const document = open(client, "a.md", source);
    const counts = async (): Promise<unknown> => await document.languageDocument?.statistics();
    assert.deepEqual(await counts(), countAll(markdownToAST(source), "en-US"));
    document.dispatch({ changes: { from: source.length, insert: "\nThree more words.\n" } });
    assert.deepEqual(
      await counts(),
      countAll(markdownToAST(document.state.doc.toString()), "en-US"),
    );
  });

  it("finds the misspelled words of the text and none in its code, math and addresses", async function () {
    const source =
      "A wrod and ‘wrod’, don’tt, *héllo*.\n\n`wrod` $wrod$ [a link](https://wrod.org)\n\n```\nwrod\n```\n";
    const client = new LanguageClient((take) => take(connect()));
    const document = open(client, "a.md", source);
    const diagnostics = await document.languageDocument?.diagnostics(DiagnosticSource.spelling);
    assert.deepEqual(
      diagnostics?.map(({ from, to }) => [from, source.slice(from, to)]),
      [
        [2, "wrod"],
        [12, "wrod"],
        [19, "don’tt"],
        [28, "héllo"],
      ],
    );
    assert.deepEqual(diagnostics?.[0], {
      from: 2,
      to: 6,
      message: "Spelling mistake",
      severity: "error",
      source: "spellcheck",
    });
  });

  it("gives no answer about a text that the document does not have any more", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const document = open(client, "a.md", "# A wrod\n");
    const answer = document.languageDocument?.diagnostics(DiagnosticSource.spelling);
    document.dispatch({ changes: { from: 2, insert: "B " } });
    assert.equal(await answer, undefined);
    const last = document.languageDocument?.diagnostics(DiagnosticSource.spelling);
    document.languageDocument?.close();
    assert.equal(await last, undefined);
  });

  it("completes a cross-reference with a label of the workspace, and gives its excerpt on demand", async function () {
    const client = new LanguageClient((take) => take(connect()));
    const theorem = '::: {.theorem #thm:main title="Torelli"}\nIt holds.\n:::\n';
    const unsaved = open(client, "b.md", theorem);
    const citing = open(client, "a.md", "By @th and a@b");
    indexed.writeProject(directory, ["a.md"]);
    const offered = (await citing.languageDocument?.completions(6)) ?? [];
    const [option, ...others] = offered.filter(({ item }) => item.data !== undefined);
    assert.deepEqual(others, []);
    assert.equal(option.label, "thm:main");
    assert.equal(option.detail, "Theorem — Torelli");
    assert.deepEqual(option.item.data.affordance, {
      kind: "insert-with-append",
      plan: { rootPath: directory, appendFiles: ["b.md"] },
    });
    assert.equal(option.item.documentation, undefined);
    const resolved = await citing.languageDocument?.resolveCompletion(option.item);
    assert.deepEqual(resolved?.documentation, { kind: "markdown", value: "It holds." });
    assert.deepEqual(await citing.languageDocument?.completions(14), []);
    // The definition that the item names is gone.
    unsaved.dispatch({ changes: { from: 0, to: theorem.length, insert: "Nothing.\n" } });
    unsaved.languageDocument?.sync();
    const outdated = await citing.languageDocument?.resolveCompletion(option.item);
    assert.equal(outdated?.documentation, undefined);
  });

  it("opens the documents again at the next service process", async function () {
    let next = Promise.withResolvers<PortEnd>();
    const client = new LanguageClient((take) => {
      const follow = async (): Promise<void> => {
        const end = await next.promise;
        next = Promise.withResolvers<PortEnd>();
        end.onClose(() => {
          void follow();
        });
        take(end);
      };
      void follow();
    });
    const document = open(client, "a.md", "# A\n");
    next.resolve(connect());
    assert.deepEqual(await headingsOf(document), ["A"]);

    const pending = client.request("textDocument/documentSymbol", {
      textDocument: { uri: "file:///nothing" },
    });
    service.ends[0].close();
    await assert.rejects(pending, LanguageServerEnded);
    service = new LanguageService(indexed, config, directory, {
      unknownWords: ["wrod", "don’tt", "héllo"],
    });
    document.dispatch({ changes: { from: 3, insert: "gain" } });
    const answer = headingsOf(document);
    next.resolve(connect());
    assert.deepEqual(await answer, ["Again"]);
  });

  it("gives a completion from the next service process when the first one ends before it answers", async function () {
    const ports = [connect()];
    const next = Promise.withResolvers<PortEnd>();
    const client = new LanguageClient((take) => {
      ports[0].onClose(() => {
        void next.promise.then(take);
      });
      take(ports[0]);
    });
    const document = open(client, "typing.md", "#la");
    await headingsOf(document);
    const state = EditorState.create({
      doc: document.state.doc,
      extensions: [configField, languageDocument.of(() => document.languageDocument ?? null)],
    });
    const offered = autocompleteSourceFor(tags)(
      new CompletionContext(state, state.doc.length, true),
    );
    service.ends[0].close();
    service = new LanguageService(indexed, config, directory);
    indexed.write(path.join(directory, "a.md"), { tags: ["lattice"] });
    next.resolve(connect());
    assert.deepEqual(
      (await offered)?.options.map(({ label }) => label),
      ["lattice"],
    );
  });

  it("rejects a request with the cause when no service process runs, until one does", async function () {
    const ports = Promise.withResolvers<{
      take: (end: PortEnd) => void;
      refuse: (failure: unknown) => void;
    }>();
    const client = new LanguageClient((take, refuse) => {
      ports.resolve({ take, refuse });
    });
    const document = open(client, "a.md", "# A\n");
    const { take, refuse } = await ports.promise;
    const waiting = headingsOf(document);
    refuse(new Error("The service ended too often."));
    await assert.rejects(waiting, /ended too often/);
    await assert.rejects(headingsOf(document), /ended too often/);
    take(connect());
    assert.deepEqual(await headingsOf(document), ["A"]);
  });
});

describe("The URI of a file", function () {
  for (const [filePath, uri] of [
    ["/notes/a b#c%.md", "file:///notes/a%20b%23c%25.md"],
    ["/notes/back\\slash.md", "file:///notes/back%5Cslash.md"],
    ["C:\\Notes\\ü.md", "file:///C:/Notes/%C3%BC.md"],
    ["\\\\host\\share\\a.md", "file://host/share/a.md"],
  ]) {
    it(`names ${filePath} and gives it back`, function () {
      assert.equal(fileUriOf(filePath), uri);
      assert.equal(pathOfFileUri(uri), filePath);
    });
  }
});
