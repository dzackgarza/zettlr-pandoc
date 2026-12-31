/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LanguageService, IndexedFiles, TestDocument
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The language server with the owners that it reads, over the
 *                  descriptors that a test gives in place of the index of the
 *                  workspace, and a document of a window that is no editor.
 *
 * END HEADER
 */

import { EditorState, type Transaction, type TransactionSpec } from "@codemirror/state";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";
import type { LanguageClient } from "@common/modules/language-client/language-client";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { type PortEnd, pagePortEnd } from "@common/workspace-connection/port-end";
import type { FSALEventPayload, MDFileDescriptor } from "@dts/common/fsal";
import path from "path";
import type { EditorDocument } from "source/common/modules/markdown-editor/plugins/editor-document";
import { LanguageServer } from "source/workspace-service/language-server";
import { DocumentTexts } from "source/workspace-service/language-server/document-texts";
import { WorkspaceLinks } from "source/workspace-service/links";
import { WorkspaceReferences } from "source/workspace-service/references";
import type { ServiceConfig } from "source/workspace-service/service-config";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import { WorkspaceTags } from "source/workspace-service/tags";
import { unexpectedStoreWriteFailure } from "./store-write-failure";

/** A document of a window: a state that the language client follows. */
export class TestDocument implements EditorDocument {
  languageDocument: LanguageDocument | undefined;

  constructor(public state: EditorState) {}

  dispatch(...input: TransactionSpec[] | [readonly Transaction[]]): void {
    const transaction = this.state.update(...(input as TransactionSpec[]));
    this.state = transaction.state;
    this.languageDocument?.transactionsApplied([transaction]);
  }
}

/** Opens a document as an editor of the client does. */
export function openTestDocument(
  client: LanguageClient,
  filePath: string,
  text: string,
): TestDocument {
  const document = new TestDocument(EditorState.create({ doc: text }));
  document.languageDocument = client.openDocument(filePath, "markdown", document);
  return document;
}

/** A Markdown file without content, as the index of the workspace has it. */
export function indexedFile(filePath: string): MDFileDescriptor {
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
export class IndexedFiles {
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

/** One process of the workspace service, as far as its language server goes. */
export class LanguageService {
  readonly texts = new DocumentTexts();
  readonly references: WorkspaceReferences;
  /** The ends of the ports that the process holds, one for each client. */
  readonly ends: PortEnd[] = [];
  private readonly server: LanguageServer;

  /** @param  {string[]}  unknownWords  The words that no dictionary has */
  constructor(
    indexed: IndexedFiles,
    config: ServiceConfig,
    userData: string,
    unknownWords: readonly string[] = [],
  ) {
    const registry = new ServiceRegistry();
    this.references = new WorkspaceReferences(indexed, this.texts, config);
    this.server = new LanguageServer(
      this.texts,
      config,
      new WorkspaceLinks(indexed, config, registry),
      new WorkspaceTags(
        { storeWriteFailed: unexpectedStoreWriteFailure },
        indexed,
        registry,
        userData,
      ),
      { check: (word) => !unknownWords.includes(word) },
    );
  }

  /** The end of a port that a new client gets. */
  connect(): PortEnd {
    const { port1, port2 } = new MessageChannel();
    const end = pagePortEnd(port1);
    this.ends.push(end);
    this.server.connect(end);
    // The connection of the application starts the port.
    createPortConnection(end).listen();
    const clientEnd = pagePortEnd(port2);
    clientEnd.start();
    return clientEnd;
  }

  close(): void {
    for (const end of this.ends) {
      end.close();
    }
  }
}
