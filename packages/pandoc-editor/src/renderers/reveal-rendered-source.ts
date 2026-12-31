/**
 * Shared edit-first activation for rendered Markdown surfaces.
 *
 * The invariant is that the intended document position/range is resolved while
 * the rendered DOM still exists. The pointer event is then consumed before the
 * selection update changes decorations and therefore changes layout.
 *
 * A click puts a caret into the source, as CodeMirror does for a click in text:
 * the next key adds a character and replaces nothing (#276). A Shift-click extends
 * the selection, as it does in text: the anchor stays, and the head goes to the
 * clicked source (#181).
 */

import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { syntaxTree } from "../language";

function consumePointerEvent(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/** Puts the caret at a position whose source the rendered surface hides. */
export function placeCursorAt(view: EditorView, event: MouseEvent, position: number): void {
  consumePointerEvent(event);
  view.focus();
  view.dispatch({ selection: extendedOr(view, event, position, position), scrollIntoView: true });
}

/**
 * Shows the source `from`–`to` of the clicked widget and puts the caret into
 * it: at the character that is now at the clicked point, or at the closest one.
 */
export function placeCursorInRenderedSource(
  view: EditorView,
  event: MouseEvent,
  from: number,
  to: number,
): void {
  consumePointerEvent(event);
  view.focus();
  // The selection of the source draws it, and the click then finds its text.
  view.dispatch({ selection: extendedOr(view, event, from, to), scrollIntoView: event.shiftKey });
  if (!event.shiftKey) {
    const [start, end] = contentOf(view.state, from, to);
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
    view.dispatch({
      selection: { anchor: Math.min(Math.max(position, start), end) },
      scrollIntoView: true,
    });
  }
}

/**
 * The text between the marks of a construct, such as the dollar signs of a
 * formula. A caret outside of the marks edits the text beside the construct.
 * A block has its text on the lines between its first and its last line, which
 * hold the marks: a letter there would break the fence or the environment.
 */
function contentOf(state: EditorState, from: number, to: number): [number, number] {
  let node = syntaxTree(state).resolveInner(from, 1);
  while (node.to < to && node.parent !== null) {
    node = node.parent;
  }
  if (node.name === "FencedCode" || node.name === "RawBlock") {
    const first = state.doc.lineAt(from).number + 1;
    const last = state.doc.lineAt(to).number - 1;
    if (first <= last) {
      const { from: start, text } = state.doc.line(first);
      const prefix = /^[\s>]*/.exec(text)?.[0].length ?? 0;
      return [start + prefix, Math.max(start + prefix, state.doc.line(last).to)];
    }
  }
  const { firstChild, lastChild } = node;
  const isMark = (name: string): boolean => name.endsWith("Mark");
  const start =
    firstChild !== null && firstChild.from === from && isMark(firstChild.name)
      ? firstChild.to
      : from + 1;
  const end =
    lastChild !== null && lastChild.to === to && isMark(lastChild.name) ? lastChild.from : to - 1;
  return start <= end ? [start, end] : [to, to];
}

export function placeCursorFromRenderedPoint(
  view: EditorView,
  event: MouseEvent,
  from: number,
  to: number,
): boolean {
  const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (position === null) {
    return false;
  }
  placeCursorAt(view, event, Math.min(Math.max(position, from), to));
  return true;
}

/**
 * The selection of a click on the source `from`–`to`. A Shift-click keeps the
 * anchor and covers the whole source: the head goes to the end of the source
 * that is farther from the anchor.
 */
function extendedOr(
  view: EditorView,
  event: MouseEvent,
  from: number,
  to: number,
): { anchor: number; head: number } {
  if (!event.shiftKey) {
    return { anchor: from, head: to };
  }
  const { anchor } = view.state.selection.main;
  return { anchor, head: anchor >= to ? from : to };
}
