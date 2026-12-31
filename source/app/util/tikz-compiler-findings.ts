import type { TikzSourceBlock } from "@dzack/pandoc-editor/tikz/source-block";
import { tikzSourceBlocksInMarkdown } from "@dzack/pandoc-editor/tikz/tikz-source-blocks";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { tikzCompilerLogHeadline } from "@dzack/tikz-render/compiler-log";
import type { TikzCheckResult } from "source/workspace-service/tikz/ipc-contract";

export interface TikzCompilerFinding {
  from: number;
  to: number;
  message: string;
}

function lineRange(block: TikzSourceBlock, lineNumber: number): { from: number; to: number } {
  const index = Math.max(0, Math.min(block.sourceLineRanges.length - 1, lineNumber - 1));
  return block.sourceLineRanges[index];
}

/**
 * Asks for the compile of each figure and returns compiler facts only.
 *
 * This is deliberately not a linter: Flowmark's tikz/compile-error extension
 * rule owns whether and how these compiler findings become lint diagnostics.
 */
export async function collectTikzCompilerFindings(
  markdown: string,
  docPath: string,
  check: (request: TikzRenderRequest) => Promise<TikzCheckResult>,
): Promise<TikzCompilerFinding[]> {
  const findings: TikzCompilerFinding[] = [];
  // All at once: the owner of the figures decides which one compiles next.
  const checked = await Promise.all(
    tikzSourceBlocksInMarkdown(markdown).map(async (block) => ({
      block,
      result: await check({
        source: block.source,
        kind: block.kind,
        language: block.language,
        docPath,
        definitions: block.definitions,
      }),
    })),
  );
  for (const { block, result } of checked) {
    if (result.ok || result.kind !== "compile-error") {
      continue;
    }
    if (result.errors.length > 0) {
      for (const error of result.errors) {
        findings.push({
          ...lineRange(block, error.line),
          message:
            "TikZ compilation failed: " +
            error.message +
            (error.sourceLine === "" ? "" : " — " + error.sourceLine),
        });
      }
    } else {
      const headline = tikzCompilerLogHeadline(result.log);
      findings.push({
        from: block.sourceFrom,
        to: Math.max(block.sourceFrom, block.sourceTo),
        message:
          headline === null ? "TikZ compilation failed." : "TikZ compilation failed: " + headline,
      });
    }
  }
  return findings.sort((a, b) => a.from - b.from || a.to - b.to);
}
