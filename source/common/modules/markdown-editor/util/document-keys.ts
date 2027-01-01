/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Keys of the document
 * CVM-Role:        Utility
 * License:         GNU GPL v3
 *
 * Description:     An input mode with commands, such as Vim, has one state for
 *                  the whole document (#315). A table and the editors of its
 *                  cells ask that mode here whose keys the next ones are, so
 *                  that a command means the same in a cell as beside the table.
 *                  The undo history asks it where a step ends.
 *
 * END HEADER
 */

import { type EditorState, Facet } from "@codemirror/state";

export interface DocumentKeys {
  /** Whether keys are commands on the text of the document, not text. */
  areCommands: () => boolean;
  /** Whether a command changes the document or its selection at this moment. */
  commandRuns: () => boolean;
  /**
   * Offers the mode a key that was pressed in the editor of a cell.
   *
   * @return  {boolean}  Whether the mode took the key
   */
  press: (event: KeyboardEvent) => boolean;
}

/** The input mode of a document, if it has one with commands. */
export const documentKeys = Facet.define<DocumentKeys, DocumentKeys | undefined>({
  combine: (modes) => modes[0],
});

/** Whether the keys of the document are commands now. */
export function keysAreCommands(state: EditorState): boolean {
  return state.facet(documentKeys)?.areCommands() === true;
}

/** Whether a command of the document runs now. */
export function commandRuns(state: EditorState): boolean {
  return state.facet(documentKeys)?.commandRuns() === true;
}
