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

/** Whether a text has the characters of a query in their order, whatever its capitals. */
function hasInOrder(text: string, query: string): boolean {
  let from = 0;
  for (const character of query) {
    from = text.indexOf(character, from) + 1;
    if (from === 0) {
      return false;
    }
  }
  return true;
}

function isAscii(text: string): boolean {
  return /^\p{ASCII}*$/u.test(text);
}

/**
 * Prepares a list for the queries of an author, where most items need no
 * score. To find whether a text matches costs a small part of its score, as
 * in fzf itself and in Visual Studio Code.
 *
 * @param   {readonly T[]}  items   The list
 * @param   {Function}      textOf  The text of an item that a query matches
 *
 * @return  {Function}              Gives the items that `fuzzySearch` finds, in no order
 */
export function fuzzyMatches<T>(
  items: readonly T[],
  textOf: (item: T) => string,
): (query: string) => Set<T> {
  const texts = items.map((item) => ({ item, text: textOf(item) }));
  // fzf knows which letter an accented one stands for.
  const { ascii = [], other = [] } = Object.groupBy(texts, ({ text }) =>
    isAscii(text) ? "ascii" : "other",
  );
  const lowered = ascii.map(({ item, text }) => ({ item, text: text.toLowerCase() }));
  const findOther = fuzzySearch(other, ({ text }) => text, "as-given");
  return (query) => {
    const sought = query.toLowerCase();
    const found = isAscii(query)
      ? lowered.filter(({ text }) => hasInOrder(text, sought))
      : fuzzySearch(ascii, ({ text }) => text, "as-given")(query).map(({ item }) => item);
    return new Set([...found, ...findOther(query).map(({ item }) => item)].map(({ item }) => item));
  };
}

/** The text without capitals and accents, as fzf compares it. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Prepares long texts for the queries of an author. A text matches when it
 * contains the query, whatever capitals and accents it has. Its score is that
 * of a text in `fuzzySearch` which is the query and nothing else.
 *
 * @param   {readonly T[]}  items   The list
 * @param   {Function}      textOf  The text of an item
 *
 * @return  {Function}              Gives the items that contain a query, in their order
 */
export function containingSearch<T>(
  items: readonly T[],
  textOf: (item: T) => string,
): (query: string) => Array<FuzzyMatch<T>> {
  const texts = items.map((item) => ({ item, text: plain(textOf(item)) }));
  return (query) => {
    const [{ score }] = fuzzySearch([query], (text) => text)(query);
    const sought = plain(query);
    return texts.filter(({ text }) => text.includes(sought)).map(({ item }) => ({ item, score }));
  };
}
