/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        SearchProvider
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The part of the workspace search that belongs to the main
 *                  process. The workspace service finds the matches and makes
 *                  the edits of a replace (source/workspace-service/search).
 *                  This applies those edits through the journaled
 *                  workspace-edit transaction the reference rename owns,
 *                  because the document authority owns the open documents. It
 *                  also gives a window the texts of the open documents for
 *                  its search, and it runs the search of the agent API.
 *
 * END HEADER
 */

import type { UnsavedDocument } from "@dts/common/documents";
import type { WorkspaceTextEdit } from "@dzack/pandoc-editor/references/types";
import { handleInvokeChannel } from "source/app/util/handle-ipc-channel";
import type {
  FileSearchResult,
  OpenDocumentTexts,
  ReplaceEdits,
  SearchOutcome,
  SearchQuery,
  UnsearchedFile,
} from "source/workspace-service/search/ipc-contract";
import type DocumentManager from "../documents";
import type ProviderContract from "../provider-contract";
import type { IPCMessage } from "../provider-contract";
import {
  runWorkspaceEditTransaction,
  saveUpdatedBuffers,
  type WorkspaceEditAuthority,
} from "../references/workspace-edit-transaction";
import type WorkspaceServiceProvider from "../workspace-service";

/** A search run to completion for the agent API. */
export type WorkspaceSearchOutcome =
  | (Extract<SearchOutcome, { status: "ok" }> & {
      results: FileSearchResult[];
      /** The files and the folders that the search did not read. */
      notSearched: UnsearchedFile[];
    })
  | Exclude<SearchOutcome, { status: "ok" }>;

export type ReplaceOutcome =
  | {
      status: "applied";
      documentsChanged: string[];
      matchesReplaced: number;
      /** The open documents that hold the replace but whose save was refused. */
      unsaved: UnsavedDocument[];
    }
  | { status: "conflict"; documentPath: string };

export type UndoReplaceOutcome = ReplaceOutcome | { status: "nothing-to-undo" };

export type SearchProviderIPCContract = {
  /** The text of each open Markdown document, which a search reads in place of its file. */
  "get-open-texts": {
    request: { payload?: undefined };
    response: OpenDocumentTexts;
  };
  /** Applies the edits that the workspace service made for a replace. */
  "replace-in-files": {
    request: { payload: ReplaceEdits };
    response: ReplaceOutcome;
  };
  "undo-last-replace": {
    request: { payload?: undefined };
    response: UndoReplaceOutcome;
  };
};

export type SearchProviderIPCAPI = IPCMessage<SearchProviderIPCContract>;

export class SearchProvider implements ProviderContract {
  /**
   * The inverse of the last applied replace, fenced on the texts it
   * produced; consumed by one undo.
   */
  private pendingUndo:
    | { edits: WorkspaceTextEdit[]; expectedSourceHashes: Record<string, string> }
    | undefined;

  constructor(
    private readonly _service: Pick<WorkspaceServiceProvider, "invoke">,
    /** The document authority: open Markdown buffers are searched and replaced through it. */
    private readonly _documents: WorkspaceEditAuthority &
      Pick<DocumentManager, "saveFile" | "loadedDocuments">,
    /** Where the workspace-edit transaction keeps its journal. */
    private readonly _journalDirectory: string,
  ) {
    handleInvokeChannel("search-provider", {
      "get-open-texts": () => this.openTexts(),
      "replace-in-files": async (_event, { payload }) => await this.replaceInFiles(payload),
      "undo-last-replace": async () => await this.undoLastReplace(),
    });
  }

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {}

  private openTexts(): OpenDocumentTexts {
    const texts: OpenDocumentTexts = {};
    for (const { filePath } of this._documents.loadedDocuments) {
      const text = this._documents.readMarkdownBufferContent(filePath);
      if (text !== undefined) {
        texts[filePath] = text;
      }
    }
    return texts;
  }

  /**
   * Runs a query to completion and returns every file's matches at once, for
   * the agent API. The search is the one of the Search view. It stops at
   * maxMatches matches and says so.
   */
  public async searchWorkspace(
    query: SearchQuery,
    maxMatches: number,
  ): Promise<WorkspaceSearchOutcome> {
    const results: FileSearchResult[] = [];
    const notSearched: UnsearchedFile[] = [];
    const outcome = await this._service.invoke(
      "search",
      {
        command: "full-text-search",
        payload: { query, openTexts: this.openTexts(), maxMatches },
      },
      undefined,
      (found) => {
        results.push(...found.results);
        notSearched.push(...found.notSearched);
      },
    );
    return outcome.status === "ok" ? { ...outcome, results, notSearched } : outcome;
  }

  /**
   * Replaces through the journaled workspace-edit transaction: open buffers
   * change through the authority, closed files on disk, and the inverse is
   * kept for one undo.
   */
  private async replaceInFiles({
    edits,
    inverse,
    expectedSourceHashes,
  }: ReplaceEdits): Promise<ReplaceOutcome> {
    const applied = await this.applyEdits(edits, expectedSourceHashes);
    if (applied.outcome.status === "applied") {
      this.pendingUndo = { edits: inverse, expectedSourceHashes: applied.resultingHashes };
    }
    return applied.outcome;
  }

  /** Applies the last replace's inverse through the same transaction, once. */
  private async undoLastReplace(): Promise<UndoReplaceOutcome> {
    if (this.pendingUndo === undefined) {
      return { status: "nothing-to-undo" };
    }
    const { edits, expectedSourceHashes } = this.pendingUndo;
    const { outcome } = await this.applyEdits(edits, expectedSourceHashes);
    if (outcome.status === "applied") {
      this.pendingUndo = undefined;
    }
    return outcome;
  }

  private async applyEdits(
    edits: WorkspaceTextEdit[],
    expectedSourceHashes: Record<string, string>,
  ): Promise<{ outcome: ReplaceOutcome; resultingHashes: Record<string, string> }> {
    const result = await runWorkspaceEditTransaction(this._documents, this._journalDirectory, {
      edits,
      expectedSourceHashes,
    });
    if (result.status === "conflict") {
      return {
        outcome: { status: "conflict", documentPath: result.documentPath },
        resultingHashes: {},
      };
    }
    const unsaved = await saveUpdatedBuffers(
      async (documentPath) => await this._documents.saveFile(documentPath),
      result.openBuffersUpdated,
    );
    return {
      outcome: {
        status: "applied",
        documentsChanged: [...result.openBuffersUpdated, ...result.closedFilesWritten],
        matchesReplaced: edits.length,
        unsaved,
      },
      resultingHashes: result.resultingHashes,
    };
  }
}
