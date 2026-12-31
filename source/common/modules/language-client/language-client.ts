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
 *                  Without a process to connect to, a request rejects with the
 *                  cause.
 *
 * END HEADER
 */

import { LSPClient } from "@codemirror/lsp-client";
import type { WorkspaceLintPartialResult } from "@common/language-server/diagnostics";
import {
  DefinedLabelsRequest,
  type DefinitionMatches,
  type DefinitionQuery,
  type ReferenceOccurrencesParams,
  ReferenceOccurrencesRequest,
  type RenameReferenceParams,
  RenameReferenceRequest,
  type SearchDefinitionsParams,
  SearchDefinitionsRequest,
} from "@common/language-server/document-references";
import { fileUriOf } from "@common/language-server/file-uri";
import { DocumentLinkRefresh, DocumentReferencesRefresh } from "@common/language-server/refresh";
import type { PortEnd } from "@common/workspace-connection/port-end";
import { portTransport } from "@common/workspace-connection/port-text-connection";
import type { IssuedReferenceRenamePreview } from "@dts/common/reference-rename";
import type { ReferenceOccurrence } from "@dzack/pandoc-editor/references/types";
import {
  DiagnosticRefreshRequest,
  type PreviousResultId,
  type ProgressToken,
  ResponseError,
  type TextDocumentIdentifier,
  type WorkspaceDiagnosticParams,
  WorkspaceDiagnosticRequest,
} from "vscode-languageserver-protocol";
import type { EditorDocument } from "../markdown-editor/plugins/editor-document";
import { DocumentWorkspace, type LanguageDocument } from "./document-workspace";
import { LanguageServerEnded } from "./language-server-ended";

/**
 * The library rejects a request after a time. The protocol has no such limit:
 * a request ends with its answer, its cancellation or the connection. This is
 * the longest time that a timer takes, some 24 days.
 */
const NO_TIMEOUT = 2 ** 31 - 1;

/** Rejects when a connection ends, which can be while no request waits for an answer. */
function connectionEnd(): PromiseWithResolvers<never> {
  const end = Promise.withResolvers<never>();
  end.promise.catch(() => {});
  return end;
}

export class LanguageClient extends LSPClient {
  private readonly documents: DocumentWorkspace;
  private asksForPorts = false;
  private port: PortEnd | null = null;
  /** Rejects when the present connection ends, or when there is none to come. */
  private connectionEnd = connectionEnd();
  /** Whether the last try for a connection failed. */
  private refused = false;
  /** What takes the partial results of each request for the problems of the workspace. */
  private readonly partialResults = new Map<
    ProgressToken,
    (result: WorkspaceLintPartialResult) => void
  >();
  private lastToken = 0;

  /**
   * @param  {Function}  onPort  Calls its argument with a port to each server
   *                             process, from the first document or request on,
   *                             and its second argument with the cause when no
   *                             process runs
   */
  constructor(
    private readonly onPort: (
      connect: (end: PortEnd) => void,
      refuse: (failure: unknown) => void,
    ) => void,
  ) {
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
        "$/progress": (
          _client,
          { token, value }: { token: ProgressToken; value: WorkspaceLintPartialResult },
        ) => {
          this.partialResults.get(token)?.(value);
          return true;
        },
      },
      workspace: (client) => {
        documents = new DocumentWorkspace(client as LanguageClient);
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
    this.start();
    return this.documents.openDocument(fileUriOf(filePath), languageId, document);
  }

