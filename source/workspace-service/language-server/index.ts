/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LanguageServer
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The language server of the workspace. It owns what the
 *                  application derives from the texts of the documents: each window
 *                  asks it with the language server protocol, and it answers from
 *                  the text that the window has open. The server runs in the
 *                  workspace service, on the port that each window has already.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import {
  DiagnosticSource,
  type LanguageToolReading,
  type SourceDiagnosticParams,
  type SourceDiagnosticReport,
} from "@common/language-server/diagnostics";
import { DocumentExcerptRequest } from "@common/language-server/document-excerpt";
import {
  DefinedLabelsRequest,
  DocumentReferencesRequest,
  ReferenceDefinitionRequest,
  ReferenceOccurrencesRequest,
  RenameReferenceRequest,
  SearchDefinitionsRequest,
} from "@common/language-server/document-references";
import { pathOfFileUri } from "@common/language-server/file-uri";
import { headingSymbols } from "@common/language-server/heading-symbols";
import { offsetAt, rangeAt } from "@common/language-server/positions";
import { TextStatisticsRequest } from "@common/language-server/text-statistics";
import { countAll } from "@common/util/counter";
import { responseErrorOf } from "@common/workspace-connection/port-connection";
import type { PortEnd } from "@common/workspace-connection/port-end";
import { PortTextReader, PortTextWriter } from "@common/workspace-connection/port-text-connection";
import type { WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  type CancellationToken,
  type Connection,
  createConnection,
  createProtocolConnection,
  type Diagnostic,
  DiagnosticSeverity,
  DocumentDiagnosticReportKind,
  ErrorCodes,
  type InitializeResult,
  type PartialResultParams,
  ProgressType,
  ResponseError,
  type TextDocumentIdentifier,
  TextDocumentSyncKind,
} from "vscode-languageserver";
import type { DocumentBibliographies } from "../citations/document-bibliographies";
import type { Dictionaries } from "../dictionary";
import { digest } from "../digest";
import type { DocumentLint } from "../document-lint";
import { isLatexFile } from "../document-lint/latex-lint";
import type { FlowmarkServer } from "../flowmark";
import type { LanguageTool } from "../language-tool";
import type { WorkspaceLinks } from "../links";
import type { MainProcess } from "../main-process";
import { PROCESS_PRIORITY } from "../process-queue";
import type { WorkspaceReferences } from "../references";
import type { CitationReadings } from "../references/pandoc-citations";
import type { ReferenceRename } from "../references/reference-rename";
import type { ServiceConfig } from "../service-config";
import type { WorkspaceTags } from "../tags";
import type { WorkspaceIndex } from "../workspace-index";
import { answerAsRead, type GrowingAnswer } from "../workspace-index/growing-answer";
import { cancellable } from "./cancellable";
import { citationCompletion, withWorks } from "./citation-completion";
import { documentExcerpt } from "./document-excerpt";
import { DocumentLinks } from "./document-links";
import { DocumentReferencesAnswers } from "./document-references";
import type { ClientDocuments, DocumentTexts } from "./document-texts";
import { formatDocument } from "./formatting";
import { linkCompletion } from "./link-completion";
import { followWorkspaceDiagnostics, lintDiagnostics } from "./lint-diagnostics";
import { referenceCompletion, resolveReferenceCompletion } from "./reference-completion";
import { misspellings } from "./spelling";
import { tagCompletion } from "./tag-completion";
import { TexCompletion } from "./tex-completion";
import type { TextDocument } from "./text-document";

const CAPABILITIES: InitializeResult = {
  capabilities: {
    completionProvider: { triggerCharacters: ["[", "#", "\\", "@"], resolveProvider: true },
    textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental },
    documentFormattingProvider: true,
    documentLinkProvider: {},
    documentSymbolProvider: true,
    diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: true },
  },
};

