/**
 * What a window and its typesetting worker say to each other.
 */

import type { MathJaxDisplay, MathJaxMacros } from "./mathjax-typesetter";

/** An equation with the TeX of the commands of its document that it uses. */
export interface TypesetEquation {
  equation: string;
  display: MathJaxDisplay;
  definitions: string;
}

/**
 * The page shows the source of this equation until it is typeset, or the
 * equation lies outside the page and has time.
 */
export type TypesetUrgency = "page" | "ahead";

export type TypesetMessage =
  | { kind: "start"; macros: MathJaxMacros; fontURL: string }
  /** The same `id` again changes the urgency of an equation that waits. */
  | { kind: "typeset"; id: number; urgency: TypesetUrgency; equation: TypesetEquation }
  | { kind: "drop"; id: number };

/** `html` is null for an equation that only the window can typeset. */
export interface TypesetAnswer {
  id: number;
  html: string | null;
}
