import type { EditorView } from "@codemirror/view";
import type { EditorHost } from "../host";
import { cancelDrawing, drawAfterText } from "../util/draw-after-text";

type Math = Pick<EditorHost["math"], "isTypeset" | "render">;

/** An equation, with the TeX of the commands of its document that it uses. */
export interface Equation {
  source: string;
  mode: Parameters<EditorHost["math"]["render"]>[2];
  definitions: string;
}

/** The class of an equation that shows its source until it is typeset. */
export const EQUATION_SOURCE_CLASS = "preview-math-source";

/**
 * Shows an equation in an element. Typesetting takes longer than all text of
 * the page, so the element shows the source until the equation is typeset,
 * after the text: an author who moves through the text always has it. An
 * equation that was typeset before shows at once.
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
    cancelDrawing(dom);
    typeset();
    return;
  }

  dom.classList.add(EQUATION_SOURCE_CLASS);
  dom.textContent = source;
  if (estimatedHeight !== undefined) {
    dom.style.height = `${estimatedHeight}px`;
  }
  drawAfterText(dom, () => {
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
