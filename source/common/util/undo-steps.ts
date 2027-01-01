/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        How many undo steps an editor keeps
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The number of steps in the undo history of each editor, for
 *                  the editor, and for the main process, which holds what the
 *                  text of a shared step does not say (`SharedStep`).
 *
 * END HEADER
 */

/** The steps that an editor keeps: the default of Vim's `undolevels`. */
export const UNDO_STEPS = 1000;

/** CodeMirror drops the oldest steps in groups, so a history can hold this many more. */
const DROPPED_TOGETHER = 21;

/**
 * Records a shared step that an author or another program just made, and drops
 * the records that no history can reach any more. Each shared step is a step
 * of each history, so the steps that so many newer ones follow are gone there.
 */
export function recordUndoStep<T>(records: Map<string, T>, id: string, record: T): void {
  records.set(id, record);
  for (const oldest of records.keys()) {
    if (records.size <= UNDO_STEPS + DROPPED_TOGETHER) {
      return;
    }
    records.delete(oldest);
  }
}
