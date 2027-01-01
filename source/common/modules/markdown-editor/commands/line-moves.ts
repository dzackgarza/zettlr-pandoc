/**
 * Up and Down over a rendered part of the text (#292).
 *
 * CodeMirror looks for the next line at the height below or above the caret. A
 * rendered formula, figure or fence has one place there for all lines of its
 * source, so Up came to its first line and Down could pass it. In Vim each line
 * of the text is a stop, and a rendered part shows its source as soon as the
 * caret is in it. So the caret goes to the next line of the text here, unless
 * that line is folded: Vim too goes past a closed fold.
 */

import { EditorSelection, type SelectionRange } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { foldedRanges } from "@dzack/pandoc-editor/language";
import { drawnTableAt } from "../table-editor/widget";

/** Whether a position is in a closed fold. */
function isFolded(view: EditorView, pos: number): boolean {
  let folded = false;
  foldedRanges(view.state).between(pos, pos, () => {
    folded = true;
    return false;
  });
  return folded;
}

/**
 * Where a caret goes to reach the next line of the text, if the movement by
 * height passes that line.
 *
 * @param   {EditorView}      view     The view of the document
 * @param   {SelectionRange}  range    The caret or selection, with its column
 * @param   {boolean}         forward  Whether the caret goes down
 *
 * @return  {SelectionRange|undefined}  The caret on that line, or undefined for
 *                                      every other movement
 */
export function caretOnPassedLine(
  view: EditorView,
  range: SelectionRange,
  forward: boolean,
): SelectionRange | undefined {
  const { doc } = view.state;
  const step = forward ? 1 : -1;
  const next = doc.lineAt(range.head).number + step;
  if (next < 1 || next > doc.lines) {
    return undefined;
  }
  const moved = view.moveVertically(range, forward);
  if ((doc.lineAt(moved.head).number - next) * step <= 0) {
    return undefined; // It goes to that line, or to another row of this one.
  }

  const { from, length } = doc.line(next);
  if (isFolded(view, from) || drawnTableAt(view.state, from) !== null) {
    return undefined; // The commands of a table take the caret into its cells.
  }

  // The line is not drawn yet, so its characters have no place: CodeMirror
  // takes the usual width of a character then (`moveVertically`).
  const { goalColumn } = moved;
  const column = Math.round((goalColumn ?? 0) / view.defaultCharacterWidth);
  return EditorSelection.cursor(from + Math.min(column, length), 1, undefined, goalColumn);
}

/**
 * Moves to the next line of the text where the movement by height passes it.
 *
 * @param   {boolean}  forward  Whether the caret goes down
 * @param   {boolean}  extend   Whether the selection grows with it
 *
 * @return  {Command}           The command. It leaves every other movement to
 *                              the next binding of the key.
 */
export function moveToPassedLine(forward: boolean, extend: boolean): Command {
  return (view) => {
    const { main, ranges } = view.state.selection;
    if (ranges.length > 1 || (!extend && !main.empty)) {
      return false;
    }
    const caret = caretOnPassedLine(view, main, forward);
    if (caret === undefined) {
      return false;
    }
    view.dispatch({
      selection: extend ? EditorSelection.range(main.anchor, caret.head, caret.goalColumn) : caret,
      scrollIntoView: true,
      userEvent: "select",
    });
    return true;
  };
}
