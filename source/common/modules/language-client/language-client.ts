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
import type { DefinitionPlace, ReferenceOccurrence } from "@dzack/pandoc-editor/references/types";
import {
  DiagnosticRefreshRequest,
  type PartialResultParams,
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

/**
 * The end of a connection, for the requests that wait for an answer over it.
 * A promise of the end that each request races against keeps every answer for
 * as long as the connection lives. Here a request leaves with its answer, as
 * the pending responses of vscode-jsonrpc do.
 */
class ConnectionEnd {
  private failure: unknown;
  private readonly waiting = new Set<(failure: unknown) => void>();

  end(failure: unknown): void {
    this.failure = failure;
    for (const reject of this.waiting) {
      reject(failure);
    }
  }

  /** Waits for the answer, and rejects when the connection ends before it. */
  async answerOrEnd<T>(answer: Promise<T>): Promise<T> {
    const { promise: ended, reject } = Promise.withResolvers<never>();
    this.waiting.add(reject);
    if (this.failure !== undefined) {
      reject(this.failure);
    }
    try {
      return await Promise.race([answer, ended]);
    } finally {
      this.waiting.delete(reject);
    }
  }
}

export class LanguageClient extends LSPClient {
  private readonly documents: DocumentWorkspace;
  private asksForPorts = false;
  private port: PortEnd | null = null;
  /** The end of the present connection, or that there is none to come. */
  private connectionEnd = new ConnectionEnd();
  /** Whether the last try for a connection failed. */
  private refused = false;
  /** What takes the partial results of each request that wants them. */
  private readonly partialResults = new Map<ProgressToken, (result: unknown) => void>();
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
        "$/progress": (_client, { token, value }: { token: ProgressToken; value: unknown }) => {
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
   * `signal` takes a request back that the server has not read yet. While files
   * of the workspaces are still being read, `onPart` gets what is found so far.
   */
  async searchDefinitions(
    query: DefinitionQuery,
    citingPath: string | undefined,
    signal: AbortSignal,
    onPart: (part: DefinitionMatches) => void,
  ): Promise<DefinitionMatches> {
    await this.ready();
    signal.throwIfAborted();
    this.sync();
    return await this.requestInParts<SearchDefinitionsParams, DefinitionMatches, DefinitionMatches>(
      SearchDefinitionsRequest.method,
      citingPath === undefined
        ? { query }
        : { query, textDocument: { uri: fileUriOf(citingPath) } },
      { signal, onPart },
    );
  }

  /** Each label that is defined in the workspaces. */
  async definedLabels(): Promise<string[]> {
    this.sync();
    return await this.request<undefined, string[]>(DefinedLabelsRequest.method, undefined);
  }

  /**
   * Each reference to a label in the workspaces. `signal` and `onPart` are those
   * of `searchDefinitions`.
   */
  async referenceOccurrences(
    label: string,
    signal: AbortSignal,
    onPart: (part: ReferenceOccurrence[]) => void,
  ): Promise<ReferenceOccurrence[]> {
    await this.ready();
    signal.throwIfAborted();
    this.sync();
    return await this.requestInParts<
      ReferenceOccurrencesParams,
      ReferenceOccurrence[],
      ReferenceOccurrence[]
    >(ReferenceOccurrencesRequest.method, { label }, { signal, onPart });
  }

  /**
   * What the rename of a label changes, in the texts that the documents have
   * now. Nothing changes yet.
   */
  async renameReference(
    oldKey: string,
    newKey: string,
    authored?: DefinitionPlace,
  ): Promise<IssuedReferenceRenamePreview> {
    this.sync();
    return await this.request<RenameReferenceParams, IssuedReferenceRenamePreview>(
      RenameReferenceRequest.method,
      { oldKey, newKey, authored },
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
    return await this.requestInParts<WorkspaceDiagnosticParams, WorkspaceLintPartialResult, never>(
      WorkspaceDiagnosticRequest.method,
      { previousResultIds },
      { signal, onPart: onResult },
    );
  }

  /** Sends a request that gives partial results, until it is answered or `signal` aborts. */
  private async requestInParts<Params extends PartialResultParams, Part, Result>(
    method: string,
    asked: Params,
    { signal, onPart }: { signal: AbortSignal; onPart: (part: Part) => void },
  ): Promise<Result> {
    this.lastToken += 1;
    const partialResultToken = `partial-results-${this.lastToken}`;
    const params: Params = { ...asked, partialResultToken };
    const cancel = (): void => {
      this.partialResults.delete(partialResultToken);
      this.cancelRequest(params);
    };
    this.partialResults.set(partialResultToken, (part) => {
      onPart(part as Part);
    });
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return await this.request<Params, Result>(method, params);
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
          this.connectionEnd.end(failure);
        },
      );
    }
  }

  private connectPort(end: PortEnd): void {
    this.port = end;
    if (this.refused) {
      this.refused = false;
      this.connectionEnd = new ConnectionEnd();
    }
    end.onClose(() => {
      const ended = this.connectionEnd;
      this.connectionEnd = new ConnectionEnd();
      this.port = null;
      this.disconnect();
      ended.end(new LanguageServerEnded());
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
    await this.connectionEnd.answerOrEnd(this.initializing);
  }

  override async request<Params, Result>(method: string, params: Params): Promise<Result> {
    await this.ready();
    try {
      return await this.connectionEnd.answerOrEnd(super.request<Params, Result>(method, params));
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
