/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentExcerptRequest
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The request for the text that Pandoc reads for some parts of
 *                  a document. The server has read the document and knows what
 *                  the parts take from the rest of it.
 *
 * END HEADER
 */

import type { MarkedText } from "@common/util/marked-parts";
import type { NumberingContext } from "@dzack/pandoc-editor/references/reference-numbering";
import {
  type Range,
  RequestType,
  type TextDocumentIdentifier,
} from "vscode-languageserver-protocol";

/** A text with marked parts that Pandoc reads as they are in their document. */
export interface DocumentExcerpt extends MarkedText {
  /** What the numbers of the excerpt and of its references come from. */
  numbering: NumberingContext;
}

export interface DocumentExcerptParams {
  textDocument: TextDocumentIdentifier;
  /** The parts, in their order. */
  ranges: Range[];
}

export const DocumentExcerptRequest = new RequestType<DocumentExcerptParams, DocumentExcerpt, void>(
  "zettlr/documentExcerpt",
);
