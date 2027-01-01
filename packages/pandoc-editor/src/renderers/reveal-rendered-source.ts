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
import { isOnScrollbar } from "../util/scrollbar-press";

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
 * A press on the scroll bar of a widget that is wider than the text scrolls it.
 */
export function placeCursorInRenderedSource(
  view: EditorView,
  event: MouseEvent,
  from: number,
  to: number,
): void {
  if (isOnScrollbar(event)) {
    return;
  }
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
 * A line that holds only a mark takes no caret either: a letter there would break
 * the fence, the environment or the display formula that it belongs to.
 */
function contentOf(state: EditorState, from: number, to: number): [number, number] {
  let node = syntaxTree(state).resolveInner(from, 1);
  while (node.to < to && node.parent !== null) {
    node = node.parent;
  }
  const { firstChild, lastChild } = node;
  const isMark = (name: string): boolean => name.endsWith("Mark");
  const openedBy =
    firstChild !== null && firstChild.from === from && isMark(firstChild.name)
      ? firstChild.to
      : from + 1;
  const closedBy =
    lastChild !== null && lastChild.to === to && isMark(lastChild.name) ? lastChild.from : to - 1;

  const firstLine = state.doc.lineAt(from);
  const lastLine = state.doc.lineAt(to);
  // The first line of a block holds its mark and its attributes.
  const isBlock = node.name === "FencedCode" || node.name === "RawBlock";
  const opensAlone = isBlock || state.sliceDoc(openedBy, firstLine.to).trim() === "";
  const closesAlone = isBlock || /^[\s>]*$/.test(state.sliceDoc(lastLine.from, closedBy));
  if (lastLine.number - firstLine.number >= 2 && (opensAlone || closesAlone)) {
    const second = state.doc.line(firstLine.number + 1);
    const prefix = /^[\s>]*/.exec(second.text)?.[0].length ?? 0;
    const start = opensAlone ? second.from + prefix : openedBy;
    const end = closesAlone ? state.doc.line(lastLine.number - 1).to : closedBy;
    return [start, Math.max(start, end)];
  }
  return openedBy <= closedBy ? [openedBy, closedBy] : [to, to];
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
