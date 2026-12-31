/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TaskRenderer
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This renderer displays task lists
 *
 * END HEADER
 */

import { type EditorState } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import { type SyntaxNodeRef } from "@lezer/common";
import { renderInlineWidgets } from "./base-renderer";
import clickToEdit from "./click-to-edit";

class TaskWidget extends WidgetType {
  constructor(readonly isChecked: boolean) {
    super();
  }

  eq(other: TaskWidget): boolean {
    return other.isChecked === this.isChecked;
  }

  toDOM(view: EditorView): HTMLElement {
    const elem = document.createElement("input");
    elem.setAttribute("type", "checkbox");
    elem.checked = this.isChecked;
    // A Shift-click extends the selection over the task marker (#181), on its
    // mousedown (`clickToEdit`), and does not toggle the task.
    elem.addEventListener("mousedown", (event) => {
      if (event.shiftKey) {
        clickToEdit(view)(event);
      }
    });
    elem.addEventListener("click", (event) => {
      if (event.shiftKey) {
        event.preventDefault();
        return;
      }
      const insert = this.isChecked ? "[ ]" : "[x]";
      // The box stays while the author writes above it, so the view says where
      // its marker is now. Each marker has the length of its replacement.
      const from = view.posAtDOM(elem);
      view.dispatch({ changes: [{ from, to: from + insert.length, insert }] });
      view.contentDOM.focus();
    });
    return elem;
  }

  ignoreEvent(event: Event): boolean {
    return event instanceof MouseEvent && event.type === "mousedown"; // Allows clicking on the checkbox without checklist toggling
  }
}

function shouldHandleNode(node: SyntaxNodeRef): boolean {
  return node.type.name === "TaskMarker";
}

function createWidget(state: EditorState, node: SyntaxNodeRef): TaskWidget | undefined {
  const task = state.sliceDoc(node.from, node.to); // Will be either [ ] or [x]
  const isChecked = task !== "[ ]";

  return new TaskWidget(isChecked);
}

export const renderTasks = renderInlineWidgets(["TaskMarker"], shouldHandleNode, createWidget);
