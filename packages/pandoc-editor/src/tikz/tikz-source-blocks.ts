import { markdownToAST } from "../markdown-utils/index";
import { type ASTNode, childNodes } from "../markdown-utils/markdown-ast/index";
import { TexCommands, texDefinitionsIn } from "../util/tex-commands";
import { contiguousSourceLineRanges, rawTikzBlocks, type TikzSourceBlock } from "./source-block";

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
  const texCommands = new TexCommands();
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
        authored: { from: sourceFrom, to: sourceFrom + node.source.length, language },
        definitions: texCommands.usedBy(node.source),
      });
      return;
    }

    if (node.type === "RawInline") {
      texCommands.add(texDefinitionsIn(node.source));
      return;
    }

    if (node.type === "RawBlock") {
      const found = rawTikzBlocks(node, {
        usedBy: (source) => texCommands.usedBy(source),
        all: () => texCommands.before(texCommands.size),
      });
      if (found.length === 0) {
        texCommands.add(texDefinitionsIn(node.source));
      }
      blocks.push(...found);
      return;
    }
  });
  return blocks.sort((a, b) => a.from - b.from || a.to - b.to);
}
