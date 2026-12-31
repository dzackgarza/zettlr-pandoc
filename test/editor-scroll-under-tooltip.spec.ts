/**
 * @file The wheel over a tooltip scrolls the document, unless the tooltip scrolls (#295).
 */

import "./provision-renderer-window-seams";
import assert from "node:assert";
import { EditorState } from "@codemirror/state";
import { EditorView, showTooltip } from "@codemirror/view";
import { wheelOverTooltips } from "source/common/modules/markdown-editor/plugins/scroll-under-tooltip";

/** Sends a wheel to the message of a tooltip, and gives how far the document was told to scroll. */
function wheel(list: { style: string; scrollHeight: number }, init: WheelEventInit): number {
  const dom = document.createElement("div");
  dom.innerHTML = `<div style="${list.style}"><p>A message</p></div>`;
  Object.defineProperty(dom.firstElementChild, "scrollHeight", { value: list.scrollHeight });
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: "Text",
      extensions: [wheelOverTooltips, showTooltip.of({ pos: 0, create: () => ({ dom }) })],
    }),
  });
  let scrolled = 0;
  view.scrollDOM.scrollBy = ((by: ScrollToOptions) => {
    scrolled += by.top ?? 0;
  }) as typeof view.scrollDOM.scrollBy;
  const event = new window.WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  dom.querySelector("p")?.dispatchEvent(event);
  view.destroy();
  return scrolled;
}

describe("The wheel over a tooltip", function () {
  it("scrolls the document under a message that does not scroll", function () {
    assert.equal(wheel({ style: "", scrollHeight: 100 }, { deltaY: 120 }), 120);
    assert.equal(wheel({ style: "overflow-y: auto", scrollHeight: 0 }, { deltaY: -120 }), -120);
  });

  it("stays in a list that scrolls, and leaves a zoom alone", function () {
    assert.equal(wheel({ style: "overflow-y: auto", scrollHeight: 100 }, { deltaY: 120 }), 0);
    assert.equal(wheel({ style: "", scrollHeight: 0 }, { deltaY: 120, ctrlKey: true }), 0);
  });
});
