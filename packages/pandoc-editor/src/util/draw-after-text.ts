/**
 * Draws the costly content of widgets after the text around them.
 *
 * The browser gives a period of idle time (`requestIdleCallback`) when it has
 * painted and no key and no scroll waits, and says how much of it is left. A
 * widget that is out of the page by then is not drawn. What the author sees
 * comes first. The math widget of the visual editor of Overleaf (on
 * CodeMirror 6, too) also gives its element at once and draws later, and
 * Visual Studio Code colors the rest of a text in idle periods.
 */

const waiting = new Map<HTMLElement, () => void>();
let asked = false;

function ask(): void {
  if (!asked && waiting.size > 0) {
    asked = true;
    requestIdleCallback(drawInIdlePeriod);
  }
}

/** The distance of an element from the window, 0 for one that is in it. */
function distance(element: HTMLElement): number {
  const { top, bottom } = element.getBoundingClientRect();
  return Math.max(0, -bottom, top - window.innerHeight);
}

function drawInIdlePeriod(deadline: IdleDeadline): void {
  asked = false;
  const near: Array<{ element: HTMLElement; at: number }> = [];
  for (const element of waiting.keys()) {
    if (element.isConnected) {
      near.push({ element, at: distance(element) });
    } else {
      waiting.delete(element);
    }
  }
  near.sort((a, b) => a.at - b.at);
  for (const [index, { element }] of near.entries()) {
    if (index > 0 && deadline.timeRemaining() <= 0) {
      break;
    }
    const draw = waiting.get(element);
    waiting.delete(element);
    draw?.();
  }
  ask();
}

/**
 * Calls `draw` in an idle period, unless the element left the page before. A
 * later call for the same element replaces an earlier one.
 */
export function drawAfterText(element: HTMLElement, draw: () => void): void {
  waiting.set(element, draw);
  ask();
}

/** The element shows something else now: what waits for it is not drawn. */
export function cancelDrawing(element: HTMLElement): void {
  waiting.delete(element);
}
