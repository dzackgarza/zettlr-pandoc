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
import { EditorState, Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { fileUriOf, pathOfFileUri } from "@common/language-server/file-uri";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";
import {
  LanguageClient,
  LanguageServerEnded,
} from "@common/modules/language-client/language-client";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { type PortEnd, pagePortEnd } from "@common/workspace-connection/port-end";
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
import type { EditorDocument } from "source/common/modules/markdown-editor/plugins/editor-document";
import { languageDocument } from "source/common/modules/markdown-editor/plugins/language-document";
import type { FSALEventPayload, MDFileDescriptor } from "source/types/common/fsal";
import { LanguageServer } from "source/workspace-service/language-server";
import { WorkspaceLinks } from "source/workspace-service/links";
import { ServiceConfig } from "source/workspace-service/service-config";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import { WorkspaceTags } from "source/workspace-service/tags";
import type { DocumentSymbol } from "vscode-languageserver-protocol";
import { unexpectedStoreWriteFailure } from "./store-write-failure";

const LONG_TEXT = "A line of the text.\n".repeat(100);

/** A document of a window: a state that the language client follows. */
class TestDocument implements EditorDocument {
  languageDocument: LanguageDocument | undefined;

  constructor(public state: EditorState) {}

  dispatch(...input: TransactionSpec[] | [readonly Transaction[]]): void {
    const transaction = this.state.update(...(input as TransactionSpec[]));
    this.state = transaction.state;
    this.languageDocument?.transactionsApplied([transaction]);
  }
}

/** A Markdown file without content, as the index of the workspace has it. */
function indexedFile(filePath: string): MDFileDescriptor {
  return {
    path: filePath,
    dir: path.dirname(filePath),
    name: path.basename(filePath),
    type: "file",
    size: 0,
    modtime: 0,
    creationtime: 0,
    ext: ".md",
    id: "",
    tags: [],
    links: [],
    fileLinks: [],
    citekeys: [],
    bom: "",
    wordCount: 0,
    charCount: 0,
    firstHeading: null,
    firstSentence: null,
    yamlTitle: undefined,
    aliases: [],
    frontmatter: null,
    linefeed: "\n",
    references: { documentPath: filePath, sourceHash: "", definitions: [], occurrences: [] },
  };
}

/** The files that the index of the workspace lists. */
class IndexedFiles {
  private readonly files = new Map<string, MDFileDescriptor>();
  private readonly listeners: Array<(events: FSALEventPayload[]) => void> = [];
  indexed: () => void = () => {};

  onEvents(listener: (events: FSALEventPayload[]) => void): void {
    this.listeners.push(listener);
  }

  private tell(events: FSALEventPayload[]): void {
    for (const listener of this.listeners) {
      listener(events);
    }
  }

  onIndexed(listener: () => void): void {
    this.indexed = listener;
  }

  async whenIndexed(): Promise<void> {}

  listedDescriptor(filePath: string): MDFileDescriptor | undefined {
    return this.files.get(filePath);
  }

  listedDescriptors(): Iterable<MDFileDescriptor> {
    return this.files.values();
  }

  /** The file is new or has other keys. */
  write(filePath: string, keys: Partial<MDFileDescriptor> = {}): void {
    const descriptor = { ...indexedFile(filePath), ...keys };
    this.files.set(filePath, descriptor);
    this.tell([{ event: "change", descriptor }]);
  }

  remove(filePath: string): void {
    this.files.delete(filePath);
    this.tell([{ event: "unlink", path: filePath }]);
  }
}

describe("The language server", function () {
  let server: LanguageServer;
  let directory: string;
  let serviceEnds: PortEnd[];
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

  function startServer(): void {
    const registry = new ServiceRegistry();
    const workspaceTags = new WorkspaceTags(
      { storeWriteFailed: unexpectedStoreWriteFailure },
      indexed,
      registry,
      directory,
    );
    server = new LanguageServer(
      config,
      new WorkspaceLinks(indexed, config, registry),
      workspaceTags,
    );
  }

  /** The port of a client to the server that runs now. */
  function connect(): PortEnd {
    const { port1, port2 } = new MessageChannel();
    const end = pagePortEnd(port1);
    serviceEnds.push(end);
    server.connect(end);
    // The connection of the application starts the port.
    createPortConnection(end).listen();
    const clientEnd = pagePortEnd(port2);
    clientEnd.start();
    return clientEnd;
  }

  function open(client: LanguageClient, name: string, text: string): TestDocument {
    const document = new TestDocument(EditorState.create({ doc: text }));
    document.languageDocument = client.openDocument(
      path.join(directory, name),
      "markdown",
      document,
    );
    return document;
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
    serviceEnds = [];
    directory = mkdtempSync(path.join(tmpdir(), "language-server-"));
    config = new ServiceConfig(getConfigTemplate("en-US"));
    configure("link|title");
    indexed = new IndexedFiles();
    startServer();
  });

  afterEach(function () {
    for (const end of serviceEnds) {
      end.close();
    }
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
    assert.equal(server.texts.openText(file)?.text.line(1).text, "# Far Right");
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
    serviceEnds[1].close();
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
    serviceEnds[0].close();
    await assert.rejects(pending, LanguageServerEnded);
    startServer();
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
