/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace reference definition search
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The pure ranking core behind Mod-P workspace definition
 *                  search (issue #1 Phase 3).
 *
 *                  CONTRACT (locked by test/reference-fzf-search.spec.ts and
 *                  test/reference-search-project-ranking.spec.ts):
 *
 *                  - Ranking is backed by the browser-safe `fzf` npm package
 *                    (import { Fzf } from 'fzf') — no shell fzf process and
 *                    no bespoke fuzzy matcher.
 *                  - The search haystack of a definition is its authored key
 *                    (e.g. 'lem:kodaira:embedding').
 *                  - The empty query reaches every workspace definition,
 *                    including duplicate definitions of the same key.
 *                  - Non-matching definitions are excluded; matching
 *                    definitions are ordered by descending fzf score, so
 *                    consecutive-substring matches rank above scattered
 *                    fuzzy matches.
 *                  - Definitions of the current Project (their status is
 *                    same-file or in-active-project) rank before every
 *                    other definition, while the fzf score order is
 *                    preserved WITHIN each group (review A3, US-16). The
 *                    grouping never gates: the match set is the same.
 *
 * END HEADER
 */

import type { ListedDefinition } from "@common/language-server/document-references";
// NOTE: fzf is ESM-only; this must remain a real ESM import. A require()
// call resolves to an empty object at runtime.
import { Fzf } from "fzf";

/** Whether a definition is in the file or the Project that the search is for. */
export function isCurrentProjectDefinition({ projectStatus }: ListedDefinition): boolean {
  return projectStatus === "same-file" || projectStatus === "in-active-project";
}

/**
 * The definitions that match a fuzzy query, the ones of the current Project
 * first and each group in the order of the fzf score. The empty query matches
 * each definition and keeps their order.
 *
 * @param   {ListedDefinition[]}  definitions  Each definition of the workspaces
 * @param   {string}              query        The typed query
 * @param   {Function}            searchText   The text that the query matches, the key by default
 *
 * @return  {ListedDefinition[]}               The ranked matches
 */
export function searchWorkspaceDefinitions(
  definitions: ListedDefinition[],
  query: string,
  searchText: (listed: ListedDefinition) => string = ({ definition }) => definition.key,
): ListedDefinition[] {
  const matches =
    query === ""
      ? definitions
      : new Fzf(definitions, { selector: searchText }).find(query).map(({ item }) => item);
  return [
    ...matches.filter((listed) => isCurrentProjectDefinition(listed)),
    ...matches.filter((listed) => !isCurrentProjectDefinition(listed)),
  ];
}
