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
import type { ServiceConfig } from "../service-config";
import { DocumentTexts } from "./document-texts";

const CAPABILITIES: InitializeResult = {
  capabilities: {
    textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental },
    documentSymbolProvider: true,
  },
};

export class LanguageServer {
  readonly texts = new DocumentTexts();

  constructor(private readonly config: Pick<ServiceConfig, "get">) {}

  /** Serves one client until its end of the port closes. */
  connect(end: PortEnd): void {
    const connection = createConnection(
      (logger) =>
        createProtocolConnection(new PortTextReader(end), new PortTextWriter(end), logger),
      // A client that ends does not end the service.
      { shutdownReceived: false, initialize: () => {}, exit: () => {} },
    );
    const documents = this.texts.add(connection);
    end.onClose(() => {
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
    connection.listen();
  }
}
