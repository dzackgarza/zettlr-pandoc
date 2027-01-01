/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Highlighted row
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Which row of a launcher list is highlighted when its rows
 *                  change. A new text highlights the best match, so that Enter
 *                  runs it. Rows that come later to the same text leave the
 *                  highlight on the row that the author chose.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { nextTick, type Ref, ref, watch } from "vue";

/**
 * @param   {Ref}       combobox  The combobox of reka-ui that holds the rows
 * @param   {Function}  query     The typed text
 * @param   {Function}  keys      The values of the rows, in their order
 */
export function useRowHighlight(
  combobox: Ref<{ highlightFirstItem: () => void } | null>,
  query: () => string,
  keys: () => readonly string[],
): {
  /** The value of the highlighted row, which the list keeps up to date; "" for none. */
  highlightedKey: Ref<string>;
  /** The listener of each key, before the one of the list. */
  noteMove: (event: KeyboardEvent) => void;
  highlightFirstRow: () => void;
} {
  const highlightedKey = ref("");
  /** Whether the author moved the highlight since the last change of the text. */
  let moved = false;

  /**
   * reka-ui's listbox clears its highlight on pointerleave, and Chromium fires
   * pointerleave when a shrinking list moves out from under a resting pointer.
   * So a view calls this there too.
   */
  function highlightFirstRow(): void {
    nextTick()
      .then(() => {
        combobox.value?.highlightFirstItem();
      })
      .catch((err) => reportError("[Launcher] Could not highlight the first row", err));
  }

  watch(query, () => {
    moved = false;
  });
  watch(
    keys,
    (present) => {
      if (!moved || !present.includes(highlightedKey.value)) {
        highlightFirstRow();
      }
    },
    { immediate: true },
  );

  return {
    highlightedKey,
    noteMove: (event) => {
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key)) {
        moved = true;
      }
    },
    highlightFirstRow,
  };
}
