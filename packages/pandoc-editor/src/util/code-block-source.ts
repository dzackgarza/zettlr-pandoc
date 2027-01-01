import type { SyntaxNode } from "@lezer/common";

/** The code of a block, and the place in the document of each of its lines. */
export interface CodeBlockSource {
  source: string;
  sourceLineRanges: Array<{ from: number; to: number }>;
}

export function contiguousSourceLineRanges(
  source: string,
  sourceFrom: number,
): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  let offset = 0;
  for (const line of source.split("\n")) {
    ranges.push({
      from: sourceFrom + offset,
      to: sourceFrom + offset + line.length,
    });
    offset += line.length + 1;
  }
  return ranges;
}

/**
 * The code of a fenced or indented code block as Pandoc reads it, without the
 * marks and the indentation of a quote or a list around the block. Each of
 * these divides the code in the syntax tree: the block then has one `CodeText`
 * node for each stretch of text between two of them. Null for a block with no
 * code.
 */
export function codeBlockSource(
  block: SyntaxNode,
  read: (from: number, to: number) => string,
): CodeBlockSource | null {
  const parts = block.getChildren("CodeText");
  if (parts.length === 0) {
    return null;
  }
  let source = "";
  const sourceLineRanges: CodeBlockSource["sourceLineRanges"] = [];
  for (const { from, to } of parts) {
    const text = read(from, to);
    source += text;
    // The part before ended with a line end: its next line starts here.
    sourceLineRanges.pop();
    sourceLineRanges.push(...contiguousSourceLineRanges(text, from));
  }
  return { source, sourceLineRanges };
}
