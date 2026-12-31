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
import { CompletionContext } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { fileUriOf, pathOfFileUri } from "@common/language-server/file-uri";
import { LanguageClient } from "@common/modules/language-client/language-client";
import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import type { PortEnd } from "@common/workspace-connection/port-end";
import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { documentHeadings } from "@dzack/pandoc-editor/util/document-headings";
import { type ConfigOptions, getConfigTemplate } from "@providers/config/get-config-template";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { autocompleteSourceFor } from "source/common/modules/markdown-editor/autocomplete";
import { files } from "source/common/modules/markdown-editor/autocomplete/files";
import { tags } from "source/common/modules/markdown-editor/autocomplete/tags";
import { languageDocument } from "source/common/modules/markdown-editor/plugins/language-document";
import { countAll } from "source/common/util/counter";
import { ServiceConfig } from "source/workspace-service/service-config";
import type { DocumentSymbol } from "vscode-languageserver-protocol";
import {
  IndexedFiles,
  LanguageService,
  openTestDocument,
  type TestDocument,
} from "./language-service-seam";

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
    service = new LanguageService(indexed, config, directory, ["wrod", "don’tt", "héllo"]);
  });

  afterEach(function () {
    service.close();
    rmSync(directory, { recursive: true });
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
      documentHeadings(state.doc, tree),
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

  it("tells a window when a link of its open document resolves in another way", async function () {
    const told: string[] = [];
    const listen = (client: LanguageClient, name: string, text: string): TestDocument => {
      const document = open(client, name, text);
      assert(document.languageDocument !== undefined);
      document.languageDocument.onLinksChanged = () => {
        told.push(name);
      };
      return document;
    };
    /** The documents that the server told of a change since the last call. */
    const toldSince = async (): Promise<string[]> => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return told.splice(0);
    };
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
      extensions: languageDocument.of(() => document.languageDocument ?? null),
    });
    try {
      const context = new CompletionContext(view.state, cursor, false);
      const result = await autocompleteSourceFor(plugin)(context);
      const option = result?.options.find((candidate) => candidate.label === label);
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
    indexed.write(path.join(directory, "x/genus.md"), { firstHeading: "The $U_{10}$ \\ genus" });
    indexed.write(path.join(directory, "y/genus.md"), { id: "2026", links: ["to write#Part"] });
    const written = "a [[ge¦ b";
    const named = String.raw`The $U_{10}$ \ genus`;
    assert.equal(
      await complete(client, written, named),
      String.raw`a [[x/genus|¦The $U_{10}$ \ genus¦]] b`,
    );
    assert.equal(await complete(client, "[[¦]]", "genus"), "[[y/genus|¦genus¦]]");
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
    const diagnostics = await document.languageDocument?.diagnostics();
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
    const answer = document.languageDocument?.diagnostics();
    document.dispatch({ changes: { from: 2, insert: "B " } });
    assert.equal(await answer, undefined);
    const last = document.languageDocument?.diagnostics();
    document.languageDocument?.close();
    assert.equal(await last, undefined);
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
    service = new LanguageService(indexed, config, directory, ["wrod", "don’tt", "héllo"]);
    document.dispatch({ changes: { from: 3, insert: "gain" } });
    const answer = headingsOf(document);
    next.resolve(connect());
    assert.deepEqual(await answer, ["Again"]);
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
