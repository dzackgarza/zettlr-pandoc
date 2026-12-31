/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Fuzzy search
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one fuzzy matcher of the launcher and of every other
 *                  list that an author narrows by typing: fzf, which finds a
 *                  text whatever capitals were typed, as the command bar and
 *                  Quick Open of Kate do. By itself fzf takes a typed capital
 *                  to mean that the text must have it too, and the item named
 *                  "Fold all" is then gone for "Fold All".
 *
 * END HEADER
 */

// NOTE: fzf is ESM-only; this must remain a real ESM import. A require()
// call resolves to an empty object at runtime.
import { byLengthAsc, Fzf } from "fzf";

/** An item that a query matches. */
export interface FuzzyMatch<T> {
  item: T;
  score: number;
}

/**
 * How the matches are ordered: the best first, and of two equal ones the
 * earlier item or the one with the shorter text; or as the items are.
 */
export type FuzzyOrder = "best-first" | "best-then-shortest-first" | "as-given";

/**
 * Prepares a list for the queries of an author.
 *
 * @param   {readonly T[]}  items   The list
 * @param   {Function}      textOf  The text of an item that a query matches
 * @param   {FuzzyOrder}    order   The order of the matches
 *
 * @return  {Function}              Gives the items that a query matches
 */
export function fuzzySearch<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  order: FuzzyOrder = "best-first",
): (query: string) => Array<FuzzyMatch<T>> {
  const fzf = new Fzf(
    items.map((item) => ({ item, text: textOf(item) })),
    {
      selector: ({ text }) => text,
      casing: "case-insensitive",
      ...(order === "as-given" ? { sort: false } : {}),
      ...(order === "best-then-shortest-first" ? { tiebreakers: [byLengthAsc] } : {}),
    },
  );
  return (query) => fzf.find(query).map(({ item: { item }, score }) => ({ item, score }));
}
