/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Held Enter key
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A view of the launcher takes keys before its rows are
 *                  there. Enter then runs the first row of the answer to the
 *                  typed text, and not a row of an earlier text, as Quick
 *                  Open in Visual Studio Code does. The keys after Enter wait
 *                  with it: they are for the document that the row opens.
 *                  A row that is there is run, also while files of the
 *                  workspace are still being read.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { holdKeys, waitForWindow } from "@common/util/type-ahead";
import { watch } from "vue";

/** What a list shows for the typed text. */
export interface ListState {
  /** Whether the service did not answer the typed text yet. */
  answering: () => boolean;
  /** Whether files are still being read, so that the rows can lack some. */
  reading: () => boolean;
  /** Whether the list has a row. */
  hasRows: () => boolean;
}

/** Waits inside `holdKeys` for a state. False when the author gave the wait up. */
async function reached(state: () => boolean): Promise<boolean> {
  if (!state()) {
    await waitForWindow((done, signal) => {
      const stop = watch(state, (now) => {
        if (now) {
          done();
        }
      });
      signal.addEventListener("abort", stop);
    });
  }
  return state();
}

/**
 * Holds Enter while no row answers the typed text yet. Escape gives the held
 * Enter up. An author who sees a row runs it at once. An Enter on a list
 * without any row means the best match, and while files are being read the
 * first one that is found need not be it: only the last answer knows.
 *
 * @param   {ListState}  list      What the list shows
 * @param   {Function}   query     The typed text; a change of it drops a held Enter
 * @param   {Function}   runFirst  Runs the first row of the answer
 *
 * @return  {Function}             The listener of Enter, before the listener of the list
 */
export function useHeldEnter(
  { answering, reading, hasRows }: ListState,
  query: () => string,
  runFirst: () => void,
): (event: KeyboardEvent) => void {
  return (event) => {
    if (event.isComposing || !(answering() || (reading() && !hasRows()))) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const typed = query();
    holdKeys(async () => {
      const answered =
        (await reached(() => !answering())) && (hasRows() || (await reached(() => !reading())));
      if (answered && query() === typed) {
        runFirst();
      }
    }).catch((err) => reportError(err));
  };
}
