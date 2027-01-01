/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        requestRenderedCitation, citationsOf,
 *                  withLabels
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The rendered citations of a window: each answer of the
 *                  citation provider, kept until its database changes.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import {
  CITEPROC_MAIN_DB,
  type CitationDatabase,
} from "@dzack/pandoc-editor/references/citation-database";

const CITATION_RENDER_CACHE_LIMIT = 256;
const citationRenderCache = new Map<string, Promise<string | undefined>>();
let stopCitationCacheListener: (() => void) | undefined;
// Counts the changes of the citation database. A citation that an editor drew
// at an earlier count shows data that the database no longer has.
let citationDataRevision = 0;

/** The count of the changes of the citation database that this window heard of. */
export function currentCitationDataRevision(): number {
  return citationDataRevision;
}

/** The cite items and the form of one citation, as the citation provider reads them. */
export interface CitationRequest {
  items: CiteItem[];
  composite: boolean;
}

function citationCacheKey(library: CitationDatabase, citation: CitationRequest): string {
  return JSON.stringify([library, citation.composite, citation.items]);
}

/**
 * Calls the listener when the items of a citation database or the style
 * changed: no earlier answer of the citation engine stands. A service process
 * that replaced another one has read them again. Returns the removal of the
 * listener.
 */
export function onCitationDataChange(listener: () => void): () => void {
  return workspaceService.onChange(["citeproc-database-updated"], listener);
}

function ensureCitationCacheInvalidation(): void {
  if (stopCitationCacheListener !== undefined) {
    return;
  }
  stopCitationCacheListener = onCitationDataChange(citationDatabaseChanged);
}

/** The citation database has other data: no earlier answer of the provider stands. */
export function citationDatabaseChanged(): void {
  citationRenderCache.clear();
  citationDataRevision++;
}

/**
 * Asks the citation provider for the rendered form of a citation. Equal
 * requests share one answer until the citation database changes.
 */
export function requestRenderedCitation(
  library: CitationDatabase,
  citation: CitationRequest,
): Promise<string | undefined> {
  ensureCitationCacheInvalidation();
  const key = citationCacheKey(library, citation);
  const cached = citationRenderCache.get(key);
  if (cached !== undefined) {
    citationRenderCache.delete(key);
    citationRenderCache.set(key, cached);
    return cached;
  }

  const pending = workspaceService.invoke("citeproc-provider", {
    command: "get-citation",
    payload: {
      database: library,
      citations: citation.items,
      composite: citation.composite,
    },
  });
  citationRenderCache.set(key, pending);
  if (citationRenderCache.size > CITATION_RENDER_CACHE_LIMIT) {
    const oldest = citationRenderCache.keys().next().value;
    if (oldest !== undefined) {
      citationRenderCache.delete(oldest);
    }
  }
  void pending.catch(() => {
    if (citationRenderCache.get(key) === pending) {
      citationRenderCache.delete(key);
    }
  });
  return pending;
}

export function __resetCitationRenderMemoForTests(): void {
  citationRenderCache.clear();
  stopCitationCacheListener?.();
  stopCitationCacheListener = undefined;
}

/** What renders a citation as its document has it. */
export interface CitationSource {
  /** The bibliography setting of the document; "" names the main database. */
  library: CitationDatabase;
  /**
   * The alphabetic labels of the works that it cites, by the cited key.
   * Undefined until the first ones are there.
   */
  labels: ReadonlyMap<string, string> | undefined;
}

/** The items, each with the label that its document gives the work. */
export function withLabels<Item extends Pick<CiteItem, "id">>(
  items: readonly Item[],
  labels: ReadonlyMap<string, string> | undefined,
): Array<Item & Pick<CiteItem, "workLabel">> {
  return items.map((item) => {
    const workLabel = labels?.get(item.id);
    return workLabel === undefined ? item : { ...item, workLabel };
  });
}

/**
 * The renderer of the citations of a document for `md2html`. A citation shows
 * its source until the document has its first labels.
 */
export function citationsOf({
  library,
  labels,
}: CitationSource): (items: CiteItem[], composite: boolean) => Promise<string | undefined> {
  const database = library === "" ? CITEPROC_MAIN_DB : library;
  return async (items, composite) =>
    labels &&
    (await requestRenderedCitation(database, { items: withLabels(items, labels), composite }));
}
