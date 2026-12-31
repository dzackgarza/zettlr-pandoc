/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Search IPC Contract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The contract of the workspace search. A search sends what
 *                  it finds to the window that asked, while it runs, and its
 *                  answer says how it ended. A window that starts another
 *                  search aborts the request of the one before.
 *
 * END HEADER
 */

import type { UnsavedTexts } from "@dts/common/documents";
import type { WorkspaceTextEdit } from "@dzack/pandoc-editor/references/types";
import type { WorkspaceEditDocumentPreview } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import type { SearchMatch, SearchQuery } from "./search-query";
import type { TextHit } from "./search-text";

export type { SearchMatch, SearchQuery } from "./search-query";

/** One file's matches, as the view lists them. */
export type FileSearchResult = {
  documentPath: string;
  /** The hash of the text the matches were found in; a replace is fenced on it. */
  sourceHash: string;
  /** Whether a replace may address this file: only Markdown documents. */
  replaceable: boolean;
  matches: SearchMatch[];
};

/**
 * A file that the search did not read, or a folder whose files it did not
 * read because the filesystem refused its content, with the cause.
 */
export interface UnsearchedFile {
  documentPath: string;
  kind: "file" | "folder";
  cause: string;
}

/** What a search found since its last message. */
export interface SearchProgress {
  results: FileSearchResult[];
  notSearched: UnsearchedFile[];
  /** The part of the files that the search has read, from 0 to 1. */
  progress: number;
}

/**
 * How a search ended. A file that the filesystem refuses to read is no
 * failure of the search: it arrives in `notSearched`, and the search goes on.
 */
export type SearchOutcome =
  | { status: "ok"; matchCount: number /** Whether `maxMatches` ended it. */; truncated: boolean }
  /** The query has no text, so it matches nothing. */
  | { status: "empty-query" }
  | { status: "invalid-query"; message: string }
  /** The expression did not finish in this file within the deadline of a file. */
  | { status: "timeout"; documentPath: string }
  /** The search of this file failed in the application. */
  | { status: "stopped"; documentPath: string; message: string };

/**
 * One document's matches to replace: the spans as the search reported them
 * and the hash of the text they were found in, which the replace is fenced
 * on — a document that changed since the search is refused, not guessed at.
 */
export interface ReplaceTarget {
  documentPath: string;
  sourceHash: string;
  ranges: Array<{ from: number; to: number }>;
}

/** The edits of a replace, for the transaction that applies them. */
export interface ReplaceEdits {
  edits: WorkspaceTextEdit[];
  /** The edits that take the replaced texts back to the texts before. */
  inverse: WorkspaceTextEdit[];
  expectedSourceHashes: Record<string, string>;
}

/** What a replace would do: its edits, and each document with each changed line (#6). */
export type ReplacePlan =
  | { status: "plan"; replace: ReplaceEdits; documents: WorkspaceEditDocumentPreview[] }
  | { status: "conflict"; documentPath: string };

/** What a search in one text found. */
export type TextSearchOutcome =
  | { status: "ok"; hits: TextHit[]; truncated: boolean }
  | { status: "invalid-pattern" }
  /** The expression did not finish within the deadline. */
  | { status: "timeout" };

export type SearchIPCContract = {
  "full-text-search": {
    request: { payload: { query: SearchQuery; unsavedTexts: UnsavedTexts; maxMatches?: number } };
    progress: SearchProgress;
    response: SearchOutcome;
  };
  /** Makes the edits of a replace. It changes nothing. */
  "plan-replace": {
    request: {
      payload: {
        /** The query that found the targets. */
        query: SearchQuery;
        targets: ReplaceTarget[];
        replacement: string;
        preserveCase: boolean;
        unsavedTexts: UnsavedTexts;
      };
    };
    response: ReplacePlan;
  };
  /** Searches one text of the caller, line by line. */
  "search-text": {
    request: {
      payload: {
        text: string;
        /** The words to find, or an expression as `/expression/flags`. */
        pattern: string;
        /** The number of lines before and after each hit. */
        contextSize: number;
        maxHits: number;
      };
    };
    response: TextSearchOutcome;
  };
};
