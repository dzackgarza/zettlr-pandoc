import { markdownToAST } from "../markdown-utils/index";
import { type ASTNode, childNodes } from "../markdown-utils/markdown-ast/index";
import type { CodeBlockSource } from "../util/code-block-source";
import { TexCommands, texDefinitionsIn } from "../util/tex-commands";
import { rawTikzBlocks, type TikzSourceBlock } from "./source-block";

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

/** The TikZ source of a fenced block, or undefined when its code is not TikZ or is empty. */
export function fencedTikzBlock(
  { from, to }: { from: number; to: number },
  info: string,
  { source, sourceLineRanges }: CodeBlockSource,
  definitionsUsedBy: (source: string) => string,
): TikzSourceBlock | undefined {
  const language = tikzLanguageForFenceInfo(info);
  const first = sourceLineRanges.at(0);
  const last = sourceLineRanges.at(-1);
  if (language === null || first === undefined || last === undefined) {
    return undefined;
  }
  return {
    from,
    to,
    sourceFrom: first.from,
    sourceTo: last.to,
    source,
    sourceLineRanges,
    kind: "fence",
    language,
    authored: { from: first.from, to: last.to, language },
    definitions: definitionsUsedBy(source),
  };
}

function walkAST(node: ASTNode, visit: (node: ASTNode) => void): void {
  visit(node);
  for (const child of childNodes(node)) {
    walkAST(child, visit);
  }
}

export function tikzSourceBlocksInMarkdown(markdown: string): TikzSourceBlock[] {
  const blocks: TikzSourceBlock[] = [];
  const texCommands = new TexCommands();
  walkAST(markdownToAST(markdown), (node) => {
    if (node.type === "FencedCode") {
      const block = fencedTikzBlock(node, node.info, node, (source) => texCommands.usedBy(source));
      if (block !== undefined) {
        blocks.push(block);
      }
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
