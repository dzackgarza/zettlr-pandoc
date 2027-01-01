import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { stripMathDelimiters } from "@dzack/pandoc-editor/util/math-delimiters";
import type { SyntaxNode } from "@lezer/common";

/** Whether a node is in a formula, one that ends at `end` if that is given. */
export function isMathIn(
  node: SyntaxNode | null,
  textOf: (from: number, to: number) => string,
  end?: number,
): boolean {
  for (; node !== null; node = node.parent) {
    if (
      (node.type.name === "InlineCode" || node.type.name === "FencedCode") &&
      (end === undefined || node.to === end) &&
      stripMathDelimiters(textOf(node.from, node.to)) !== null
    ) {
      return true;
    }
  }
  return false;
}

/** True when the cursor is in, or immediately at the end boundary of, parsed math source. */
export function isMathPosition(state: EditorState, pos: number): boolean {
  const textOf = (from: number, to: number): string => state.sliceDoc(from, to);
  return (
    isMathIn(syntaxTree(state).resolveInner(pos, -1), textOf) ||
    (pos > 0 && isMathIn(syntaxTree(state).resolveInner(pos - 1, 1), textOf))
  );
}
