/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        appendTextWithMath
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Shows the text of an attribute that Pandoc's filters read
 *                  as text with inline math: the title of a div, which goes
 *                  into the optional argument of a theorem environment, and
 *                  the term of a definition. A widget shows it as the export
 *                  prints it.
 *
 * END HEADER
 */

import type { EditorView } from "@codemirror/view";
import { drawEquation } from "@dzack/pandoc-editor/renderers/draw-equation";
import { MATH_DELIMITERS } from "@dzack/pandoc-editor/util/math-delimiters";
import { zettlrHost } from "../zettlr-host";

export const INLINE_MATH_CLASS = "text-inline-math";

interface InlinePart {
  kind: "text" | "math";
  value: string;
}

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

/** A display delimiter in such a text stays text. */
const INLINE_DELIMITERS = MATH_DELIMITERS.filter((pair) => !pair.display);
const DISPLAY_OPENERS = MATH_DELIMITERS.filter((pair) => pair.display).map((pair) => pair.open);

/** The words and the inline math of a text. */
function inlineParts(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let textStart = 0;
  let cursor = 0;

  const pushText = (to: number): void => {
    if (to > textStart) {
      parts.push({ kind: "text", value: text.slice(textStart, to) });
    }
  };

  while (cursor < text.length) {
    if (isEscapedAt(text, cursor)) {
      cursor++;
      continue;
    }
    const displayOpen = DISPLAY_OPENERS.find((open) => text.startsWith(open, cursor));
    if (displayOpen !== undefined) {
      cursor += displayOpen.length;
      continue;
    }
    const pair = INLINE_DELIMITERS.find((candidate) => text.startsWith(candidate.open, cursor));
    if (pair === undefined) {
      cursor++;
      continue;
    }
    const { open, close } = pair;

    let closing = cursor + open.length;
    while (closing < text.length) {
      const matchesClose = text.startsWith(close, closing) && !isEscapedAt(text, closing);
      if (matchesClose && (close !== "$" || text[closing + 1] !== "$")) {
        break;
      }
      closing++;
    }
    if (closing >= text.length) {
      cursor += open.length;
      continue;
    }

    pushText(cursor);
    parts.push({
      kind: "math",
      value: text.slice(cursor + open.length, closing),
    });
    cursor = closing + close.length;
    textStart = cursor;
  }

  pushText(text.length);
  return parts;
}

/** Puts a text into an element of an editor, with its inline math as formulas. */
export function appendTextWithMath(
  view: EditorView,
  target: HTMLElement,
  text: string,
  /** The definitions of the commands in the math, as TeX. */
  texDefinitions: string,
): void {
  for (const part of inlineParts(text)) {
    if (part.kind === "text") {
      target.append(document.createTextNode(part.value));
      continue;
    }
    const math = document.createElement("span");
    math.classList.add(INLINE_MATH_CLASS);
    drawEquation(view, math, zettlrHost.math, {
      source: part.value,
      mode: "inline",
      definitions: texDefinitions,
    });
    target.append(math);
  }
}
