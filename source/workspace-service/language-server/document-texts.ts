/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentTexts, ClientDocuments
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The texts that the server answers from. Each client sends the
 *                  text of the documents that it has open, so an unsaved text counts
 *                  in every answer. A document that a client does not have open has
 *                  the text that another client changed last, and otherwise the text
 *                  of its file.
 *
 * END HEADER
 */

import { fileUriOf, pathOfFileUri } from "@common/language-server/file-uri";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import { type Connection, TextDocuments } from "vscode-languageserver";
import { TextDocument } from "./text-document";

interface OpenText {
  document: TextDocument;
  /** The larger number belongs to the later change. */
  change: number;
}

/** The documents that one client has open, by the path of the file. */
export class ClientDocuments {
  readonly texts = new Map<string, OpenText>();

  constructor(private readonly all: DocumentTexts) {}

  /** The text of the document as this client knows it. */
  async get(filePath: string): Promise<TextDocument> {
    return this.texts.get(filePath)?.document ?? (await this.all.get(filePath));
  }
}

export class DocumentTexts {
  private readonly clients = new Set<ClientDocuments>();
  private changes = 0;
  private lastPath: string | undefined;
  private readonly listeners: Array<(filePath: string) => void> = [];

  /** Listens for each path whose text a client opened, changed or closed. */
  onChange(listener: (filePath: string) => void): void {
    this.listeners.push(listener);
  }

  private changed(filePath: string): void {
    for (const listener of this.listeners) {
      listener(filePath);
    }
  }

  /** Follows the documents of a client until `remove`. */
  add(connection: Connection): ClientDocuments {
    const client = new ClientDocuments(this);
    const documents = new TextDocuments<TextDocument>({
      create: (uri, _languageId, version, content) => TextDocument.create(uri, version, content),
      update: (document, changes, version) => document.update(changes, version),
    });
    // The manager announces the open of a document as a change too.
    documents.onDidChangeContent(({ document }) => {
      this.changes += 1;
      const filePath = pathOfFileUri(document.uri);
      client.texts.set(filePath, { document, change: this.changes });
      this.lastPath = filePath;
      this.changed(filePath);
    });
    documents.onDidClose(({ document }) => {
      const filePath = pathOfFileUri(document.uri);
      client.texts.delete(filePath);
      this.changed(filePath);
    });
    documents.listen(connection);
    this.clients.add(client);
    return client;
  }

  remove(client: ClientDocuments): void {
    this.clients.delete(client);
    for (const filePath of client.texts.keys()) {
      this.changed(filePath);
    }
  }

  /** The file whose text a client opened or changed last. */
  get lastChanged(): string | undefined {
    return this.lastPath;
  }

  /** The files that a client has open. */
  openPaths(): Set<string> {
    return new Set([...this.clients].flatMap(({ texts }) => [...texts.keys()]));
  }

  /** The text that a client changed last, if one has the document open. */
  openText(filePath: string): TextDocument | undefined {
    let latest: OpenText | undefined;
    for (const { texts } of this.clients) {
      const open = texts.get(filePath);
      if (open !== undefined && (latest === undefined || open.change > latest.change)) {
        latest = open;
      }
    }
    return latest?.document;
  }

  async get(filePath: string): Promise<TextDocument> {
    const open = this.openText(filePath);
    if (open !== undefined) {
      return open;
    }
    const { text } = await readDocumentFile(filePath);
    return TextDocument.create(fileUriOf(filePath), 0, text);
  }
}
