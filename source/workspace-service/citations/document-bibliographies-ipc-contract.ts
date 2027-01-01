/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Document bibliographies IPC Contract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests of the main process for the bibliography of
 *                  a document (DocumentBibliographies). The document
 *                  authority is in the main process, and it can have an
 *                  unsaved text that no window shows, so a request brings
 *                  that text with it.
 *
 * END HEADER
 */

import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";

/**
 * A document, and the text that the request is about, where the file does not
 * have it. Without a text the service takes the one that a window has open, or
 * the file.
 */
export interface DocumentOfRequest {
  documentPath: string;
  text?: string;
}

/** What renders the citations of a document as the document has them. */
export interface DocumentCitations {
  database: CitationDatabase;
  /** The letters after the alphabetic labels (`CiteItem.labelSuffix`), by the cited key. */
  labelSuffixes: Array<[key: string, suffix: string]>;
}

export type DocumentBibliographiesIPCContract = {
  /** The citation database that the document cites from. */
  "get-database": {
    request: { payload: DocumentOfRequest };
    response: CitationDatabase;
  };
  /** The citation database, with what the works that the document cites change for each other. */
  "get-citations": {
    request: { payload: DocumentOfRequest };
    response: DocumentCitations;
  };
  /**
   * Names the loaded documents. The citation engine keeps their libraries,
   * those of the Quarto books of the workspaces, the main library, and no
   * other. Ends when it read them.
   */
  "synchronize-databases": {
    request: { payload: DocumentOfRequest[] };
    response: undefined;
  };
};
