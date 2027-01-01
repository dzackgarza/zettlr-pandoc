import type { EditorView } from "@codemirror/view";
import type { EditorHost } from "../host";
import { cancelDrawing, drawAfterText } from "../util/draw-after-text";

type Math = Pick<EditorHost["math"], "isTypeset" | "render" | "prepare">;

/** An equation, with the TeX of the commands of its document that it uses. */
export interface Equation {
  source: string;
  mode: Parameters<EditorHost["math"]["render"]>[2];
  definitions: string;
}

/** The class of an equation that shows its source until it is typeset. */
export const EQUATION_SOURCE_CLASS = "preview-math-source";

/** The elements whose equation the host typesets, with the end of the request. */
const requested = new Map<HTMLElement, () => void>();

/** Ends the requests of the elements that left the page. */
function endRequestsOfThePast(): void {
  for (const [element, end] of requested) {
    if (!element.isConnected) {
      requested.delete(element);
      end();
    }
  }
}

/**
 * Has the host typeset an equation beside the window, and calls `draw` after
 * the text when it has done so, unless the element left the page before. A
 * later call for the same element replaces an earlier one.
 */
export function typesetThenDraw(
  element: HTMLElement,
  math: Math,
  { source, mode, definitions }: Equation,
  draw: () => void,
): void {
  cancelTypesetting(element);
  let atHand = false;
  const end = math.prepare(source, mode, definitions, "page", () => {
    atHand = true;
    requested.delete(element);
    drawAfterText(element, draw);
    endRequestsOfThePast();
  });
  if (!atHand) {
    requested.set(element, end);
  }
}

/** The element shows something else now, or left the page for good. */
export function cancelTypesetting(element: HTMLElement): void {
  requested.get(element)?.();
  requested.delete(element);
  cancelDrawing(element);
}

/**
 * Shows an equation in an element. Typesetting takes longer than all text of
 * the page, so the element shows the source until the equation is typeset:
 * an author who moves through the text always has it. An equation that was
 * typeset before shows at once.
 *
 * @param {number}   [estimatedHeight]  The height of the source in the page,
 *                                      near that of the typeset equation
 * @param {Function} [drawn]            Called with the height of the typeset
 *                                      equation when the page has it
 */
export function drawEquation(
  view: EditorView,
  dom: HTMLElement,
  math: Math,
  equation: Equation,
  estimatedHeight?: number,
  drawn?: (height: number) => void,
): void {
  const { source, mode, definitions } = equation;
  const typeset = () => {
    dom.style.height = "";
    dom.classList.remove(EQUATION_SOURCE_CLASS);
    math.render(source, dom, mode, definitions);
  };
  if (math.isTypeset(source, mode, definitions)) {
    cancelTypesetting(dom);
    typeset();
    return;
  }

  dom.classList.add(EQUATION_SOURCE_CLASS);
  dom.textContent = source;
  if (estimatedHeight !== undefined) {
    dom.style.height = `${estimatedHeight}px`;
  }
  typesetThenDraw(dom, math, equation, () => {
    typeset();
    // The equation has another size than its source: the editor measures the
    // text again, once for all equations of the period.
    view.requestMeasure(
      drawn === undefined
        ? undefined
        : {
            key: dom,
            read: () => {
              if (dom.isConnected) {
                drawn(dom.offsetHeight);
              }
            },
          },
    );
  });
}
