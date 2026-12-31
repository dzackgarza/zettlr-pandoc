/**
 * The wheel over a tooltip scrolls the document, unless the tooltip scrolls
 * (#295).
 *
 * A browser hands a wheel that an element cannot use to the element that scrolls
 * it (scroll chaining, https://drafts.csswg.org/css-overscroll-1/). CodeMirror
 * draws its tooltips beside its scrolled element, so the chain ends at them.
 * This gives a tooltip the document as the next element of its chain.
 */

import { type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";

function canScroll(element: Element, { deltaX, deltaY }: WheelEvent): boolean {
  const { overflowX, overflowY } = getComputedStyle(element);
  const hasRoom = (overflow: string, delta: number, before: number, room: number): boolean =>
    /auto|scroll/u.test(overflow) && (delta < 0 ? before > 0 : delta > 0 && before + 1 < room);
  return (
    hasRoom(overflowX, deltaX, element.scrollLeft, element.scrollWidth - element.clientWidth) ||
    hasRoom(overflowY, deltaY, element.scrollTop, element.scrollHeight - element.clientHeight)
  );
}

function scrollUnderTooltip({ scrollDOM }: EditorView, event: WheelEvent): void {
  const { target, ctrlKey, defaultPrevented } = event;
  const tooltip = target instanceof Element ? target.closest(".cm-tooltip") : null;
  if (tooltip === null || ctrlKey || defaultPrevented) {
    return;
  }
  for (let node = target as Element | null; node !== null; node = node.parentElement) {
    if (canScroll(node, event)) {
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
