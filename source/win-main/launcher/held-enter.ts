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
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { holdKeys, waitForWindow } from "@common/util/type-ahead";
import { watch } from "vue";

/**
 * Holds Enter while no row answers the typed text yet. Escape gives the held
 * Enter up. An author who sees a row runs it at once. An Enter that came before
 * any row means the best match, which only the last answer knows.
 *
 * @param   {object}    answer     `nothingShown`: whether no row answers the text yet;
 *                                 `answering`: whether the last answer is on its way
 * @param   {Function}  query      The typed text; a change of it drops a held Enter
 * @param   {Function}  runFirst   Runs the first row of the answer
 *
 * @return  {Function}             The listener of Enter, before the listener of the list
 */
export function useHeldEnter(
  { nothingShown, answering }: { nothingShown: () => boolean; answering: () => boolean },
  query: () => string,
  runFirst: () => void,
): (event: KeyboardEvent) => void {
  return (event) => {
    if (!nothingShown() || event.isComposing) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const typed = query();
    holdKeys(async () => {
      await waitForWindow((done, signal) => {
        const stop = watch(answering, (now) => {
          if (!now) {
            done();
          }
        });
        signal.addEventListener("abort", stop);
      });
      if (!answering() && query() === typed) {
        runFirst();
      }
    }).catch((err) => reportError(err));
  };
}
