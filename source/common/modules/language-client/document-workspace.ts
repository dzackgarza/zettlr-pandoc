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

import type { Completion } from "@codemirror/autocomplete";
import { type LSPClient, LSPPlugin, Workspace, type WorkspaceFile } from "@codemirror/lsp-client";
import { ChangeSet, type Text, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { pathOfFileUri } from "@common/language-server/file-uri";
import { symbolHeadings } from "@common/language-server/heading-symbols";
import { offsetAt, positionAt } from "@common/language-server/positions";
import { boundedChangesBetween } from "@common/util/text-changes";
import type { DocumentHeading } from "@dzack/pandoc-editor/util/document-headings";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import type {
  CompletionList,
  CompletionParams,
  DocumentLink,
  DocumentLinkParams,
  DocumentSymbol,
  DocumentSymbolParams,
} from "vscode-languageserver-protocol";
import type { EditorDocument } from "../markdown-editor/plugins/editor-document";
import { completionsOf } from "./completions";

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

/** One document of an editor at the language server. */
export class LanguageDocument {
  /**
   * Called when `wikilinkTargets` has another answer although the text did not
   * change: the workspace changed, or another server answers from now on.
   */
  onLinksChanged: () => void = () => {};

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

  /** The headings of the text that the document has now. */
  async headings(): Promise<DocumentHeading[]> {
    this.sync();
    const { text } = this;
    const symbols = await this.workspace.client.request<DocumentSymbolParams, DocumentSymbol[]>(
      "textDocument/documentSymbol",
      { textDocument: { uri: this.uri } },
    );
    return symbolHeadings(text, symbols);
  }

  /**
   * The file that each wikilink target of the text names, by the target as it
   * is written before its `#`. A target that names no document, or several, is
   * not in the answer.
   */
  async wikilinkTargets(): Promise<Map<string, string>> {
    this.sync();
    const { text } = this;
    const links = await this.workspace.client.request<DocumentLinkParams, DocumentLink[]>(
      "textDocument/documentLink",
      { textDocument: { uri: this.uri } },
    );
    return new Map(
      links.flatMap(({ range, target }) => {
        if (target === undefined) {
          return [];
        }
        const written = text.sliceString(offsetAt(text, range.start), offsetAt(text, range.end));
        return [[splitWikilinkTarget(written).target, pathOfFileUri(target)] as const];
      }),
    );
  }

  /** The completions at a place of the text that the document has now. */
  async completions(position: number): Promise<Completion[]> {
    this.sync();
    const { text } = this;
    const list = await this.workspace.client.request<CompletionParams, CompletionList | null>(
      "textDocument/completion",
      { textDocument: { uri: this.uri }, position: positionAt(text, position) },
    );
    return completionsOf(list, text, position);
  }

  close(): void {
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
    }
  }
}
