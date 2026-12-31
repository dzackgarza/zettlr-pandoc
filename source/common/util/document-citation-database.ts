/**
 * The citation database of a document, for a window: the workspace
 * service owns the answer (`documentBibliography`, #198), from the unsaved
 * text of an open document or its file. The main process passes the question
 * on, because it alone knows each unsaved text.
 */

import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";

/**
 * The requests that run, by document path. The Annotations view draws each
 * card of a document at the same time; they share one request. A settled
 * request leaves the map, so the next call reads the current answer.
 */
const running = new Map<string, Promise<CitationDatabase>>();

export async function documentCitationDatabase(documentPath: string): Promise<CitationDatabase> {
  const pending = running.get(documentPath);
  if (pending !== undefined) {
    return await pending;
  }
  const request: Promise<CitationDatabase> = window.ipc
    .invoke("application", { command: "get-document-bibliography", payload: documentPath })
    .finally(() => running.delete(documentPath));
  running.set(documentPath, request);
  return await request;
}
