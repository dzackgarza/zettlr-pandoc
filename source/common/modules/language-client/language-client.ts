/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LanguageClient
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The client of `@codemirror/lsp-client` for a server that
 *                  can end and start again: the workspace service is a
 *                  process of its own. A request waits for a connection. When
 *                  the connection ends, the requests that wait for an answer
 *                  reject, and the next connection opens the documents again.
 *
 * END HEADER
 */

import { LSPClient } from "@codemirror/lsp-client";
import { fileUriOf } from "@common/language-server/file-uri";
import { DocumentLinkRefresh, DocumentReferencesRefresh } from "@common/language-server/refresh";
import type { PortEnd } from "@common/workspace-connection/port-end";
import { portTransport } from "@common/workspace-connection/port-text-connection";
import type { TextDocumentIdentifier } from "vscode-languageserver-protocol";
import type { EditorDocument } from "../markdown-editor/plugins/editor-document";
import { DocumentWorkspace, type LanguageDocument } from "./document-workspace";
import { LanguageServerEnded } from "./language-server-ended";

/**
 * The library rejects a request after a time. The protocol has no such limit:
 * a request ends with its answer, its cancellation or the connection. This is
 * the longest time that a timer takes, some 24 days.
 */
const NO_TIMEOUT = 2 ** 31 - 1;

export class LanguageClient extends LSPClient {
  private readonly documents: DocumentWorkspace;
  private asksForPorts = false;
  private port: PortEnd | null = null;
  /** Rejects when the present connection ends. */
  private connectionEnd = Promise.withResolvers<never>();

  /**
   * @param  {Function}  onPort  Calls its argument with a port to each server
   *                             process, from the first opened document on
   */
  constructor(private readonly onPort: (connect: (end: PortEnd) => void) => void) {
    let documents: DocumentWorkspace | undefined;
    const onRefresh =
      (outOfDate: (file: DocumentWorkspace["files"][number]) => void) =>
      (_client: LSPClient, { uri }: TextDocumentIdentifier): boolean => {
        for (const file of this.documents.files.filter((candidate) => candidate.uri === uri)) {
          outOfDate(file);
        }
        return true;
      };
    super({
      timeout: NO_TIMEOUT,
      notificationHandlers: {
        [DocumentLinkRefresh.method]: onRefresh((file) => {
          file.linksChanged();
        }),
        [DocumentReferencesRefresh.method]: onRefresh((file) => {
          file.referencesChanged();
        }),
      },
      workspace: (client) => {
        documents = new DocumentWorkspace(client);
        return documents;
      },
    });
    if (documents === undefined) {
      throw new Error("The language client made no workspace");
    }
    this.documents = documents;
  }

  /**
   * Gives the server the text of a document until the caller closes it. The
   * caller announces each change of the text.
   */
  openDocument(filePath: string, languageId: string, document: EditorDocument): LanguageDocument {
    if (!this.asksForPorts) {
      this.asksForPorts = true;
      this.onPort((end) => {
        this.connectPort(end);
      });
    }
    return this.documents.openDocument(fileUriOf(filePath), languageId, document);
  }

  private connectPort(end: PortEnd): void {
    this.port = end;
    this.connectionEnd = Promise.withResolvers<never>();
    // A connection can end while no request waits for an answer.
    this.connectionEnd.promise.catch(() => {});
    end.onClose(() => {
      this.port = null;
      this.disconnect();
      this.connectionEnd.reject(new LanguageServerEnded());
    });
    this.connect(portTransport(end));
  }

  override async request<Params, Result>(method: string, params: Params): Promise<Result> {
    await this.initializing;
    return await Promise.race([
      super.request<Params, Result>(method, params),
      this.connectionEnd.promise,
    ]);
  }

  /**
   * Without a connection there is nobody to tell: the next connection starts
   * with the documents as they are then.
   */
  override notification<Params>(method: string, params: Params): void {
    if (this.port !== null) {
      super.notification(method, params);
    }
  }
}
