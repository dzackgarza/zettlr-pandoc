/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentBibliographies
 * CVM-Role:        Service Provider
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The bibliography of a document: the files that its front
 *                  matter names, else the bibliographies of its Quarto book
 *                  and the main library. The provider answers which one a
 *                  document cites from, and it keeps the citation engine at
 *                  the libraries of the loaded documents.
 *
 *                  The front matter is in the text of the document, and the
 *                  Project in the settings of its folder. Neither is read
 *                  from a descriptor of the file: a document with unsaved
 *                  text stays open after its file is removed outside the
 *                  app, and it keeps its Project.
 *
 * END HEADER
 */

import { fileUriOf, pathOfFileUri } from "@common/language-server/file-uri";
import { documentFrontmatter } from "@common/util/document-frontmatter";
import {
  bibliographyFiles,
  type DirectoryLookup,
  getBibliographyForDescriptor,
  resolveProjectContextForDirectory,
} from "@common/util/get-bibliography-for-descriptor";
import { uncitedItems } from "@common/util/nocite";
import type { YamlMapping } from "@dts/common/fsal";
import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import {
  CITEPROC_MAIN_DB,
  type CitationDatabase,
} from "@dzack/pandoc-editor/references/citation-database";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import path from "path";
import type { DocumentTexts } from "../language-server/document-texts";
import { TextDocument } from "../language-server/text-document";
import type { MainProcess } from "../main-process";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";
import type { WorkspaceIndex } from "../workspace-index";
import type { Citations } from ".";
import type { DocumentCitations, DocumentOfRequest } from "./document-bibliographies-ipc-contract";

/** Reads the descriptor of a folder. */
type Directories = { getAnyDirectoryDescriptor: DirectoryLookup };

interface DocumentBibliography {
  /**
   * The citation database of the document for the engine: absolute paths,
   * and `CITEPROC_MAIN_DB` for the main library.
   */
  database: CitationDatabase;
  /** The root of the Project of the document, or null. */
  projectRoot: string | null;
}

/**
 * The one answer to "which bibliography does this document cite from" (#198).
 * A relative entry of the front matter resolves from the folder of the
 * document.
 */
export async function documentBibliography(
  directories: Directories,
  documentPath: string,
  frontmatter: YamlMapping | null,
): Promise<DocumentBibliography> {
  const folder = path.dirname(documentPath);
  const project = await resolveProjectContextForDirectory(
    folder,
    async (dirPath) => await directories.getAnyDirectoryDescriptor(dirPath),
  );
  const library = getBibliographyForDescriptor(
    { frontmatter },
    project === null ? null : project.project,
  );
  const resolve = (entry: string): string =>
    entry === CITEPROC_MAIN_DB ? entry : path.resolve(folder, entry);
  return {
    database: Array.isArray(library) ? library.map(resolve) : resolve(library),
    projectRoot: project === null ? null : project.rootPath,
  };
}

export class DocumentBibliographies implements ServiceProvider {
  /**
   * Ends when the last call of `synchronizeDatabases` named its libraries to
   * the engine. The next call names its own after it.
   */
  private named: Promise<void> = Promise.resolve();
  /**
   * The database of each document that was asked for, with the bibliography in
   * its front matter. An edit of the text asks for the labels again, and the
   * Project of the folder does not change by it.
   */
  private readonly databases = new Map<string, { written: string; database: CitationDatabase }>();
  /** Each one runs when the labels of the cited works can have changed. */
  private readonly labelListeners: Array<() => void> = [];

  constructor(
    private readonly _logger: Pick<MainProcess, "error">,
    private readonly _config: Pick<ServiceConfig, "get">,
    registry: ServiceRegistry,
    private readonly _index: Pick<
      WorkspaceIndex,
      "getAnyDirectoryDescriptor" | "quartoBibliographies" | "onEvents"
    >,
    private readonly _texts: Pick<DocumentTexts, "get" | "openText">,
    private readonly _citations: Pick<
      Citations,
      "synchronizeDatabases" | "itemsOf" | "labelSuffixes" | "printsLabels" | "onChanged"
    >,
  ) {
    _citations.onChanged(() => {
      this.labelsChanged();
    });
    // The settings of a folder make it a Project with its own bibliography.
    _index.onEvents((events) => {
      if (events.some((event) => "descriptor" in event && event.descriptor.type === "directory")) {
        this.databases.clear();
        this.labelsChanged();
      }
    });
    registry.handle("document-bibliographies", {
      "get-database": async ({ payload }) => await this.databaseOf(payload),
      "get-citations": async ({ payload }) => await this.citationsOf(payload),
      "synchronize-databases": async ({ payload }) => {
        await this.synchronizeDatabases(payload);
        return undefined;
      },
    });
  }

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {}