/** The owners that the server reads its answers from. */
export interface LanguageServerSources {
  main: Pick<MainProcess, "error" | "startTask">;
  index: Pick<WorkspaceIndex, "isReading" | "whileReading">;
  texts: DocumentTexts;
  config: Pick<ServiceConfig, "get" | "on">;
  links: Pick<WorkspaceLinks, "resolve" | "onNamesChanged" | "linkTargets">;
  tags: Pick<WorkspaceTags, "tags" | "coloredTag">;
  references: Pick<
    WorkspaceReferences,
    | "shownBy"
    | "headingNumbers"
    | "onChanged"
    | "definitionOf"
    | "occurrencesOf"
    | "projectStatus"
    | "searchDefinitions"
    | "extendDefinitions"
    | "extendOccurrences"
    | "sites"
    | "snapshots"
    | "insertionAffordance"
    | "numberingContext"
  >;
  rename: Pick<ReferenceRename, "preview">;
  citations: Pick<CitationReadings, "known" | "read">;
  bibliographies: Pick<DocumentBibliographies, "worksOf" | "labelSuffixesOf" | "onLabelsChanged">;
  dictionaries: Pick<Dictionaries, "check" | "onChanged">;
  languageTool: Pick<LanguageTool, "check">;
  flowmark: Pick<FlowmarkServer, "format">;
  lint: Pick<
    DocumentLint,
    | "diagnostics"
    | "onOutdated"
    | "onProblemsChanged"
    | "problemState"
    | "problemsOf"
    | "texCommandVocabulary"
    | "workspaceDocuments"
  >;
}

/** One client, with what the server has of it. */
interface Client {
  connection: Connection;
  documents: ClientDocuments;
  links: DocumentLinks;
  references: DocumentReferencesAnswers;
}

export class LanguageServer {
  private readonly clients = new Set<Client>();
  private readonly tex: TexCompletion;

  constructor(private readonly sources: LanguageServerSources) {
    this.tex = new TexCompletion(async () => await sources.lint.texCommandVocabulary());
    sources.lint.onOutdated((documentPaths) => {
      this.refreshDiagnostics(documentPaths);
    });
    sources.dictionaries.onChanged(() => {
      this.refreshDiagnostics();
    });
    sources.links.onNamesChanged(() => {
      for (const { links } of this.clients) {
        links.refresh();
      }
    });
    const refreshReferences = (): void => {
      for (const client of this.clients) {
        client.references.refresh();
      }
    };
    sources.references.onChanged(refreshReferences);
    sources.bibliographies.onLabelsChanged(refreshReferences);
    sources.config.on("update", (option) => {
      if (option === "zkn.linkFormat") {
        for (const client of this.clients) {
          client.links.refresh();
          client.references.refresh();
        }
      }
      if (option === undefined || option.startsWith("editor.lint.languageTool")) {
        this.refreshDiagnostics();
      }
    });
  }

  /** Has the clients ask again for the diagnostics of these documents, or of each one. */
  private refreshDiagnostics(documentPaths: readonly string[] | null = null): void {
    for (const { connection, documents } of this.clients) {
      if (documentPaths?.some((documentPath) => documents.texts.has(documentPath)) !== false) {
        // A client that goes meanwhile asks for nothing any more.
        connection.languages.diagnostics.refresh().catch(() => {});
      }
    }
  }

