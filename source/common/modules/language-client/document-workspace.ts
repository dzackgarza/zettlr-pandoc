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

import { LSPPlugin, Workspace, type WorkspaceFile } from "@codemirror/lsp-client";
import { ChangeSet, type Text, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { ExternalDiagnostic } from "@common/diagnostics/external-linter";
import {
  type DiagnosticData,
  DiagnosticSource,
  type LanguageToolReading,
  type SourceDiagnosticParams,
  type SourceDiagnosticReport,
} from "@common/language-server/diagnostics";
import {
  type DocumentExcerpt,
  type DocumentExcerptParams,
  DocumentExcerptRequest,
} from "@common/language-server/document-excerpt";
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
import {
  type HeadingSymbol,
  type NumberedHeading,
  symbolHeadings,
} from "@common/language-server/heading-symbols";
import { offsetAt, positionAt, rangeAt } from "@common/language-server/positions";
import {
  type TextStatistics,
  TextStatisticsRequest,
} from "@common/language-server/text-statistics";
import { withLabelSuffixes } from "@common/util/rendered-citations";
import { boundedChangesBetween } from "@common/util/text-changes";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import type { DocumentHeading } from "@dzack/pandoc-editor/util/document-headings";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import {
  type CompletionItem,
  type CompletionList,
  type CompletionParams,
  type Diagnostic,
  DiagnosticSeverity,
  DocumentDiagnosticReportKind,
  DocumentDiagnosticRequest,
  type DocumentFormattingParams,
  type DocumentLink,
  DocumentLinkRequest,
  DocumentSymbolRequest,
  type TextDocumentIdentifier,
  type TextEdit,
} from "vscode-languageserver-protocol";
import type { EditorDocument } from "../markdown-editor/plugins/editor-document";
import { type ToCEntry, tocOf } from "../markdown-editor/util/table-of-contents";
import { completionsOf, type ServerCompletion } from "./completions";
import type { LanguageClient } from "./language-client";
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

  pullDiagnosticsAgain(): void {
    for (const document of this.documents) {
      void document.pullDiagnosticsAgain();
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
  /** The letters after the alphabetic labels of the cited works, by the cited key. */
  labelSuffixes: ReadonlyMap<string, string>;
  /**
   * The citations by their text, each item with its label suffix. Absent while
   * Pandoc reads one of them.
   */
  citations?: ReadonlyMap<string, CitationReading>;
  citationError?: string;
}

/** What a source of the server finds wrong in a text. */
interface SourceDiagnostics {
  diagnostics: ExternalDiagnostic[];
  /** Beside the diagnostics of LanguageTool, while the author has it switched on. */
  reading?: LanguageToolReading;
}

/** The last answer of the server about the diagnostics of one source. */
interface DiagnosticsAnswer {
  /** The text that the answer is about. */
  text: Text;
  /** The language that the request named, if it named one. */
  language: string | undefined;
  /** Absent for a failure. */
  resultId?: string;
  outcome: SourceDiagnostics | { failure: unknown };
  /** The server gave this answer after a refresh, and the editor has not read it. */
  unread: boolean;
}

/** One document of an editor at the language server. */
export class LanguageDocument {
  /**
   * Called when `wikilinkTargets` has another answer although the text did not
   * change: the workspace changed, or another server answers from now on.
   */
  onLinksChanged: () => void = () => {};
  /** Called when `diagnostics` has another answer although the text did not change. */
  onDiagnosticsChanged: () => void = () => {};
  private closed = false;
  /** Called when `references` has another answer although the text did not change. */
  onReferencesChanged: () => void = () => {};
  /** The parameters of the requests about the present text that wait for their answer. */
  private readonly asking = new Set<object>();
  private readonly answers = new Map<string, DiagnosticsAnswer>();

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
    this.cancelRequests();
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

  /** Nobody reads an answer about a text that is gone, so the server need not finish it. */
  private cancelRequests(): void {
    for (const params of this.asking) {
      this.workspace.client.cancelRequest(params);
    }
    this.asking.clear();
  }

  /**
   * Asks the server about the text that the document has now. The result is
   * undefined when the document closed or has another text by then: the
   * positions of the answer are places in a text that is gone.
   *
   * @param  {object}  parameters  What the request has beside the document
   */
  private async ask<Result>(method: string, parameters: object = {}): Promise<Result | undefined> {
    const { client } = this.workspace;
    const { text } = this;
    const isGone = (): boolean => this.closed || this.text !== text;
    while (!isGone()) {
      try {
        await client.ready();
        if (isGone()) {
          return undefined;
        }
        this.sync();
        const params = { textDocument: { uri: this.uri }, ...parameters };
        this.asking.add(params);
        try {
          const result = await client.request<{ textDocument: TextDocumentIdentifier }, Result>(
            method,
            params,
          );
          return isGone() ? undefined : result;
        } finally {
          this.asking.delete(params);
        }
      } catch (failure) {
        if (isGone()) {
          return undefined;
        }
        // The next process answers.
        if (!(failure instanceof LanguageServerEnded)) {
          throw failure;
        }
      }
    }
    return undefined;
  }

  async headings(): Promise<NumberedHeading[] | undefined> {
    const symbols = await this.ask<HeadingSymbol[]>(DocumentSymbolRequest.method);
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

  /** What one source of the server finds wrong in the text. */
  async diagnostics(source: string): Promise<ExternalDiagnostic[] | undefined> {
    return (await this.readDiagnostics(source))?.diagnostics;
  }

  /**
   * What LanguageTool finds wrong in the text.
   *
   * @param  {string}  language  The language that the author chose in the editor, or "auto" to
   *                             detect it; without one the front matter decides
   */
  async languageTool(language?: string): Promise<SourceDiagnostics | undefined> {
    return await this.readDiagnostics(DiagnosticSource.languageTool, language);
  }

  /** The answer after a refresh, or else a new one. */
  private async readDiagnostics(
    source: string,
    language?: string,
  ): Promise<SourceDiagnostics | undefined> {
    const last = this.answerTo(source, language);
    const answer = last?.unread === true ? last : await this.pullDiagnostics(source, language);
    if (answer === undefined) {
      return undefined;
    }
    answer.unread = false;
    if ("failure" in answer.outcome) {
      throw answer.outcome.failure;
    }
    return answer.outcome;
  }

  /** The last answer, if it is one to this question about the present text. */
  private answerTo(source: string, language: string | undefined): DiagnosticsAnswer | undefined {
    const last = this.answers.get(source);
    return last?.text === this.text && last.language === language ? last : undefined;
  }

  /** Asks for the diagnostics of one source, and keeps the answer. */
  private async pullDiagnostics(
    source: string,
    language: string | undefined,
  ): Promise<DiagnosticsAnswer | undefined> {
    const { text } = this;
    const parameters: Omit<SourceDiagnosticParams, "textDocument"> = {
      identifier: source,
      previousResultId: this.answerTo(source, language)?.resultId,
      language,
    };
    let answer: DiagnosticsAnswer;
    try {
      const report = await this.ask<SourceDiagnosticReport>(
        DocumentDiagnosticRequest.method,
        parameters,
      );
      if (report === undefined) {
        return undefined;
      }
      const present = this.answerTo(source, language);
      if (present?.resultId === report.resultId) {
        return present;
      }
      if (report.kind === DocumentDiagnosticReportKind.Unchanged) {
        // Another request got a newer answer meanwhile.
        return present;
      }
      const { resultId, items, languageTool: reading } = report;
      const diagnostics = items.map((item) => this.externalDiagnostic(item));
      answer = { text, language, resultId, outcome: { diagnostics, reading }, unread: false };
    } catch (failure) {
      answer = { text, language, outcome: { failure }, unread: false };
    }
    this.answers.set(source, answer);
    return answer;
  }

  private externalDiagnostic({
    range,
    message,
    severity,
    source,
    code,
    data,
  }: Diagnostic): ExternalDiagnostic {
    return {
      from: offsetAt(this.text, range.start),
      to: offsetAt(this.text, range.end),
      message: typeof message === "string" ? message : message.value,
      severity: SEVERITIES[severity ?? DiagnosticSeverity.Error],
      source: code === undefined ? source : `${source} (${code})`,
      ...(data as DiagnosticData | undefined),
    };
  }

  /**
   * The answers about the present text are out of date. The editor asks for
   * them again if one of them is another one now.
   */
  async pullDiagnosticsAgain(): Promise<void> {
    const changed = await Promise.all(
      [...this.answers].map(async ([source, before]) => {
        if (before.text !== this.text) {
          return false; // The editor asks for the diagnostics of its new text.
        }
        const after = await this.pullDiagnostics(source, before.language);
        if (after === undefined || after === before || after.unread) {
          return false;
        }
        after.unread = true;
        return true;
      }),
    );
    if (changed.includes(true) && !this.closed) {
      this.onDiagnosticsChanged();
    }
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
    const { definitions, numbers, terms, misnamed, citations, citationError } = answer;
    const labelSuffixes = new Map(answer.labelSuffixes);
    return {
      definitions: definitions.map(({ range, ...definition }) => ({
        ...definition,
        range: { from: offsetAt(text, range.start), to: offsetAt(text, range.end) },
      })),
      numbers: new Map(numbers),
      terms: new Map(terms),
      misnamed: new Map(misnamed),
      labelSuffixes,
      citations:
        citations &&
        new Map(
          citations.map((reading) => [
            reading.source,
            { ...reading, items: withLabelSuffixes(reading.items, labelSuffixes) },
          ]),
        ),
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

  /**
   * Gives `apply` the changes with which the server formats the text, as changes
   * of the text that the document has at that moment: the author can type
   * meanwhile. As in `formatDocument` of `@codemirror/lsp-client`, the edits
   * move along with what the author types, and all of them are dropped when
   * the author changed a place that one of them changes. The line end that the
   * format puts behind the last line belongs to the end of the text, as with
   * `files.insertFinalNewline` of VS Code: typing at the end of a note moves it
   * along. The result says whether the changes applied. The error of a refusal
   * is that of the response.
   */
  async format(apply: (changes: ChangeSet) => void): Promise<boolean> {
    const { client } = this.workspace;
    this.sync();
    return await client.withMapping(async (mapping) => {
      const { text } = this;
      const edits = await client.request<DocumentFormattingParams, TextEdit[] | null>(
        "textDocument/formatting",
        {
          textDocument: { uri: this.uri },
          options: { tabSize: 4, insertSpaces: true },
        },
      );
      if (this.closed) {
        return false;
      }
      this.sync();
      const typed = mapping.getMapping(this.uri);
      if (typed === null) {
        return false;
      }
      const all = (edits ?? []).map(({ range, newText }) => ({
        from: offsetAt(text, range.start),
        to: offsetAt(text, range.end),
        insert: newText,
      }));
      const ranges = all.filter(({ from, insert }) => from < text.length || insert !== "\n");
      if (ranges.some(({ from, to }) => typed.touchesRange(from, to) !== false)) {
        return false;
      }
      const changes = ranges.map(({ from, to, insert }) => ({
        from: typed.mapPos(from, 1),
        to: typed.mapPos(to, -1),
        insert,
      }));
      if (ranges.length < all.length && this.text.line(this.text.lines).length > 0) {
        changes.push({ from: this.text.length, to: this.text.length, insert: "\n" });
      }
      apply(ChangeSet.of(changes, this.text.length));
      return true;
    });
  }

  /**
   * Asks the server about the text that the document has now, for an answer that
   * stands for it also when the author types on: a change does not cancel the
   * request. When the server ends before it answers, the next one gets the
   * request. The result is undefined when the text changed before a server had it.
   */
  private async askOnce<Params extends object, Result>(
    method: string,
    parameters: Params,
  ): Promise<Result | undefined> {
    const { client } = this.workspace;
    const { text } = this;
    for (;;) {
      try {
        await client.ready();
        if (this.closed || this.text !== text) {
          return undefined;
        }
        this.sync();
        return await client.request<Params & { textDocument: TextDocumentIdentifier }, Result>(
          method,
          { textDocument: { uri: this.uri }, ...parameters },
        );
      } catch (failure) {
        if (!(failure instanceof LanguageServerEnded)) {
          throw failure;
        }
      }
    }
  }

  /** The completions at a place of the text that the document has now. */
  async completions(position: number): Promise<ServerCompletion[] | undefined> {
    const { text } = this;
    const list = await this.askOnce<Omit<CompletionParams, "textDocument">, CompletionList | null>(
      "textDocument/completion",
      { position: positionAt(text, position) },
    );
    return list === undefined ? undefined : completionsOf(list, text, position);
  }

  /** The text that Pandoc reads for some parts of the text that the document has now. */
  async excerpt(parts: readonly SourceRange[]): Promise<DocumentExcerpt | undefined> {
    const { text } = this;
    return await this.askOnce<Omit<DocumentExcerptParams, "textDocument">, DocumentExcerpt>(
      DocumentExcerptRequest.method,
      { ranges: parts.map(({ from, to }) => rangeAt(text, from, to)) },
    );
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
    this.cancelRequests();
    this.workspace.closeDocument(this);
  }
}

export class DocumentWorkspace extends Workspace {
  declare readonly client: LanguageClient;
  files: OpenFile[] = [];
  /** The views with a plugin of the library, by the file that they show. */
  private readonly views = new Map<EditorView, string>();
  private scheduledSync: ReturnType<typeof setTimeout> | undefined;

  constructor(client: LanguageClient) {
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
    this.pullDiagnosticsAgain();
  }

  /** Each document asks again for its diagnostics: the server has others, or is another one. */
  pullDiagnosticsAgain(): void {
    for (const file of this.files) {
      file.pullDiagnosticsAgain();
    }
  }
}
