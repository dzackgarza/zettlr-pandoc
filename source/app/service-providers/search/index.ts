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
 *                  This applies those edits as one edit of the workspace
 *                  (WorkspaceEditProvider), so that Undo of the view and the
 *                  undo of an editor take back the same step. It also gives a
 *                  window the texts of the open documents for its search, and
 *                  it runs the search of the agent API.
 *
 * END HEADER
 */

import type { UnsavedDocument, UnsavedTexts } from "@dts/common/documents";
import type { WorkspaceEditPlan } from "@dts/common/workspace-edit";
import { handleInvokeChannel } from "source/app/util/handle-ipc-channel";
import { unsavedDocumentTexts } from "source/app/util/unsaved-document-texts";
import type {
  FileSearchResult,
  SearchOutcome,
  SearchQuery,
  UnsearchedFile,
} from "source/workspace-service/search/ipc-contract";
import type DocumentManager from "../documents";
import type ProviderContract from "../provider-contract";
import type { IPCMessage } from "../provider-contract";
import type WorkspaceEditProvider from "../workspace-edits";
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

export type UndoReplaceOutcome =
  | {
      status: "undone";
      /** The documents whose text changed after the replace, and which keep it. */
      kept: string[];
      /** The open documents that are undone but whose save was refused. */
      unsaved: UnsavedDocument[];
    }
  | { status: "nothing-to-undo" };

export type SearchProviderIPCContract = {
  /** The unsaved text of each Markdown document, which a search reads in place of its file. */
  "get-unsaved-texts": {
    request: { payload?: undefined };
    response: UnsavedTexts;
  };
  /** Applies the edits that the workspace service made for a replace. */
  "replace-in-files": {
    request: { payload: WorkspaceEditPlan };
    response: ReplaceOutcome;
  };
  "undo-last-replace": {
    request: { payload?: undefined };
    response: UndoReplaceOutcome;
  };
};

export type SearchProviderIPCAPI = IPCMessage<SearchProviderIPCContract>;

export class SearchProvider implements ProviderContract {
  /** The step of the last replace, for the Undo of the view; consumed by one undo. */
  private lastReplace: string | undefined;

  constructor(
    private readonly _service: Pick<WorkspaceServiceProvider, "invoke">,
    /** The document authority: the search reads the unsaved texts of the open documents. */
    private readonly _documents: Pick<DocumentManager, "loadedDocuments" | "unsavedText">,
    private readonly _workspaceEdits: Pick<WorkspaceEditProvider, "applyAndSave" | "undoAndSave">,
  ) {
    handleInvokeChannel("search-provider", {
      "get-unsaved-texts": () => unsavedDocumentTexts(this._documents),
      "replace-in-files": async (_event, { payload }) => await this.replaceInFiles(payload),
      "undo-last-replace": async () => await this.undoLastReplace(),
    });
  }

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {}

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
        payload: { query, unsavedTexts: unsavedDocumentTexts(this._documents), maxMatches },
      },
      undefined,
      (found) => {
        results.push(...found.results);
        notSearched.push(...found.notSearched);
      },
    );
    return outcome.status === "ok" ? { ...outcome, results, notSearched } : outcome;
  }

  /** Applies the edits of a replace, and keeps its step for one undo. */
  private async replaceInFiles(plan: WorkspaceEditPlan): Promise<ReplaceOutcome> {
    const outcome = await this._workspaceEdits.applyAndSave(plan);
    if (outcome.status === "conflict") {
      return { status: "conflict", documentPath: outcome.documentPath };
    }
    this.lastReplace = outcome.id;
    return {
      status: "applied",
      documentsChanged: outcome.documentsChanged,
      matchesReplaced: plan.edits.length,
      unsaved: outcome.unsaved,
    };
  }

  /**
   * Takes the last replace back, once, in each document that still has it: an
   * undo in an editor took it back in all of them already.
   */
  private async undoLastReplace(): Promise<UndoReplaceOutcome> {
    if (this.lastReplace === undefined) {
      return { status: "nothing-to-undo" };
    }
    const { kept, unsaved } = await this._workspaceEdits.undoAndSave(this.lastReplace);
    this.lastReplace = undefined;
    return { status: "undone", kept, unsaved };
  }
}
