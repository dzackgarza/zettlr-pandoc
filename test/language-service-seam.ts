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
import type { DirDescriptor } from "@dts/common/fsal";
import type { TexCommandVocabulary } from "@dts/common/tex-vocabulary";
import { texReferenceSnapshot } from "@dzack/pandoc-editor/references/tex-references";
import path from "path";
import type { EditorDocument } from "source/common/modules/markdown-editor/plugins/editor-document";
import type { Dictionaries } from "source/workspace-service/dictionary";
import { FlowmarkServer } from "source/workspace-service/flowmark";
import {
  LanguageServer,
  type LanguageServerSources,
} from "source/workspace-service/language-server";
import { DocumentTexts } from "source/workspace-service/language-server/document-texts";
import { LanguageTool } from "source/workspace-service/language-tool";
import { WorkspaceLinks } from "source/workspace-service/links";
import { ProcessQueue } from "source/workspace-service/process-queue";
import { WorkspaceReferences } from "source/workspace-service/references";
import { CitationReadings } from "source/workspace-service/references/pandoc-citations";
import { ReferenceRename } from "source/workspace-service/references/reference-rename";
import type { ServiceConfig } from "source/workspace-service/service-config";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import { WorkspaceTags } from "source/workspace-service/tags";
import type {
  IndexEvent,
  IndexedDescriptor,
  IndexedMarkdownFile,
} from "source/workspace-service/workspace-index/indexed-file";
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
export function indexedFile(filePath: string): IndexedMarkdownFile {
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
    wordCount: 0,
    charCount: 0,
    firstHeading: null,
    firstSentence: null,
    yamlTitle: undefined,
    aliases: [],
    frontmatter: null,
    references: {
      documentPath: filePath,
      sourceHash: "",
      definitions: [],
      occurrences: [],
      texLabels: [],
      misnamed: [],
      unknownPrefixes: [],
      numbered: [],
      numberedAt: [],
    },
  };
}

/** A folder with the files of its Project, as the index of the workspace has it. */
function indexedProject(folder: string, files: string[]): DirDescriptor {
  return {
    path: folder,
    dir: path.dirname(folder),
    name: path.basename(folder),
    type: "directory",
    size: 0,
    modtime: 0,
    creationtime: 0,
    isGitRepository: false,
    metadataProblems: [],
    settings: {
      sorting: "name-up",
      explorer: {
        displayName: "inherit",
        sortMetadataKey: "",
        foldersFirst: null,
        projectFilter: "all",
      },
      icon: null,
      color: null,
      quartoManifest: null,
      project: {
        manifest: { kind: "zettlr" },
        title: "",
        profiles: [],
        files,
        cslStyle: "",
        templates: { tex: "", html: "" },
      },
    },
  };
}

/** The files and folders that the index of the workspace lists. */
export class IndexedFiles {
  private readonly files = new Map<string, IndexedDescriptor>();
  private readonly listeners: Array<(events: IndexEvent[]) => void> = [];
  indexed: () => void = () => {};

  onEvents(listener: (events: IndexEvent[]) => void): void {
    this.listeners.push(listener);
  }

  private tell(events: IndexEvent[]): void {
    for (const listener of this.listeners) {
      listener(events);
    }
  }

  onIndexed(listener: () => void): void {
    this.indexed = listener;
  }

  async whenIndexed(): Promise<void> {}

  async findDescriptor(filePath: string): Promise<IndexedDescriptor | null> {
    return this.files.get(filePath) ?? null;
  }

  /** Ends when the files that are still to be read are read. */
  private reading: PromiseWithResolvers<void> | undefined;

  /** Files are still to be read, until `readAll`. */
  startReading(): void {
    this.reading = Promise.withResolvers<void>();
  }

  readAll(): void {
    this.reading?.resolve();
    this.reading = undefined;
  }

  isReading(): boolean {
    return this.reading !== undefined;
  }

  async whileReading(listener: (events: readonly IndexEvent[]) => void): Promise<void> {
    this.listeners.push(listener);
    await this.reading?.promise;
    this.listeners.splice(this.listeners.indexOf(listener), 1);
  }

  listedDescriptor(filePath: string): IndexedDescriptor | undefined {
    return this.files.get(filePath);
  }

  listedDescriptors(): Iterable<IndexedDescriptor> {
    return this.files.values();
  }

  onUnlistedLatex(): void {}

  unlistedLatexFile(): undefined {
    return undefined;
  }

