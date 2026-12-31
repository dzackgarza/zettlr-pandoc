/**
 * A press beside the text of an editor leaves the keyboard in the text (#274).
 *
 * CodeMirror makes its scrolled element focusable, so that a press on a gutter
 * or on the empty margin of the page gives the keyboard to that element, and the
 * next keys are lost. In VS Code (`MouseHandler`) a press on the glyph margin
 * leaves the keyboard where it is, and a press on the empty space beside a line
 * puts the caret into that line.
 */

import { type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";

function pressBeside(view: EditorView, event: MouseEvent): void {
  const { target } = event;
  if (event.defaultPrevented || !(target instanceof Node) || view.contentDOM.contains(target)) {
    return;
  }
  event.preventDefault();
  if (target === view.scrollDOM && event.button === 0) {
    // CodeMirror selects with the coordinates of the press, also when these are
    // beside the text, but listens to its content only.
    view.contentDOM.dispatchEvent(new MouseEvent(event.type, event));
  }
}

export const pressBesideText: Extension = ViewPlugin.define((view) => {
  const onPress = (event: MouseEvent): void => {
    pressBeside(view, event);
  };
  view.scrollDOM.addEventListener("mousedown", onPress);
  return {
    destroy: () => {
      view.scrollDOM.removeEventListener("mousedown", onPress);
    },
  };
});
