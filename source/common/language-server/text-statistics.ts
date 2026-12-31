/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TextStatisticsRequest
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The request for the word and character counts of a document,
 *                  which the language server protocol does not have.
 *
 * END HEADER
 */

import { ProtocolRequestType, type TextDocumentIdentifier } from "vscode-languageserver-protocol";

export interface TextStatisticsParams {
  textDocument: TextDocumentIdentifier;
}

export interface TextStatistics {
  words: number;
  chars: number;
}

export const TextStatisticsRequest = new ProtocolRequestType<
  TextStatisticsParams,
  TextStatistics,
  never,
  void,
  void
>("zettlr/textStatistics");