  /** Serves one client until its end of the port closes. */
  connect(end: PortEnd): void {
    const {
      main,
      index,
      texts,
      config,
      links,
      tags,
      references,
      rename,
      citations,
      bibliographies,
      lint,
    } = this.sources;
    const connection = createConnection(
      (logger) =>
        createProtocolConnection(new PortTextReader(end), new PortTextWriter(end), logger),
      // A client that ends does not end the service.
      { shutdownReceived: false, initialize: () => {}, exit: () => {} },
    );
    const documents = texts.add(connection);
    const documentLinks = new DocumentLinks(connection, documents, links, config);
    const documentReferences = new DocumentReferencesAnswers(
      connection,
      documents,
      references,
      citations,
      bibliographies,
      config,
      main,
    );
    const client: Client = {
      connection,
      documents,
      links: documentLinks,
      references: documentReferences,
    };
    this.clients.add(client);
    const gone = new AbortController();
    end.onClose(() => {
      gone.abort(new Error("The client is gone."));
      this.clients.delete(client);
      documentReferences.close();
      texts.remove(documents);
      connection.dispose();
    });

    connection.onInitialize(() => CAPABILITIES);
    /** The document of a request, if it is a Markdown document. */
    const markdown = async ({ uri }: TextDocumentIdentifier): Promise<TextDocument | null> => {
      const filePath = pathOfFileUri(uri);
      return hasMarkdownExt(filePath) ? await documents.get(filePath) : null;
    };
    connection.onDocumentSymbol(async ({ textDocument }) => {
      const document = await markdown(textDocument);
      if (document === null) {
        return [];
      }
      const numbers = references.headingNumbers(pathOfFileUri(textDocument.uri));
      return headingSymbols(
        document.text,
        document
          .headings(this.linkFormat)
          .map((heading, index) => ({ ...heading, number: numbers.at(index) ?? "" })),
      );
    });
    connection.onRequest(TextStatisticsRequest, async ({ textDocument }) => {
      const document = await markdown(textDocument);
      return document === null
        ? { words: 0, chars: 0 }
        : countAll(document.ast(this.linkFormat), config.get("appLang"));
    });
    connection.languages.diagnostics.on(
      async (params: SourceDiagnosticParams, token): Promise<SourceDiagnosticReport> => {
        const filePath = pathOfFileUri(params.textDocument.uri);
        const document =
          isLatexFile(filePath) && params.identifier === DiagnosticSource.flowmark
            ? await documents.get(filePath)
            : await markdown(params.textDocument);
        const found =
          document === null
            ? { items: [] }
            : await this.diagnostics(params, document, { token, gone: gone.signal });
        const resultId = digest(found);
        return resultId === params.previousResultId
          ? { kind: DocumentDiagnosticReportKind.Unchanged, resultId }
          : { kind: DocumentDiagnosticReportKind.Full, resultId, ...found };
      },
    );
    connection.languages.diagnostics.onWorkspace(
      async ({ previousResultIds }, token, _workDone, partialResult) =>
        await cancellable({ token, gone: gone.signal }, async (signal) => {
          if (partialResult === undefined) {
            throw new ResponseError(
              ErrorCodes.InvalidParams,
              "The diagnostics of the workspace come as partial results only.",
            );
          }
          return await followWorkspaceDiagnostics(
            lint,
            new Map(previousResultIds.map(({ uri, value }) => [pathOfFileUri(uri), value])),
            (result) => {
              partialResult.report(result);
            },
            signal,
          );
        }),
    );
    connection.onDocumentFormatting(async ({ textDocument, options }, token) => {
      const document = await documents.get(pathOfFileUri(textDocument.uri));
      return await cancellable(
        { token, gone: gone.signal },
        async (signal) => await formatDocument(document, options, this.sources, signal),
      );
    });
    connection.onDocumentLinks(async ({ textDocument }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      return hasMarkdownExt(filePath) ? await documentLinks.of(filePath) : [];
    });
    connection.onRequest(DocumentReferencesRequest, async ({ textDocument }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      return hasMarkdownExt(filePath)
        ? await documentReferences.of(filePath)
        : {
            definitions: [],
            numbers: [],
            terms: [],
            misnamed: [],
            labelSuffixes: [],
            citations: [],
          };
    });
    connection.onRequest(DocumentExcerptRequest, async ({ textDocument, ranges }) => {
      const document = await documents.get(pathOfFileUri(textDocument.uri));
      const parts = ranges.map(({ start, end }) => ({
        from: offsetAt(document.text, start),
        to: offsetAt(document.text, end),
      }));
      return documentExcerpt(document, parts, this.linkFormat, references);
    });
    connection.onRequest(ReferenceDefinitionRequest, ({ textDocument, label }) => {
      const definition = references.definitionOf(label);
      return definition === undefined
        ? null
        : {
            definition,
            projectStatus: references.projectStatus(
              definition.documentPath,
              pathOfFileUri(textDocument.uri),
            ),
          };
    });
    // While the index reads the workspace, a question about all of it gets what
    // is found so far as partial results, each in place of the one before.
    const answerInParts = async <T>(
      answer: GrowingAnswer<T>,
      { partialResultToken }: PartialResultParams,
      token: CancellationToken,
    ): Promise<T> =>
      await cancellable(
        { token, gone: gone.signal },
        async (signal) =>
          await answerAsRead(index, answer, {
            signal,
            sendProgress: (part) => {
              if (partialResultToken !== undefined) {
                void connection.sendProgress(new ProgressType<unknown>(), partialResultToken, part);
              }
            },
          }),
      );
    connection.onRequest(
      SearchDefinitionsRequest,
      async ({ textDocument, query, ...partial }, token) => {
        const citingPath = textDocument === undefined ? undefined : pathOfFileUri(textDocument.uri);
        return await answerInParts(
          {
            whole: () => references.searchDefinitions(query, citingPath),
            extended: (answer, paths) =>
              references.extendDefinitions(query, citingPath, answer, paths),
          },
          partial,
          token,
        );
      },
    );
    connection.onRequest(DefinedLabelsRequest, () => [...references.sites.keys()]);
    connection.onRequest(
      ReferenceOccurrencesRequest,
      async ({ label, ...partial }, token) =>
        await answerInParts(
          {
            whole: () => references.occurrencesOf(label),
            extended: (answer, paths) => references.extendOccurrences(label, answer, paths),
          },
          partial,
          token,
        ),
    );
    connection.onRequest(RenameReferenceRequest, async ({ oldKey, newKey, authored }) =>
      rename.preview(oldKey, newKey, authored).catch((failure: Error) => {
        throw responseErrorOf(failure);
      }),
    );
    connection.onCompletion(async ({ textDocument, position }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      const document = await documents.get(filePath);
      const tex = await this.tex.at(document, position, this.linkFormat);
      if (tex !== null || !hasMarkdownExt(filePath)) {
        return tex;
      }
      const works = await citationCompletion(document, position, bibliographies, this.linkFormat);
      return withWorks(
        linkCompletion(document, position, links, config.get("zkn")) ??
          tagCompletion(document, position, tags) ??
          referenceCompletion(document, position, references, filePath),
        works,
      );
    });
    // The items of the labels are the only ones with something to resolve.
    connection.onCompletionResolve((item) =>
      item.data === undefined ? item : resolveReferenceCompletion(item, references),
    );
    connection.listen();
  }

