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

import { pathOfFileUri } from "@common/language-server/file-uri";
import { headingSymbols } from "@common/language-server/heading-symbols";
import type { PortEnd } from "@common/workspace-connection/port-end";
import { PortTextReader, PortTextWriter } from "@common/workspace-connection/port-text-connection";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  createConnection,
  createProtocolConnection,
  type InitializeResult,
  TextDocumentSyncKind,
} from "vscode-languageserver";
import type { WorkspaceLinks } from "../links";
import type { ServiceConfig } from "../service-config";
import type { WorkspaceTags } from "../tags";
import { DocumentLinks } from "./document-links";
import type { DocumentTexts } from "./document-texts";
import { linkCompletion } from "./link-completion";
import { tagCompletion } from "./tag-completion";

const CAPABILITIES: InitializeResult = {
  capabilities: {
    completionProvider: { triggerCharacters: ["[", "#"] },
    textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental },
    documentLinkProvider: {},
    documentSymbolProvider: true,
  },
};

export class LanguageServer {
  private readonly documentLinks = new Set<DocumentLinks>();

  constructor(
    private readonly texts: DocumentTexts,
    private readonly config: Pick<ServiceConfig, "get" | "on">,
    private readonly links: Pick<WorkspaceLinks, "resolve" | "onNamesChanged" | "linkTargets">,
    private readonly tags: Pick<WorkspaceTags, "tags" | "coloredTag">,
  ) {
    const refreshLinks = (): void => {
      for (const documentLinks of this.documentLinks) {
        documentLinks.refresh();
      }
    };
    links.onNamesChanged(refreshLinks);
    config.on("update", (option) => {
      if (option === "zkn.linkFormat") {
        refreshLinks();
      }
    });
  }

  /** Serves one client until its end of the port closes. */
  connect(end: PortEnd): void {
    const connection = createConnection(
      (logger) =>
        createProtocolConnection(new PortTextReader(end), new PortTextWriter(end), logger),
      // A client that ends does not end the service.
      { shutdownReceived: false, initialize: () => {}, exit: () => {} },
    );
    const documents = this.texts.add(connection);
    const documentLinks = new DocumentLinks(connection, documents, this.links, this.config);
    this.documentLinks.add(documentLinks);
    end.onClose(() => {
      this.documentLinks.delete(documentLinks);
      this.texts.remove(documents);
      connection.dispose();
    });

    connection.onInitialize(() => CAPABILITIES);
    connection.onDocumentSymbol(async ({ textDocument }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      if (!hasMarkdownExt(filePath)) {
        return [];
      }
      const document = await documents.get(filePath);
      return headingSymbols(document.text, document.headings(this.config.get("zkn.linkFormat")));
    });
    connection.onDocumentLinks(async ({ textDocument }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      return hasMarkdownExt(filePath) ? await documentLinks.of(filePath) : [];
    });
    connection.onCompletion(async ({ textDocument, position }) => {
      const filePath = pathOfFileUri(textDocument.uri);
      if (!hasMarkdownExt(filePath)) {
        return null;
      }
      const document = await documents.get(filePath);
      return (
        linkCompletion(document, position, this.links, this.config.get("zkn")) ??
        tagCompletion(document, position, this.tags)
      );
    });
    connection.listen();
  }
}
