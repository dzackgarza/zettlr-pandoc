/**
 * The width of the editor for its style sheets, as the custom property
 * `--editor-width`.
 *
 * VS Code computes the layout of its editor from the size of the container
 * once, when that size changes. A CSS size container would ask the browser for
 * it at each layout: with a container around the text, each letter lays the
 * text out and then goes through the styles of all of it.
 */

import { type EditorView, ViewPlugin } from "@codemirror/view";

export const editorWidth = ViewPlugin.define((view: EditorView) => {
  const set = (width: number): void => {
    view.dom.style.setProperty("--editor-width", `${width}px`);
  };
  set(view.dom.clientWidth);
  // The observer runs between the layout and the paint of the same frame.
  const observer = new ResizeObserver(([entry]) => set(entry.contentRect.width));
  observer.observe(view.dom);
  return { destroy: () => observer.disconnect() };
});
