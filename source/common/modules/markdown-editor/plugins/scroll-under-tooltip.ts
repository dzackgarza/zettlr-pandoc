/**
 * The wheel over a tooltip scrolls the document, unless the tooltip scrolls
 * (#295).
 *
 * A browser hands a wheel that an element cannot use to the element that scrolls
 * it (scroll chaining, https://drafts.csswg.org/css-overscroll-1/). CodeMirror
 * draws its tooltips beside its scrolled element, so the chain ends at them.
 * This gives a tooltip the document as the next element of its chain. A list or
 * a message that scrolls keeps the wheel at its end too, as in VS Code
 * (`consumeMouseWheelIfScrollbarIsNeeded`).
 */

import { type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";

function scrollsItself(element: Element, { deltaX, deltaY }: WheelEvent): boolean {
  const { overflowX, overflowY } = getComputedStyle(element);
  const scrolls = /auto|scroll/u;
  return (
    (deltaX !== 0 && scrolls.test(overflowX) && element.scrollWidth > element.clientWidth) ||
    (deltaY !== 0 && scrolls.test(overflowY) && element.scrollHeight > element.clientHeight)
  );
}

function scrollUnderTooltip({ scrollDOM }: EditorView, event: WheelEvent): void {
  const { target, ctrlKey, defaultPrevented } = event;
  const tooltip = target instanceof Element ? target.closest(".cm-tooltip") : null;
  if (tooltip === null || ctrlKey || defaultPrevented) {
    return;
  }
  for (let node = target as Element | null; node !== null; node = node.parentElement) {
    if (scrollsItself(node, event)) {
      return;
    }
    if (node === tooltip) {
      break;
    }
  }
  event.preventDefault();
  scrollDOM.scrollBy({ left: event.deltaX, top: event.deltaY });
}

export const wheelOverTooltips: Extension = ViewPlugin.define((view) => {
  const onWheel = (event: WheelEvent): void => {
    scrollUnderTooltip(view, event);
  };
  view.dom.addEventListener("wheel", onWheel, { passive: false });
  return {
    destroy: () => {
      view.dom.removeEventListener("wheel", onWheel);
    },
  };
});
