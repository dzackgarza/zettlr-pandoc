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

import { EditorSelection } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { foldedRanges } from "@dzack/pandoc-editor/language";
import { drawnTableAt } from "../table-editor/widget";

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
    const { doc, selection } = view.state;
    const { main, ranges } = selection;
    const step = forward ? 1 : -1;
    const line = doc.lineAt(main.head);
    const next = line.number + step;
    if (ranges.length > 1 || (!extend && !main.empty) || next < 1 || next > doc.lines) {
      return false;
    }
    const moved = view.moveVertically(main, forward);
    if ((doc.lineAt(moved.head).number - next) * step <= 0) {
      return false; // It goes to that line, or to another row of this one.
    }

    const { from, length } = doc.line(next);
    let folded = false;
    foldedRanges(view.state).between(from, from, () => {
      folded = true;
      return false;
    });
    if (folded || drawnTableAt(view.state, from) !== null) {
      return false; // The commands of a table take the caret into its cells.
    }

    // The line is not drawn yet, so its characters have no place: CodeMirror
    // takes the usual width of a character then (`moveVertically`).
    const { goalColumn } = moved;
    const column = Math.round((goalColumn ?? 0) / view.defaultCharacterWidth);
    const head = from + Math.min(column, length);
    view.dispatch({
      selection: extend
        ? EditorSelection.range(main.anchor, head, goalColumn)
        : EditorSelection.cursor(head, 1, undefined, goalColumn),
      scrollIntoView: true,
      userEvent: "select",
    });
    return true;
  };
}
