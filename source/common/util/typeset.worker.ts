/**
 * Typesets equations beside the window, which answers keys and draws text
 * meanwhile. Visual Studio Code tokenizes the text of an editor in a worker
 * for the same reason.
 *
 * The worker has no page. MathJax builds the equation as plain data
 * (`liteAdaptor`) and knows the size of each character of its font. Only a
 * browser can measure a character that the font lacks, so an equation with one
 * goes back to the window.
 */

import type { LiteElement } from "@mathjax/src/cjs/adaptors/lite/Element.js";
import { LiteAdaptor } from "@mathjax/src/cjs/adaptors/liteAdaptor.js";
import { createTypesetter, type Typeset, texInput } from "./mathjax-typesetter";
import type {
  TypesetAnswer,
  TypesetEquation,
  TypesetMessage,
  TypesetUrgency,
} from "./typeset-protocol";

/** MathJax puts a character that its font lacks in this element. */
const UNKNOWN_CHARACTER = "<mjx-utext";

/**
 * MathJax sets a height of `NaNem` on the row of an equation with a tag. A
 * browser keeps the value before one that is no length, and so does this.
 */
class Adaptor extends LiteAdaptor {
  override setStyle(node: LiteElement, name: string, value: string): void {
    if (!value.startsWith("NaN")) {
      super.setStyle(node, name, value);
    }
  }
}

const waiting: Record<TypesetUrgency, Map<number, TypesetEquation>> = {
  page: new Map(),
  ahead: new Map(),
};

let typeset: Typeset | undefined;

function htmlOf({ equation, display, definitions }: TypesetEquation): string | null {
  try {
    const html = typeset?.(equation, display, definitions) ?? null;
    return html === null || html.includes(UNKNOWN_CHARACTER) ? null : html;
  } catch {
    // The window meets the same error, and shows it where the equation is.
    return null;
  }
}

/**
 * One equation in each turn, those of the page first. A message that came
 * during a turn is handled before the next one (`turn`).
 */
function typesetNext(): void {
  const queue = waiting.page.size > 0 ? waiting.page : waiting.ahead;
  const next = queue.entries().next();
  if (next.done === true) {
    return;
  }
  const [id, equation] = next.value;
  queue.delete(id);
  self.postMessage({ id, html: htmlOf(equation) } satisfies TypesetAnswer);
  askForTurn();
}

const turn = new MessageChannel();
let asked = false;
turn.port1.onmessage = () => {
  asked = false;
  typesetNext();
};

function askForTurn(): void {
  if (!asked && typeset !== undefined && waiting.page.size + waiting.ahead.size > 0) {
    asked = true;
    turn.port2.postMessage(null);
  }
}

self.addEventListener("message", ({ data }: MessageEvent<TypesetMessage>) => {
  switch (data.kind) {
    case "start": {
      const adaptor = new Adaptor();
      const page = adaptor.parse("", "text/html");
      void createTypesetter(adaptor, page, texInput(data.macros), data.fontURL).then((created) => {
        typeset = created;
        askForTurn();
      });
      break;
    }
    case "typeset":
      waiting.ahead.delete(data.id);
      waiting[data.urgency].set(data.id, data.equation);
      askForTurn();
      break;
    case "drop":
      waiting.page.delete(data.id);
      waiting.ahead.delete(data.id);
      break;
  }
});
