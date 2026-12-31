/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Citations IPC Contract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The contract of the citation engine. The windows ask for
 *                  what they draw. The main process names the databases of
 *                  the open documents, and asks for the agent API and for
 *                  the attachments of a citation.
 *
 * END HEADER
 */

import type {
  CitationDatabase,
  CitationResourceProblem,
} from "@dzack/pandoc-editor/references/citation-database";

/** The options of the bibliography, and its entries as HTML. */
export type RenderedBibliography = [options: BibliographyOptions, entries: string[]];

/** A database that the service has. A CSL database names no attachments; a BibTeX one can. */
export interface LoadedDatabase {
  path: string;
  type: "csl" | "bibtex" | "biblatex";
}

/** A database file that the service does not have, and why. */
export interface DatabaseNotLoaded {
  path: string;
  cause: string;
}

/**
 * Whether the service has the items of one database. `not-configured`: the
 * request names the main library and the settings name none.
 */
export type DatabaseAvailability =
  { state: "loaded" } | { state: "not-configured" } | ({ state: "not-loaded" } & DatabaseNotLoaded);

/** Why a request for cite keys of one database has no answer. */
export type CitationRefusal =
  | Exclude<DatabaseAvailability, { state: "loaded" }>
  /** The database does not hold these cite keys of the request. */
  | { state: "missing-citekeys"; citekeys: string[] }
  /** The style of `export.cslStyle` did not load, so nothing is rendered. */
  | { state: "style-not-loaded"; message: string }
  /** The style prints nothing for an item, or fails on it. */
  | { state: "render-failed"; message: string };

/** The answer of a request for cite keys of one database, or why it has none. */
export type CitationAnswer<Value> = { state: "answered"; value: Value } | CitationRefusal;

/** The attachment files that the databases of a document name for a cite key. */
export type NamedAttachments =
  /** The databases name no attachment of any item. */
  | { state: "no-attachments" }
  /** They name no attachment of this item. */
  | { state: "not-named" }
  /** The named files that are on disk, in the order of the database. */
  | { state: "named"; onDisk: string[] };

export type CitationsIPCContract = {
  "get-citation-preview": {
    request: { payload: { database: CitationDatabase; citations: string[] } };
    response:
      | {
          bibliography: RenderedBibliography;
          sources: Array<{ work: string; selected: string; alternatives: string[] }>;
        }
      | undefined;
  };
  "get-items": {
    request: { payload: { database: CitationDatabase } };
    response: CSLItem[];
  };
  "get-citation": {
    request: { payload: { database: CitationDatabase; citations: CiteItem[]; composite: boolean } };
    response: string | undefined;
  };
  "get-bibliography": {
    request: { payload: { database: CitationDatabase; citations: string[] } };
    response: RenderedBibliography | undefined;
  };
  "get-problems": {
    request: { payload?: undefined };
    response: CitationResourceProblem[];
  };
  "get-attachments": {
    request: { payload: { database: CitationDatabase; citekey: string } };
    response: NamedAttachments;
  };
  /**
   * Names the databases of the open documents and Projects. The service keeps
   * these and the main library, and no other. Ends when it read them.
   */
  "synchronize-databases": {
    request: { payload: string[] };
    response: undefined;
  };
  // The requests of the agent API. Each one waits for the reads that run.
  "list-databases": {
    request: { payload?: undefined };
    response: { databases: LoadedDatabase[]; notLoaded: DatabaseNotLoaded[] };
  };
  "database-availability": {
    request: { payload: { database: string } };
    response: DatabaseAvailability;
  };
  "query-items": {
    request: { payload: { database: string } };
    response: CitationAnswer<CSLItem[]>;
  };
  "query-item": {
    request: { payload: { database: string; citekey: string } };
    response: CitationAnswer<CSLItem>;
  };
  "render-citation": {
    request: { payload: { database: string; citations: CiteItem[]; composite: boolean } };
    response: CitationAnswer<string>;
  };
  "render-bibliography": {
    request: { payload: { database: string; citekeys: string[] } };
    response: CitationAnswer<RenderedBibliography>;
  };
  /** The cite keys of the request that the main library has now. */
  "held-by-main-library": {
    request: { payload: string[] };
    response: string[];
  };
  /** Whether the main library has the cite key now, or after a read that ends within `timeoutMs`. */
  "await-main-library-item": {
    request: { payload: { citekey: string; timeoutMs: number } };
    response: boolean;
  };
};
