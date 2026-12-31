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
 *                  Open in Visual Studio Code does.
 *
 * END HEADER
 */

import { watch } from "vue";

/**
 * Holds Enter while the rows do not answer the typed text yet.
 *
 * @param   {Function}  answering  Whether the answer is on its way
 * @param   {Function}  query      The typed text; a change of it drops a held Enter
 * @param   {Function}  runFirst   Runs the first row of the answer
 *
 * @return  {Function}             The listener of Enter, before the listener of the list
 */
export function useHeldEnter(
  answering: () => boolean,
  query: () => string,
  runFirst: () => void,
): (event: KeyboardEvent) => void {
  let held = false;
  watch(query, () => {
    held = false;
  });
  watch(answering, (now) => {
    if (!now && held) {
      held = false;
      runFirst();
    }
  });
  return (event) => {
    if (answering() && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      held = true;
    }
  };
}
