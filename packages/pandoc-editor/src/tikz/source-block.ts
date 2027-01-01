/**
 * The TikZ source of one figure: one figure's bytes and where they sit in
 * the host's document. A host that stores a whole .tikz file supplies the file
 * as one block; a Markdown host supplies one raw or fenced block.
 */

import { drawingsIn, type LatexDrawing, latexFigureOf } from "../util/latex-figures";

export const FIGURE_ENVIRONMENTS: ReadonlySet<string> = new Set(["tikzcd", "tikzpicture"]);

const INPUT_TIKZ_RE = /^\s*\\input\s*\{\s*([^}]+?\.(?:tikz|tikzcd))\s*\}\s*$/u;

/** The figure file that a paragraph inputs, if it does nothing else. */
export function rawTikzInput(paragraphText: string): string | null {
  const centered = /^\s*\\begin\{center\}([\s\S]*?)\\end\{center\}\s*$/u.exec(paragraphText);
  const match = INPUT_TIKZ_RE.exec(centered?.[1] ?? paragraphText);
  return match !== null ? match[1] : null;
}

export interface AuthoredDiagram {
  from: number;
  to: number;
  language: "tikz" | "tikzcd";
}

export interface TikzSourceBlock {
  from: number;
  to: number;
  sourceFrom: number;
  sourceTo: number;
  source: string;
  sourceLineRanges: ReadonlyArray<{ from: number; to: number }>;
  kind: "raw" | "fence";
  language: "tikz" | "tikzcd";
  /**
   * The range that an external editor may replace: one diagram that the
   * document holds in one piece. Null for a diagram in a quote or a list, whose
   * lines carry the marks of the container.
   */
  authored: AuthoredDiagram | null;
  /**
   * The TeX definitions that the document gives before the figure and that the
   * figure uses. A figure of another file (`\\input`) gets every definition.
   */
  definitions?: string;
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

const ENVIRONMENT_OPEN_RE = /^\\begin\{([A-Za-z]+\*?)\}/u;

/**
 * The figure environment if `text` (ignoring trailing whitespace) is exactly
 * one `\begin{name}…\end{name}` block of a supported figure environment.
 */
export function rawTikzEnvironment(text: string): string | null {
  const match = ENVIRONMENT_OPEN_RE.exec(text);
  if (match === null || !text.trimEnd().endsWith(`\\end{${match[1]}}`)) {
    return null;
  }
  return FIGURE_ENVIRONMENTS.has(match[1]) ? match[1] : null;
}

/** A raw TeX block of a document: its text, and where its lines are. */
export interface RawTexBlock {
  from: number;
  to: number;
  source: string;
  sourceLineRanges: ReadonlyArray<{ from: number; to: number }>;
}

/** The TeX definitions that the document has before a block. */
export interface DefinitionsBefore {
  usedBy: (source: string) => string;
  all: () => string;
}

/** The ranges of the document that hold `from`–`to` of the source of a block, by line. */
function documentRanges(
  block: RawTexBlock,
  { from, to }: { from: number; to: number },
): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  let start = 0;
  for (const [index, line] of block.source.split("\n").entries()) {
    const end = start + line.length;
    if (start > to) {
      break;
    }
    if (end >= from) {
      const origin = block.sourceLineRanges[index].from - start;
      ranges.push({ from: origin + Math.max(start, from), to: origin + Math.min(end, to) });
    }
    start = end + 1;
  }
  return ranges;
}

/** The range of the document that holds `from`–`to` of the source of a block. */
export function documentRange(
  block: RawTexBlock,
  range: { from: number; to: number },
): { from: number; to: number } {
  const lines = documentRanges(block, range);
  return { from: lines[0].from, to: lines[lines.length - 1].to };
}

const TEXT_WIDTH = /\\(?:textwidth|linewidth|columnwidth|hsize)(?![A-Za-z@])/u;

/** Sets the width of the text, as `minipage` and `subfigure` do for what is in them. */
function textWidth(width: string): string {
  return `\\setlength{\\textwidth}{${width}}\\linewidth\\textwidth\\columnwidth\\textwidth\\hsize\\textwidth `;
}

/**
 * What TeX draws for one piece of a LaTeX figure. The source has a line for
 * each line of the document that it was made from.
 */
export function drawingBlock(
  block: RawTexBlock,
  drawing: LatexDrawing,
  commands: DefinitionsBefore,
): TikzSourceBlock {
  const textOf = ({ from, to }: { from: number; to: number }): string =>
    block.source.slice(from, to);
  // What the figure sets before the piece goes into its job.
  const pieces = [...drawing.setup, drawing];
  const uses = pieces.map(textOf).join("\n");
  const widths = TEXT_WIDTH.test(uses) ? drawing.widths.map(textWidth).join("") : "";
  // A figure is one TikZ picture: the template of the figures makes a page of
  // each picture, and of nothing else. \pgftext is the text of a picture that
  // can hold pictures.
  const source =
    widths +
    (drawing.isBare
      ? uses
      : [
          ...drawing.setup.map(textOf),
          `\\begin{tikzpicture}\\pgftext{${textOf(drawing)}}\\end{tikzpicture}`,
        ].join("\n"));
  const isRaw = drawing.isBare && drawing.setup.length === 0 && widths === "";
  const { from, to } = documentRange(block, drawing);
  const { picture } = drawing;
  const authored = picture === undefined ? null : documentRange(block, picture);
  return {
    from,
    to,
    sourceFrom: from,
    sourceTo: to,
    source,
    sourceLineRanges: pieces.flatMap((piece) => documentRanges(block, piece)),
    kind: isRaw ? "raw" : "fence",
    language: isRaw ? drawing.language : "tikz",
    authored:
      picture !== undefined &&
      authored !== null &&
      authored.to - authored.from === picture.to - picture.from
        ? { ...authored, language: picture.language }
        : null,
    definitions: /\\input(?![A-Za-z@])/u.test(source) ? commands.all() : commands.usedBy(source),
  };
}

/** The TikZ of a raw block: the block itself, or what a LaTeX figure holds. */
export function rawTikzBlocks(block: RawTexBlock, commands: DefinitionsBefore): TikzSourceBlock[] {
  const { from, to, source, sourceLineRanges } = block;
  const environment = rawTikzEnvironment(source);
  const inputPath = rawTikzInput(source);
  if (environment === null && inputPath === null) {
    return drawingsIn(latexFigureOf(source) ?? [])
      .filter((drawing) => drawing.isTikz)
      .map((drawing) => drawingBlock(block, drawing, commands));
  }
  const language =
    environment === "tikzcd" || inputPath?.endsWith(".tikzcd") === true ? "tikzcd" : "tikz";
  return [
    {
      from,
      to,
      sourceFrom: from,
      sourceTo: to,
      source,
      sourceLineRanges,
      kind: "raw",
      language,
      authored: to - from === source.length ? { from, to, language } : null,
      definitions: inputPath === null ? commands.usedBy(source) : commands.all(),
    },
  ];
}
