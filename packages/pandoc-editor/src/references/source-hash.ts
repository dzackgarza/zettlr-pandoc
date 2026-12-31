/**
 * The hash that names one text of a document. A reference snapshot and a
 * workspace edit carry it to say which text they were made from. It needs no
 * parser, so the main process can check an edit without one.
 */

import { sha256Text } from "../util/sha256";

export function hashDocumentSource(markdown: string): string {
  return "sha256-" + sha256Text(markdown);
}