  /** The works that a Markdown document can cite. */
  async worksOf(document: TextDocument): Promise<CSLItem[]> {
    return await this._citations.itemsOf(await this.databaseOfMarkdown(document));
  }

  /**
   * The letters after the alphabetic labels of the works that a Markdown
   * document cites, by the cited key (`Citations.labelSuffixes`).
   */
  async labelSuffixesOf(document: TextDocument): Promise<Map<string, string>> {
    if (!this._citations.printsLabels) {
      return new Map();
    }
    const known = this.databases.get(pathOfFileUri(document.uri));
    return this.labelSuffixes(
      document,
      known?.written === this.writtenBibliography(document)
        ? known.database
        : await this.databaseOfMarkdown(document),
    );
  }

  /** Runs the listener when the answers of `labelSuffixesOf` can have changed. */
  onLabelsChanged(listener: () => void): void {
    this.labelListeners.push(listener);
  }

  private labelsChanged(): void {
    for (const listener of this.labelListeners) {
      listener();
    }
  }

  /** What the front matter says of the bibliography, to compare it. */
  private writtenBibliography(document: TextDocument): string {
    const frontmatter = document.frontmatter(this._config.get("zkn.linkFormat"));
    return JSON.stringify(frontmatter?.bibliography ?? null);
  }

  private labelSuffixes(document: TextDocument, database: CitationDatabase): Map<string, string> {
    if (!this._citations.printsLabels) {
      return new Map();
    }
    const linkFormat = this._config.get("zkn.linkFormat");
    const { keys, all } = uncitedItems(document.frontmatter(linkFormat)?.nocite);
    return this._citations.labelSuffixes(database, {
      keys: [...document.citedKeys(linkFormat), ...keys],
      all,
    });
  }

  private async citationsOf(request: DocumentOfRequest): Promise<DocumentCitations> {
    const document = await this.markdownOf(request);
    if (document === null) {
      return { database: CITEPROC_MAIN_DB, labelSuffixes: [] };
    }
    const database = await this.databaseOfMarkdown(document);
    return {
      database,
      labelSuffixes: [...this.labelSuffixes(document, database)],
    };
  }

  private async databaseOf(request: DocumentOfRequest): Promise<CitationDatabase> {
    const document = await this.markdownOf(request);
    return document === null ? CITEPROC_MAIN_DB : await this.databaseOfMarkdown(document);
  }

  /** The document of a request, or null for a file that is no Markdown document. */
  private async markdownOf({
    documentPath,
    text,
  }: DocumentOfRequest): Promise<TextDocument | null> {
    if (!hasMarkdownExt(documentPath)) {
      return null;
    }
    if (text === undefined) {
      return await this._texts.get(documentPath);
    }
    // An export and a copy of a whole document bring the text that a window
    // shows, and the service has its syntax tree.
    const brought = TextDocument.create(fileUriOf(documentPath), 0, text);
    const open = this._texts.openText(documentPath);
    return open?.text.eq(brought.text) === true ? open : brought;
  }

  private async databaseOfMarkdown(document: TextDocument): Promise<CitationDatabase> {
    const frontmatter = document.frontmatter(this._config.get("zkn.linkFormat"));
    const documentPath = pathOfFileUri(document.uri);
    const { database } = await documentBibliography(this._index, documentPath, frontmatter);
    this.databases.set(documentPath, { written: this.writtenBibliography(document), database });
    return database;
  }

  /**
   * Has the engine keep the libraries of these documents and those of the
   * Quarto books that are indexed. Ends when the engine read each of them; a
   * library that does not load is a problem of the engine and rejects nothing
   * here. The calls name their libraries in the order of the calls, so the
   * last call decides what the engine keeps.
   */
  private async synchronizeDatabases(documents: DocumentOfRequest[]): Promise<void> {
    const named = this.named.then(async () => {
      const ofDocuments = await this.librariesOf(documents);
      const libraries = new Set([...this._index.quartoBibliographies(), ...ofDocuments]);
      return { read: this._citations.synchronizeDatabases([...libraries]) };
    });
    // The next call names its libraries also when this one failed.
    this.named = named.then(
      () => {},
      () => {},
    );
    await (await named).read;
  }

  /** The library files of the documents, without the main library: the engine knows its own. */
  private async librariesOf(documents: DocumentOfRequest[]): Promise<string[]> {
    const libraries = await Promise.all(
      documents.map(async (document) => {
        try {
          return bibliographyFiles(await this.databaseOf(document), "");
        } catch (failure: unknown) {
          // A file can go away between the request and this read. The other
          // documents keep their libraries.
          const cause = failure instanceof Error ? failure.message : String(failure);
          this._logger.error(
            `[Document bibliographies] Could not read the bibliography of ${document.documentPath}: ${cause}`,
            failure,
          );
          return [];
        }
      }),
    );
    return libraries.flat();
  }
}