  private get linkFormat(): WikilinkFormat {
    return this.sources.config.get("zkn.linkFormat");
  }

  /** What one source of diagnostics finds in a document. */
  private async diagnostics(
    { identifier, language, previousResultId }: SourceDiagnosticParams,
    document: TextDocument,
    request: { token: CancellationToken; gone: AbortSignal },
  ): Promise<{ items: Diagnostic[]; languageTool?: LanguageToolReading }> {
    const documentPath = pathOfFileUri(document.uri);
    switch (identifier) {
      case DiagnosticSource.spelling:
        return { items: this.spelling(document) };
      case DiagnosticSource.languageTool: {
        const checked = language ?? document.language(this.linkFormat) ?? "auto";
        const { diagnostics, reading } = await cancellable(
          request,
          async (signal) =>
            await this.sources.languageTool.check(documentPath, document.text, checked, signal),
        );
        return { items: diagnostics, languageTool: reading };
      }
      case DiagnosticSource.flowmark: {
        const priority =
          this.sources.texts.lastChanged === documentPath
            ? PROCESS_PRIORITY.edited
            : PROCESS_PRIORITY.visible;
        const text = document.text.toString();
        const again = previousResultId !== undefined;
        return {
          items: lintDiagnostics(
            await cancellable(
              request,
              async (signal) =>
                await this.sources.lint.diagnostics(documentPath, text, {
                  priority,
                  again,
                  signal,
                }),
            ),
          ),
        };
      }
      default:
        throw new ResponseError(
          ErrorCodes.InvalidParams,
          `There are no diagnostics with the identifier ${identifier}.`,
        );
    }
  }

  private spelling(document: TextDocument): Diagnostic[] {
    return misspellings(document.ast(this.linkFormat), (word) =>
      this.sources.dictionaries.check(word),
    ).map(({ from, to }) => ({
      range: rangeAt(document.text, from, to),
      message: trans("Spelling mistake"),
      severity: DiagnosticSeverity.Error,
      source: "spellcheck",
    }));
  }
}
