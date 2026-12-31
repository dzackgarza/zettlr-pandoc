/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useTypedSearch
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A list of the launcher whose rows the workspace service
 *                  finds. The service holds what a list searches: a workspace
 *                  has thousands of files and references, and a window that
 *                  fetched, ranked and drew them all would take no key in the
 *                  meantime. So the window sends the typed text and gets the
 *                  rows that it shows. No letter waits for an answer, and the
 *                  last answer stays until the one to the present text comes.
 *
 * END HEADER
 */

import { type ComputedRef, computed, type ShallowRef, shallowRef, watch } from "vue";

/** How many rows such a list shows; the next letter finds the others. */
export const ROWS_SHOWN = 100;

export interface TypedAnswer<T> {
  typed: string;
  found: T;
}

/**
 * Asks for the answer to each text that an author types.
 *
 * @param   {Function}  typed   The present text; undefined while the list is not open
 * @param   {Function}  ask     Asks the service. The signal aborts when the text changes
 * @param   {Function}  failed  Runs before the failure of the present question surfaces
 *
 * @return  {object}            The last answer, and whether the present text has none yet
 */
export function useTypedSearch<T>(
  typed: () => string | undefined,
  ask: (typed: string, signal: AbortSignal) => Promise<T>,
  failed: () => void,
): { answer: Readonly<ShallowRef<TypedAnswer<T> | undefined>>; answering: ComputedRef<boolean> } {
  const answer = shallowRef<TypedAnswer<T>>();
  watch(
    typed,
    async (text, _before, onCleanup) => {
      if (text === undefined) {
        answer.value = undefined;
        return;
      }
      const changed = new AbortController();
      onCleanup(() => {
        changed.abort();
      });
      try {
        const found = await ask(text, changed.signal);
        if (!changed.signal.aborted) {
          answer.value = { typed: text, found };
        }
      } catch (failure) {
        if (changed.signal.aborted) {
          return;
        }
        failed();
        throw failure;
      }
    },
    { immediate: true },
  );
  return {
    answer,
    answering: computed(() => {
      const text = typed();
      return text !== undefined && text !== answer.value?.typed;
    }),
  };
}