  /** The LaTeX file is new or has another text. */
  writeLatex(filePath: string, text: string): void {
    const { path: filed, dir, name, size, modtime, creationtime } = indexedFile(filePath);
    const descriptor: IndexedDescriptor = {
      ...{ path: filed, dir, name, size, modtime, creationtime },
      type: "code",
      ext: path.extname(filePath),
      references: texReferenceSnapshot(filePath, text),
    };
    this.files.set(filePath, descriptor);
    this.tell([{ event: "add", descriptor }]);
  }

  /** The file is new or has other keys. */
  write(filePath: string, keys: Partial<IndexedMarkdownFile> = {}): void {
    this.list({ ...indexedFile(filePath), ...keys });
  }

  /** The folder is a Project with these files. */
  writeProject(folder: string, files: string[]): void {
    this.list(indexedProject(folder, files));
  }

  private list(descriptor: IndexedDescriptor): void {
    this.files.set(descriptor.path, descriptor);
    this.tell([{ event: "change", descriptor }]);
  }

  remove(filePath: string): void {
    this.files.delete(filePath);
    this.tell([{ event: "unlink", path: filePath }]);
  }
}

/** For a test that asks for no lint. */
const NO_LINT: Omit<LanguageServerSources["lint"], "texCommandVocabulary"> = {
  diagnostics: async () => {
    throw new Error("This service has no lint");
  },
  onOutdated: () => {},
  onProblemsChanged: () => () => {},
  problemState: () => ({ indexed: true, queueStopped: null }),
  problemsOf: () => undefined,
  workspaceDocuments: async () => [],
};

/** What the server asks owners that a test does not start. */
interface OtherOwners {
  /** The words that no dictionary has. */
  unknownWords?: readonly string[];
  texVocabulary?: () => Promise<TexCommandVocabulary>;
  /** The works of the bibliography of each document. */
  works?: CSLItem[];
}

/** Dictionaries that have each word except the ones that a test names. */
class TestDictionaries implements Pick<Dictionaries, "check" | "isUserWord" | "onChanged"> {
  private readonly userWords = new Set<string>();
  private readonly listeners: Array<() => void> = [];

  constructor(private readonly unknownWords: readonly string[]) {}

  check(word: string): boolean {
    return this.isUserWord(word) || !this.unknownWords.includes(word);
  }

  isUserWord(word: string): boolean {
    return this.userWords.has(word);
  }

  onChanged(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** The author adds a word to the user dictionary. */
  add(word: string): void {
    this.userWords.add(word);
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** One process of the workspace service, as far as its language server goes. */
export class LanguageService {
  readonly texts = new DocumentTexts();
  /** Its process starts with the first request that needs it. */
  readonly flowmark = new FlowmarkServer(process.env);
  readonly dictionaries: TestDictionaries;
  readonly languageTool: LanguageTool;
  readonly references: WorkspaceReferences;
  /** The ends of the ports that the process holds, one for each client. */
  readonly ends: PortEnd[] = [];
  private readonly server: LanguageServer;

  constructor(
    indexed: IndexedFiles,
    config: ServiceConfig,
    userData: string,
    {
      unknownWords = [],
      texVocabulary = async () => {
        throw new Error("This service has no Flowmark.");
      },
      works = [],
    }: OtherOwners = {},
  ) {
    const registry = new ServiceRegistry();
    this.references = new WorkspaceReferences(indexed, this.texts, config);
    this.dictionaries = new TestDictionaries(unknownWords);
    this.languageTool = LanguageTool.forUser(
      { config, flowmark: this.flowmark, dictionaries: this.dictionaries },
      userData,
      process.env,
    );
    this.server = new LanguageServer({
      main: {
        error: (message, cause) => {
          throw new Error(message, { cause });
        },
        startTask: () => ({ update: () => {}, settle: () => {} }),
      },
      index: indexed,
      texts: this.texts,
      config,
      links: new WorkspaceLinks(indexed, this.texts, config, registry),
      flowmark: this.flowmark,
      tags: new WorkspaceTags(
        { storeWriteFailed: unexpectedStoreWriteFailure },
        indexed,
        registry,
        userData,
      ),
      references: this.references,
      rename: new ReferenceRename(indexed, this.texts, this.references, config, registry),
      citations: new CitationReadings(new ProcessQueue()),
      bibliographies: {
        worksOf: async () => works,
        labelSuffixesOf: async () => new Map(),
        onLabelsChanged: () => {},
      },
      dictionaries: this.dictionaries,
      languageTool: this.languageTool,
      lint: { ...NO_LINT, texCommandVocabulary: texVocabulary },
    });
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
