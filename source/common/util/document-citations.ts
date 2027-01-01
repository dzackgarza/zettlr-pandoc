/**
 * What renders the citations of a document, for a window: the workspace
 * service owns the answer (`DocumentBibliographies`, #198), from the unsaved
 * text of an open document or its file. The main process passes the question
 * on, because it alone knows each unsaved text.
 */

import type { CitationSource } from "./rendered-citations";

/**
 * The requests that run, by document path. The Annotations view draws each
 * card of a document at the same time; they share one request. A settled
 * request leaves the map, so the next call reads the current answer.
 */
const running = new Map<string, Promise<CitationSource>>();

export async function documentCitations(documentPath: string): Promise<CitationSource> {
  const pending = running.get(documentPath);
  if (pending !== undefined) {
    return await pending;
  }
  const request = askCitations(documentPath).finally(() => running.delete(documentPath));
  running.set(documentPath, request);
  return await request;
}

async function askCitations(documentPath: string): Promise<CitationSource> {
  const { database, labelSuffixes } = await window.ipc.invoke("application", {
    command: "get-document-citations",
    payload: documentPath,
  });
  return { library: database, labelSuffixes: new Map(labelSuffixes) };
}
