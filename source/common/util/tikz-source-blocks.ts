import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import { type ASTNode, childNodes } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import {
  contiguousSourceLineRanges,
  rawTikzEnvironment,
  type TikzSourceBlock,
} from "@dzack/tikz-render/source-block";

export const INPUT_TIKZ_RE = /^\s*\\input\s*\{\s*([^}]+?\.(?:tikz|tikzcd))\s*\}\s*$/u;

export function rawTikzInput(paragraphText: string): string | null {
  const centered = /^\s*\\begin\{center\}([\s\S]*?)\\end\{center\}\s*$/u.exec(paragraphText);
  const match = INPUT_TIKZ_RE.exec(centered?.[1] ?? paragraphText);
  return match !== null ? match[1] : null;
}

export function tikzLanguageForFenceInfo(infoText: string): "tikz" | "tikzcd" | null {
  const trimmed = infoText.trim();
  const isTikz = trimmed === "tikz" || /^\{[^}]*\.tikz[\s}]/u.test(trimmed);
  const isTikzCd = trimmed === "tikzcd" || /^\{[^}]*\.tikzcd[\s}]/u.test(trimmed);
  if (!isTikz && !isTikzCd) {
    return null;
  }
  return isTikzCd ? "tikzcd" : "tikz";
}

export function usesOwnedTikzTemplate(block: TikzSourceBlock): boolean {
  if (block.kind === "raw") {
    return true;
  }
  const declaresDocumentClass = /\\documentclass(?:\[[^\]]*\])?\s*\{/u.test(block.source);
  const hasDocumentBody = /\\begin\s*\{document\}/u.test(block.source);
  return !(declaresDocumentClass && hasDocumentBody);
}

function walkAST(node: ASTNode, visit: (node: ASTNode) => void): void {
  visit(node);
  for (const child of childNodes(node)) {
    walkAST(child, visit);
  }
}

function fencedSourceOffset(markdown: string, node: ASTNode & { source: string }): number {
  const raw = markdown.slice(node.from, node.to);
  const relative = raw.indexOf(node.source);
  return relative < 0 ? node.from : node.from + relative;
}

export function tikzSourceBlocksInMarkdown(markdown: string): TikzSourceBlock[] {
  const blocks: TikzSourceBlock[] = [];
  walkAST(markdownToAST(markdown), (node) => {
    if (node.type === "FencedCode") {
      const language = tikzLanguageForFenceInfo(node.info);
      if (language === null) {
        return;
      }
      const sourceFrom = fencedSourceOffset(markdown, node);
      blocks.push({
        from: node.from,
        to: node.to,
        sourceFrom,
        sourceTo: sourceFrom + node.source.length,
        source: node.source,
        sourceLineRanges: contiguousSourceLineRanges(node.source, sourceFrom),
        kind: "fence",
        language,
      });
      return;
    }

    if (node.type === "RawBlock") {
      const environment = rawTikzEnvironment(node.source);
      const inputPath = rawTikzInput(node.source);
      if (environment === null && inputPath === null) {
        return;
      }
      blocks.push({
        from: node.from,
        to: node.to,
        sourceFrom: node.from,
        sourceTo: node.to,
        source: node.source,
        sourceLineRanges: node.sourceLineRanges,
        kind: "raw",
        language:
          environment === "tikzcd" || inputPath?.endsWith(".tikzcd") === true ? "tikzcd" : "tikz",
      });
      return;
    }
  });
  return blocks.sort((a, b) => a.from - b.from || a.to - b.to);
}
