/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentWorkspace, LanguageDocument
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The files that this window has open at the language server.
 *                  A file is open as long as a document of the window holds
 *                  it, also while its pane shows another document. Two panes
 *                  can hold one file, each with a state of its own; the
 *                  server gets the text of the one that the author changed
 *                  last. The other gets the same changes from the document
 *                  authority.
 *
 * END HEADER
 */

import { type LSPClient, LSPPlugin, Workspace, type WorkspaceFile } from "@codemirror/lsp-client";
import { ChangeSet, type Text, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { ExternalDiagnostic } from "@common/diagnostics/external-linter";
import {
  type CitationReading,
  type DocumentReferences,
  DocumentReferencesRequest,
  type LocatedDefinition,
  type ReferenceDefinitionParams,
  ReferenceDefinitionRequest,
  type ShownReferences,
} from "@common/language-server/document-references";
import { pathOfFileUri } from "@common/language-server/file-uri";
import { symbolHeadings } from "@common/language-server/heading-symbols";
import { offsetAt, positionAt } from "@common/language-server/positions";
import {
  type TextStatistics,
  TextStatisticsRequest,
} from "@common/language-server/text-statistics";
import { boundedChangesBetween } from "@common/util/text-changes";
import type { DocumentHeading } from "@dzack/pandoc-editor/util/document-headings";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import {
  type CompletionItem,
  type CompletionList,
  type CompletionParams,
  DiagnosticSeverity,
  DocumentDiagnosticRequest,
  type DocumentFormattingParams,
  type DocumentLink,
  DocumentLinkRequest,
  type DocumentSymbol,
  DocumentSymbolRequest,
  type FullDocumentDiagnosticReport,
  type TextDocumentIdentifier,
  type TextEdit,
} from "vscode-languageserver-protocol";
import type { EditorDocument } from "../markdown-editor/plugins/editor-document";
import { type ToCEntry, tocOf } from "../markdown-editor/util/table-of-contents";
import { completionsOf, type ServerCompletion } from "./completions";
import { LanguageServerEnded } from "./language-server-ended";

/** The time without a change after which the server gets the changes, as in the library. */
const SYNC_DELAY = 500;

class OpenFile implements WorkspaceFile {
  version = 0;
  /** The text that the server has. */
  doc: Text;
  /** The documents that hold the file. The first one gives the server its text. */
  private readonly documents: LanguageDocument[];
  /**
   * The changes of the first document since the last sync, or null when
   * another document became the first one after it.
   */
  private changes: ChangeSet | null;

  constructor(
    private readonly workspace: DocumentWorkspace,
    readonly uri: string,
    readonly languageId: string,
    document: LanguageDocument,
  ) {
    this.documents = [document];
    this.doc = document.text;
    this.changes = ChangeSet.empty(this.doc.length);
  }

  getView(main?: EditorView): EditorView | null {
    return this.workspace.viewOf(this.uri, main);
  }

  add(document: LanguageDocument): void {
    this.documents.push(document);
  }

  /** The last answer about the links of the file is out of date. */
  linksChanged(): void {
    for (const document of this.documents) {
      document.onLinksChanged();
    }
  }

  /** The last answer about the references of the file is out of date. */
  referencesChanged(): void {
    for (const document of this.documents) {
      document.onReferencesChanged();
    }
  }

  /** Returns whether a document still holds the file. */
  remove(document: LanguageDocument): boolean {
    const index = this.documents.indexOf(document);
    this.documents.splice(index, 1);
    if (index === 0) {
      this.changes = null;
    }
    return this.documents.length > 0;
  }

  /** From now on, the server gets the text of this document. */
  follow(document: LanguageDocument): void {
    const index = this.documents.indexOf(document);
    if (index > 0) {
      this.documents.splice(index, 1);
      this.documents.unshift(document);
      this.changes = null;
    }
  }

  changed(document: LanguageDocument, changes: ChangeSet): void {
    if (document === this.documents[0] && this.changes !== null) {
      this.changes = this.changes.compose(changes);
    }
  }

  /** Takes the changes that the server does not have yet. */
  takeChanges(): { changes: ChangeSet; prevDoc: Text } {
    const prevDoc = this.doc;
    const { text } = this.documents[0];
    const changes = this.changes ?? boundedChangesBetween(prevDoc.toString(), text.toString());
    this.doc = text;
    this.changes = ChangeSet.empty(text.length);
    if (!changes.empty) {
      this.version += 1;
    }
    return { changes, prevDoc };
  }
}

/** The severities of the protocol, as the editor names them. */
const SEVERITIES: Record<DiagnosticSeverity, ExternalDiagnostic["severity"]> = {
  [DiagnosticSeverity.Error]: "error",
  [DiagnosticSeverity.Warning]: "warning",
  [DiagnosticSeverity.Information]: "info",
  [DiagnosticSeverity.Hint]: "hint",
};
/** What an editor shows of the references and the citations of its text. */
export interface EditorReferences extends ShownReferences {
  /** The citations by their text. Absent while Pandoc reads one of them. */
  citations?: ReadonlyMap<string, CitationReading>;
  citationError?: string;
}

/** One document of an editor at the language server. */
export class LanguageDocument {
  /**
   * Called when `wikilinkTargets` has another answer although the text did not
   * change: the workspace changed, or another server answers from now on.
   */
  onLinksChanged: () => void = () => {};
  private closed = false;
  /** Called when `references` has another answer although the text did not change. */
  onReferencesChanged: () => void = () => {};

  constructor(
    private readonly workspace: DocumentWorkspace,
    readonly uri: string,
    private readonly document: EditorDocument,
  ) {}

  get text(): Text {
    return this.document.state.doc;
  }

  /** The state of the document changed by these transactions. */
  transactionsApplied(transactions: readonly Transaction[]): void {
    const changing = transactions.filter(({ docChanged }) => docChanged);
    if (changing.length === 0) {
      return;
    }
    const file = this.workspace.openFileOf(this);
    if (changing.some((transaction) => transaction.annotation(Transaction.remote) !== true)) {
      file.follow(this);
    }
    for (const { changes } of changing) {
      file.changed(this, changes);
    }
    this.workspace.scheduleSync();
  }

  /** Gives the server the text of this document, before a request about it. */
  sync(): void {
    this.workspace.openFileOf(this).follow(this);
    this.workspace.client.sync();
  }

  /**
   * Asks the server about the text that the document has now. The result is
   * undefined when the document closed or has another text by then: the
   * positions of the answer are places in a text that is gone.
   */
  private async ask<Result>(method: string): Promise<Result | undefined> {
    while (!this.closed) {
      this.sync();
      const { text } = this;
      try {
        const result = await this.workspace.client.request<
          { textDocument: TextDocumentIdentifier },
          Result
        >(method, { textDocument: { uri: this.uri } });
        return this.closed || this.text !== text ? undefined : result;
      } catch (failure) {
        // The next process answers. Nobody asks about a closed document any more,
        // and its file can be gone.
        if (!this.closed && !(failure instanceof LanguageServerEnded)) {
          throw failure;
        }
      }
    }
    return undefined;
  }

  async headings(): Promise<DocumentHeading[] | undefined> {
    const symbols = await this.ask<DocumentSymbol[]>(DocumentSymbolRequest.method);
    return symbols === undefined ? undefined : symbolHeadings(this.text, symbols);
  }

  async tableOfContents(): Promise<ToCEntry[] | undefined> {
    const headings = await this.headings();
    return headings === undefined ? undefined : tocOf(this.text, headings);
  }

  /** The word and character counts of the text. */
  async statistics(): Promise<TextStatistics | undefined> {
    return await this.ask<TextStatistics>(TextStatisticsRequest.method);
  }

  /** What the server finds wrong in the text. */
  async diagnostics(): Promise<ExternalDiagnostic[] | undefined> {
    const report = await this.ask<FullDocumentDiagnosticReport>(DocumentDiagnosticRequest.method);
    return report?.items.map(({ range, message, severity, source }) => ({
      from: offsetAt(this.text, range.start),
      to: offsetAt(this.text, range.end),
      message: typeof message === "string" ? message : message.value,
      severity: SEVERITIES[severity ?? DiagnosticSeverity.Error],
      source,
    }));
  }

  /**
   * The file that each wikilink target of the text names, by the target as it
   * is written before its `#`. A target that names no document, or several, is
   * not in the answer.
   */
  async wikilinkTargets(): Promise<Map<string, string> | undefined> {
    const links = await this.ask<DocumentLink[]>(DocumentLinkRequest.method);
    const { text } = this;
    return (
      links &&
      new Map(
        links.flatMap(({ range, target }) => {
          if (target === undefined) {
            return [];
          }
          const written = text.sliceString(offsetAt(text, range.start), offsetAt(text, range.end));
          return [[splitWikilinkTarget(written).target, pathOfFileUri(target)] as const];
        }),
      )
    );
  }

  /** The references and the citations of the text that the document has now. */
  async references(): Promise<EditorReferences | undefined> {
    const answer = await this.ask<DocumentReferences>(DocumentReferencesRequest.method);
    if (answer === undefined) {
      return undefined;
    }
    const { text } = this;
    const { definitions, numbers, terms, citations, citationError } = answer;
    return {
      definitions: definitions.map(({ range, ...definition }) => ({
        ...definition,
        range: { from: offsetAt(text, range.start), to: offsetAt(text, range.end) },
      })),
      numbers: new Map(numbers),
      terms: new Map(terms),
      citations: citations && new Map(citations.map((reading) => [reading.source, reading])),
      citationError,
    };
  }

  /** The definition of a label that has exactly one. */
  async referenceDefinition(label: string): Promise<LocatedDefinition | null> {
    this.sync();
    return await this.workspace.client.request<ReferenceDefinitionParams, LocatedDefinition | null>(
      ReferenceDefinitionRequest.method,
      { textDocument: { uri: this.uri }, label },
    );
  }

  /** The text as the server formats it. The error of a refusal is that of the response. */
  async format(): Promise<string> {
    this.sync();
    const { text } = this;
    const edits = await this.workspace.client.request<DocumentFormattingParams, TextEdit[] | null>(
      "textDocument/formatting",
      {
        textDocument: { uri: this.uri },
        options: { tabSize: 4, insertSpaces: true },
      },
    );
    const changes = (edits ?? []).map(({ range, newText }) => ({
      from: offsetAt(text, range.start),
      to: offsetAt(text, range.end),
      insert: newText,
    }));
    return ChangeSet.of(changes, text.length).apply(text).toString();
  }

  /** The completions at a place of the text that the document has now. */
  async completions(position: number): Promise<ServerCompletion[]> {
    this.sync();
    const { text } = this;
    const list = await this.workspace.client.request<CompletionParams, CompletionList | null>(
      "textDocument/completion",
      { textDocument: { uri: this.uri }, position: positionAt(text, position) },
    );
    return completionsOf(list, text, position);
  }

  /** An item of a completion with what the server leaves out of the list. */
  async resolveCompletion(item: CompletionItem): Promise<CompletionItem> {
    return await this.workspace.client.request<CompletionItem, CompletionItem>(
      "completionItem/resolve",
      item,
    );
  }

  close(): void {
    this.closed = true;
    this.workspace.closeDocument(this);
  }
}

export class DocumentWorkspace extends Workspace {
  files: OpenFile[] = [];
  /** The views with a plugin of the library, by the file that they show. */
  private readonly views = new Map<EditorView, string>();
  private scheduledSync: ReturnType<typeof setTimeout> | undefined;

  constructor(client: LSPClient) {
    super(client);
  }

  openDocument(uri: string, languageId: string, document: EditorDocument): LanguageDocument {
    const opened = new LanguageDocument(this, uri, document);
    const file = this.files.find((candidate) => candidate.uri === uri);
    if (file !== undefined) {
      file.add(opened);
      return opened;
    }
    const newFile = new OpenFile(this, uri, languageId, opened);
    this.files.push(newFile);
    this.client.didOpen(newFile);
    return opened;
  }

  closeDocument(document: LanguageDocument): void {
    const file = this.openFileOf(document);
    if (!file.remove(document)) {
      this.files = this.files.filter((candidate) => candidate !== file);
      this.client.didClose(file.uri);
    }
  }

  openFileOf(document: LanguageDocument): OpenFile {
    const file = this.files.find(({ uri }) => uri === document.uri);
    if (file === undefined) {
      throw new Error(`The document is not open at the language server: ${document.uri}`);
    }
    return file;
  }

  scheduleSync(): void {
    clearTimeout(this.scheduledSync);
    this.scheduledSync = setTimeout(() => {
      this.client.sync();
    }, SYNC_DELAY);
  }

  override syncFiles(): ReturnType<Workspace["syncFiles"]> {
    clearTimeout(this.scheduledSync);
    for (const view of this.views.keys()) {
      LSPPlugin.get(view)?.clear();
    }
    return this.files
      .map((file) => ({ file, ...file.takeChanges() }))
      .filter(({ changes }) => !changes.empty);
  }

  /** The view that shows a file: `main` if it does, else another one. */
  viewOf(uri: string, main?: EditorView): EditorView | null {
    if (main !== undefined && this.views.get(main) === uri) {
      return main;
    }
    return [...this.views].find(([, shown]) => shown === uri)?.[0] ?? null;
  }

  // A view shows a document that is open already or that opens next. The
  // plugin of the library counts the changes of its view from here on, so the
  // server has to have the changes before.
  override openFile(uri: string, _languageId: string, view: EditorView): void {
    this.client.sync();
    this.views.set(view, uri);
  }

  override closeFile(_uri: string, view: EditorView): void {
    this.views.delete(view);
  }

  /** A new server process has no documents: it gets each open one as it is now. */
  override connected(): void {
    this.syncFiles();
    super.connected();
    for (const file of this.files) {
      file.linksChanged();
      file.referencesChanged();
    }
  }
}
