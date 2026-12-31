/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        usedSortText, isUsed
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The order of completions of which the document already uses
 *                  some: those come first, the most used one at the top.
 *
 * END HEADER
 */

import type { CompletionItem } from "vscode-languageserver-protocol";

/**
 * The `sortText` of a completion that the document uses `count` times. It is
 * absent for one that the document does not use, which sorts by its label: the
 * number, which starts with a zero, sorts before the labels.
 */
export function usedSortText(label: string, count: number | undefined): string | undefined {
  return count === undefined ? undefined : `${String(1e6 - count).padStart(7, "0")} ${label}`;
}

/** Whether the document uses what a completion of `usedSortText` inserts. */
export function isUsed({ sortText }: CompletionItem): boolean {
  return sortText !== undefined;
}
