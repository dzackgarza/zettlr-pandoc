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
  DocumentReferencesRequest,
  ReferenceDefinitionRequest,
  ReferenceDefinitionsRequest,
  ReferenceOccurrencesRequest,
  RenameReferenceRequest,
} from "@common/language-server/document-references";
import { pathOfFileUri } from "@common/language-server/file-uri";
import { headingSymbols } from "@common/language-server/heading-symbols";
import { rangeAt } from "@common/language-server/positions";
import { TextStatisticsRequest } from "@common/language-server/text-statistics";
import { countAll } from "@common/util/counter";
import { responseErrorOf } from "@common/workspace-connection/port-connection";
import type { PortEnd } from "@common/workspace-connection/port-end";
import { PortTextReader, PortTextWriter } from "@common/workspace-connection/port-text-connection";
import type { WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  createConnection,
  createProtocolConnection,
  type Diagnostic,
  DiagnosticSeverity,
  DocumentDiagnosticReportKind,
  type InitializeResult,
  type TextDocumentIdentifier,
  TextDocumentSyncKind,
} from "vscode-languageserver";
import type { Dictionaries } from "../dictionary";
import type { FlowmarkServer } from "../flowmark";
import type { WorkspaceLinks } from "../links";
import type { MainProcess } from "../main-process";
import type { WorkspaceReferences } from "../references";
import type { CitationReadings } from "../references/pandoc-citations";
import type { ReferenceRename } from "../references/reference-rename";
import type { ServiceConfig } from "../service-config";
import type { WorkspaceTags } from "../tags";
import { DocumentLinks } from "./document-links";
import { DocumentReferencesAnswers } from "./document-references";
import type { DocumentTexts } from "./document-texts";
import { formatDocument } from "./formatting";
import { linkCompletion } from "./link-completion";
import { referenceCompletion, resolveReferenceCompletion } from "./reference-completion";
import { misspellings } from "./spelling";
import { tagCompletion } from "./tag-completion";
import type { TextDocument } from "./text-document";

const CAPABILITIES: InitializeResult = {
  capabilities: {
    completionProvider: { triggerCharacters: ["[", "#", "@"], resolveProvider: true },
    textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental },
    documentFormattingProvider: true,
    documentLinkProvider: {},
    documentSymbolProvider: true,
    diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
  },
};

/** The owners that the server reads its answers from. */
interface LanguageServerSources {
  main: Pick<MainProcess, "error" | "startTask">;
  texts: DocumentTexts;
  config: Pick<ServiceConfig, "get" | "on">;
  links: Pick<WorkspaceLinks, "resolve" | "onNamesChanged" | "linkTargets">;
  tags: Pick<WorkspaceTags, "tags" | "coloredTag">;
  references: Pick<
    WorkspaceReferences,
    | "shownBy"
    | "onChanged"
    | "definitionOf"
    | "definitions"
    | "occurrencesOf"
    | "projectStatus"
    | "snapshots"
    | "insertionAffordance"
  >;
  rename: Pick<ReferenceRename, "preview">;
  citations: Pick<CitationReadings, "known" | "read">;
  dictionaries: Pick<Dictionaries, "check">;
  flowmark: Pick<FlowmarkServer, "format">;
}

export class LanguageServer {
  private readonly documentLinks = new Set<DocumentLinks>();
  private readonly documentReferences = new Set<DocumentReferencesAnswers>();

  constructor(private readonly sources: LanguageServerSources) {
    const refresh = (answers: Iterable<{ refresh(): void }>): void => {
      for (const answer of answers) {
        answer.refresh();
      }
    };
    sources.links.onNamesChanged(() => {
      refresh(this.documentLinks);
    });
    sources.references.onChanged(() => {
      refresh(this.documentReferences);
    });
    sources.config.on("update", (option) => {
      if (option === "zkn.linkFormat") {
        refresh([...this.documentLinks, ...this.documentReferences]);
      }
    });
  }

  /** Serves one client until its end of the port closes. */
  connect(end: PortEnd): void {
    const { main, texts, config, links, tags, references, rename, citations } = this.sources;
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
      config,
      main,
    );
    this.documentLinks.add(documentLinks);
    this.documentReferences.add(documentReferences);
    end.onClose(() => {
      this.documentLinks.delete(documentLinks);
      this.documentReferences.delete(documentReferences);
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
      return document === null
        ? []
        : headingSymbols(document.text, document.headings(this.linkFormat));
    });
    connection.onRequest(TextStatisticsRequest, async ({ textDocument }) => {
      const document = await markdown(textDocument);
      return document === null
        ? { words: 0, chars: 0 }
        : countAll(document.ast(this.linkFormat), config.get("appLang"));
    });
    connection.languages.diagnostics.on(async ({ textDocument }) => {
      const document = await markdown(textDocument);
      return {
        kind: DocumentDiagnosticReportKind.Full,
        items: document === null ? [] : this.spelling(document),
      };
    });
    connection.onDocumentFormatting(async ({ textDocument, options }, token) => {
      const document = await documents.get(pathOfFileUri(textDocument.uri));
      return await formatDocument(document, options, this.sources, token);
    });
    connection.onDocumentLinks(async ({ textDocument }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      return hasMarkdownExt(filePath) ? await documentLinks.of(filePath) : [];
    });
    connection.onRequest(DocumentReferencesRequest, async ({ textDocument }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      return hasMarkdownExt(filePath)
        ? await documentReferences.of(filePath)
        : { definitions: [], numbers: [], terms: [], citations: [] };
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
    connection.onRequest(ReferenceDefinitionsRequest, ({ textDocument }) => {
      const citingPath = textDocument === undefined ? undefined : pathOfFileUri(textDocument.uri);
      return references.definitions().map((definition) =>
        citingPath === undefined
          ? { definition }
          : {
              definition,
              projectStatus: references.projectStatus(definition.documentPath, citingPath),
            },
      );
    });
    connection.onRequest(ReferenceOccurrencesRequest, ({ label }) =>
      references.occurrencesOf(label),
    );
    connection.onRequest(RenameReferenceRequest, async ({ oldKey, newKey }) =>
      rename.preview(oldKey, newKey).catch((failure: Error) => {
        throw responseErrorOf(failure);
      }),
    );
    connection.onCompletion(async ({ textDocument, position }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      if (!hasMarkdownExt(filePath)) {
        return null;
      }
      const document = await documents.get(filePath);
      return (
        linkCompletion(document, position, links, config.get("zkn")) ??
        tagCompletion(document, position, tags) ??
        referenceCompletion(document, position, references, filePath)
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

  private spelling(document: TextDocument): Diagnostic[] {
    return misspellings(document.ast(this.linkFormat), (word) => this.sources.dictionaries.check(word)).map(
      ({ from, to }) => ({
        range: rangeAt(document.text, from, to),
        message: trans("Spelling mistake"),
        severity: DiagnosticSeverity.Error,
        source: "spellcheck",
      }),
    );
  }
}