  /**
   * The definitions in the workspaces that match a query, with their Project
   * status to the document at `citingPath`, if there is one. The abort of
   * `signal` takes a request back that the server has not read yet.
   */
  async searchDefinitions(
    query: DefinitionQuery,
    citingPath: string | undefined,
    signal: AbortSignal,
  ): Promise<DefinitionMatches> {
    await this.ready();
    signal.throwIfAborted();
    this.sync();
    const params: SearchDefinitionsParams =
      citingPath === undefined
        ? { ...query }
        : { ...query, textDocument: { uri: fileUriOf(citingPath) } };
    const cancel = (): void => this.cancelRequest(params);
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return await this.request<SearchDefinitionsParams, DefinitionMatches>(
        SearchDefinitionsRequest.method,
        params,
      );
    } catch (failure) {
      signal.throwIfAborted();
      throw failure;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  /** Each label that is defined in the workspaces. */
  async definedLabels(): Promise<string[]> {
    this.sync();
    return await this.request<undefined, string[]>(DefinedLabelsRequest.method, undefined);
  }

  /** Each reference to a label in the workspaces. */
  async referenceOccurrences(label: string): Promise<ReferenceOccurrence[]> {
    this.sync();
    return await this.request<ReferenceOccurrencesParams, ReferenceOccurrence[]>(
      ReferenceOccurrencesRequest.method,
      { label },
    );
  }

  /**
   * What the rename of a label changes, in the texts that the documents have
   * now. Nothing changes yet.
   */
  async renameReference(oldKey: string, newKey: string): Promise<IssuedReferenceRenamePreview> {
    this.sync();
    return await this.request<RenameReferenceParams, IssuedReferenceRenamePreview>(
      RenameReferenceRequest.method,
      { oldKey, newKey },
    );
  }

  /**
   * Reports the problems of the workspace: first each document whose result is
   * not one of `previousResultIds`, then each one that changed. The promise
   * rejects when `signal` aborts, when the server cannot give the problems, and
   * with `LanguageServerEnded`.
   */
  async workspaceDiagnostics(
    previousResultIds: PreviousResultId[],
    onResult: (result: WorkspaceLintPartialResult) => void,
    signal: AbortSignal,
  ): Promise<never> {
    await this.ready();
    signal.throwIfAborted();
    this.lastToken += 1;
    const partialResultToken = `workspace-diagnostics-${this.lastToken}`;
    const params: WorkspaceDiagnosticParams = { previousResultIds, partialResultToken };
    const cancel = (): void => {
      this.partialResults.delete(partialResultToken);
      this.cancelRequest(params);
    };
    this.partialResults.set(partialResultToken, onResult);
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return await this.request<WorkspaceDiagnosticParams, never>(
        WorkspaceDiagnosticRequest.method,
        params,
      );
    } catch (failure) {
      signal.throwIfAborted();
      throw failure;
    } finally {
      signal.removeEventListener("abort", cancel);
      this.partialResults.delete(partialResultToken);
    }
  }

  private start(): void {
    if (!this.asksForPorts) {
      this.asksForPorts = true;
      this.onPort(
        (end) => {
          this.connectPort(end);
        },
        (failure) => {
          this.refused = true;
          this.connectionEnd.reject(failure);
        },
      );
    }
  }

  private connectPort(end: PortEnd): void {
    this.port = end;
    if (this.refused) {
      this.refused = false;
      this.connectionEnd = connectionEnd();
    }
    end.onClose(() => {
      const ended = this.connectionEnd;
      this.connectionEnd = connectionEnd();
      this.port = null;
      this.disconnect();
      ended.reject(new LanguageServerEnded());
    });
    this.connect(
      portTransport(end, {
        [DiagnosticRefreshRequest.method]: () => {
          this.documents.pullDiagnosticsAgain();
        },
      }),
    );
  }

  /** Waits for a server that answers. */
  async ready(): Promise<void> {
    this.start();
    await Promise.race([this.initializing, this.connectionEnd.promise]);
  }

  override async request<Params, Result>(method: string, params: Params): Promise<Result> {
    await this.ready();
    try {
      return await Promise.race([
        super.request<Params, Result>(method, params),
        this.connectionEnd.promise,
      ]);
    } catch (failure) {
      // The library rejects with the error of the response, which is no `Error`.
      if (failure instanceof Error) {
        throw failure;
      }
      const { code, message, data } = failure as { code: number; message: string; data?: unknown };
      throw new ResponseError(code, message, data);
    }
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
