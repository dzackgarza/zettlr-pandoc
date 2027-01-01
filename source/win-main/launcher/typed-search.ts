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
 *                  rows that it shows. No letter waits for an answer. Until
 *                  the one to the present text comes, a list shows the rows of
 *                  the last answer that match this text, and no other row.
 *
 *                  While files of the workspace are still being read, the
 *                  service sends what it has found so far. Such a part can
 *                  lack rows, so a list does not say that nothing matches
 *                  before it has the whole answer.
 *
 * END HEADER
 */

import { type ComputedRef, computed, type ShallowRef, shallowRef, watch } from "vue";

/** How many rows such a list shows; the next letter finds the others. */
export const ROWS_SHOWN = 100;

export interface TypedAnswer<T> {
  typed: string;
  found: T;
  /** Whether files are still being read, in which more can be found. */
  reading: boolean;
}

/**
 * Asks for the answer to each text that an author types.
 *
 * @param   {Function}  typed   The present text; undefined while the list is not open
 * @param   {Function}  ask     Asks the service. The signal aborts when the text changes,
 *                              and `onPart` takes what is found while files are read
 * @param   {Function}  failed  Runs before the failure of the present question surfaces
 *
 * @return  {object}            The last answer, whether the present text has none yet, and
 *                              whether files are still being read for the one that it has
 */
export function useTypedSearch<T>(
  typed: () => string | undefined,
  ask: (typed: string, signal: AbortSignal, onPart: (found: T) => void) => Promise<T>,
  failed: () => void,
): {
  answer: Readonly<ShallowRef<TypedAnswer<T> | undefined>>;
  answering: ComputedRef<boolean>;
  reading: ComputedRef<boolean>;
} {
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
      const take = (found: T, reading: boolean): void => {
        if (!changed.signal.aborted) {
          answer.value = { typed: text, found, reading };
        }
      };
      try {
        const found = await ask(text, changed.signal, (part) => {
          take(part, true);
        });
        take(found, false);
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
  const answering = computed(() => {
    const text = typed();
    return text !== undefined && text !== answer.value?.typed;
  });
  return {
    answer,
    answering,
    reading: computed(() => !answering.value && answer.value?.reading === true),
  };
}
