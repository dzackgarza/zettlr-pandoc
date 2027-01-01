/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        latexFigureOf
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Reads a LaTeX `figure` (or `center`, `wrapfigure`, ...) that
 *                  holds pictures into its parts: TikZ pictures, images,
 *                  captions, labels, text, and groups of these (`subfigure`).
 *                  Each part names the range of the source that it is, so that
 *                  the editor can show it and open it there.
 *
 * END HEADER
 */

import { type LatexInline, latexInlinesOf } from "./latex-lists";
import { groupEnd, texDefinitionEnd } from "./tex-commands";

/** A range of the source of the figure. */
export interface SourceRange {
  from: number;
  to: number;
}

/** A piece of the figure that TeX draws. */
export interface LatexDrawing extends SourceRange {
  kind: "drawing";
  /** A TikZ environment or file, and nothing around it. */
  isBare: boolean;
  language: "tikz" | "tikzcd";
  /** What the figure sets before the piece (`\tikzset`, `\newcommand`, ...). */
  setup: readonly SourceRange[];
  /** The widths of the groups around the piece, the outermost first, as TeX. */
  widths: readonly string[];
  /** The one TikZ environment in the piece. */
  picture?: SourceRange & { language: "tikz" | "tikzcd" };
  /** Whether the piece holds TikZ, and not only images. */
  isTikz: boolean;
}

/** An image that the browser can show. The sizes are CSS. */
export interface LatexImage extends SourceRange {
  kind: "image";
  file: string;
  width?: string;
  height?: string;
  keepsRatio: boolean;
  scale?: number;
}

export interface LatexText extends SourceRange {
  kind: "caption" | "text";
  content: LatexInline[];
}

export interface LatexLabel extends SourceRange {
  kind: "label";
  name: string;
}

export interface LatexGroup extends SourceRange {
  kind: "group";
  /** The width as CSS, if the group states one. */
  width?: string;
  parts: LatexFigurePart[];
}

/** The end of a row of pictures. */
export interface LatexRow extends SourceRange {
  kind: "row";
}

export type LatexFigurePart =
  LatexDrawing | LatexImage | LatexText | LatexLabel | LatexGroup | LatexRow;

/** The arguments of a command: `o` is one in brackets, `m` one in braces. */
type Arguments = string;

/** The environments around pictures. The width is the last argument in braces. */
const GROUPS: Readonly<Record<string, Arguments>> = {
  figure: "o",
  "figure*": "o",
  wrapfigure: "omom",
  SCfigure: "oo",
  subfigure: "om",
  subcaptionblock: "om",
  minipage: "ooom",
  center: "",
  flushleft: "",
  flushright: "",
};

/** The boxes whose content is drawn as it would be without the box. */
const PLAIN_BOXES: Readonly<Record<string, Arguments>> = {
  centerline: "m",
  leftline: "m",
  rightline: "m",
  mbox: "m",
  hbox: "m",
  makebox: "oom",
};

/** The boxes that change their content. TeX draws them with the pictures in them. */
const DRAWN_BOXES: Readonly<Record<string, Arguments>> = {
  scalebox: "mom",
  resizebox: "mmm",
  reflectbox: "m",
  rotatebox: "omm",
  adjustbox: "mm",
  raisebox: "moom",
  fbox: "m",
  framebox: "oom",
  colorbox: "omm",
  fcolorbox: "ommm",
};

/** What changes only distances and the font. */
const LAYOUT: Readonly<Record<string, Arguments>> = {
  centering: "",
  raggedright: "",
  raggedleft: "",
  noindent: "",
  leavevmode: "",
  hfill: "",
  hfil: "",
  hss: "",
  vfill: "",
  quad: "",
  qquad: "",
  enspace: "",
  thinspace: "",
  bigskip: "",
  medskip: "",
  smallskip: "",
  hspace: "m",
  vspace: "m",
  setlength: "mm",
  addtolength: "mm",
  captionsetup: "om",
  ContinuedFloat: "",
  tiny: "",
  scriptsize: "",
  footnotesize: "",
  small: "",
  normalsize: "",
  large: "",
  Large: "",
};

/** What the pictures after it depend on. */
const SETUP: Readonly<Record<string, Arguments>> = {
  tikzset: "m",
  pgfplotsset: "m",
  usetikzlibrary: "m",
  usepgfplotslibrary: "m",
  definecolor: "ommm",
  colorlet: "mm",
};

const BEGIN = /\\begin\s*\{([A-Za-z]+\*?)\}/uy;
const COMMAND = /\\([A-Za-z@]+)\*?/uy;
const BLANK_LINE = /[ \t]*\n[ \t]*\n\s*/uy;

const HOLDS_PICTURE =
  /\\(?:begin\s*\{tikz(?:picture|cd)\}|(?:includegraphics|input)(?![A-Za-z@]))/u;
const HOLDS_TIKZ = /\\(?:begin\s*\{tikz(?:picture|cd)\}|input\s*\{[^}]*\.(?:tikz|tikzcd)\s*\})/u;
const TIKZ_ENVIRONMENT = /\\begin\s*\{(tikzpicture|tikzcd)\}/gu;

const FIGURE_START = new RegExp(
  String.raw`^\s*\\(?:begin\s*\{(?:${Object.keys(GROUPS)
    .map((name) => name.replace("*", String.raw`\*`))
    .join("|")}|adjustbox)\}|(?:${Object.keys({ ...PLAIN_BOXES, ...DRAWN_BOXES }).join(
    "|",
  )})(?![A-Za-z@]))`,
  "u",
);

/** The formats that the browser shows; TeX converts every other one. */
const WEB_IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg)$/iu;

/** Comments as spaces, so that the positions stay. A comment ends its line. */
function maskedComments(source: string): string {
  return source.replace(
    /(?<!\\)((?:\\\\)*)(%.*(?:\n(?![ \t]*\n))?)/gu,
    (_all, before: string, comment: string) => before + " ".repeat(comment.length),
  );
}

/** A length of TeX as CSS. A part of the line width is a part of the group. */
function cssLength(length: string): string | undefined {
  const relative = /^([\d.]*)\s*\\(?:textwidth|linewidth|columnwidth|hsize)$/u.exec(length.trim());
  if (relative !== null) {
    const factor = relative[1] === "" ? 1 : Number(relative[1]);
    return Number.isNaN(factor) ? undefined : `${Number((factor * 100).toFixed(3))}%`;
  }
  const absolute = /^([\d.]+)\s*(cm|mm|in|pt|bp|pc|em|ex|px)$/u.exec(length.trim());
  return absolute === null || Number.isNaN(Number(absolute[1]))
    ? undefined
    : `${Number(absolute[1])}${absolute[2] === "bp" ? "pt" : absolute[2]}`;
}

type ImageSize = Pick<LatexImage, "width" | "height" | "scale" | "keepsRatio">;

/** The size that the options state, or undefined if they do anything else. */
function imageSize(options: string): ImageSize | undefined {
  const size: ImageSize = { keepsRatio: false };
  for (const option of options.split(",")) {
    const [key, value = "true"] = option.split("=").map((text) => text.trim());
    if (key === "width" || key === "height") {
      const length = cssLength(value);
      if (length === undefined || (key === "height" && length.endsWith("%"))) {
        return undefined;
      }
      size[key] = length;
    } else if (key === "scale" && Number(value) > 0) {
      size.scale = Number(value);
    } else if (key === "keepaspectratio") {
      size.keepsRatio = value !== "false";
    } else if (key !== "") {
      return undefined;
    }
  }
  return size;
}

/** What the figure says around a place. */
interface Surroundings {
  setup: readonly SourceRange[];
  widths: readonly string[];
}

/** What begins at a place of the figure. */
interface Found {
  to: number;
  parts: LatexFigurePart[];
  setup?: SourceRange;
}

class FigureReader {
  constructor(private readonly source: string) {}

  /** The parts of a range, after what the groups around it have set. */
  parts(from: number, to: number, around: Surroundings): LatexFigurePart[] {
    const parts: LatexFigurePart[] = [];
    let here = around;
    let at = from;
    let textFrom: number | undefined;
    const endText = (): void => {
      if (textFrom !== undefined) {
        const end = textFrom + this.source.slice(textFrom, at).trimEnd().length;
        const content = latexInlinesOf(this.source.slice(textFrom, end));
        parts.push({ kind: "text", from: textFrom, to: end, content });
        textFrom = undefined;
      }
    };
    while (at < to) {
      const found = this.partAt(at, to, here);
      if (found !== undefined) {
        endText();
        parts.push(...found.parts);
        if (found.setup !== undefined) {
          here = { ...here, setup: [...here.setup, found.setup] };
        }
        at = found.to;
      } else {
        if (textFrom === undefined && /\S/u.test(this.source[at])) {
          textFrom = at;
        }
        at = Math.min(to, this.textEnd(at));
      }
    }
    endText();
    return parts;
  }

  private partAt(at: number, to: number, around: Surroundings): Found | undefined {
    const char = this.source[at];
    const row = (end: number): Found => ({ to: end, parts: [{ kind: "row", from: at, to: end }] });
    const blank = this.match(BLANK_LINE, at);
    if (blank !== null) {
      return row(Math.min(to, at + blank[0].length));
    }
    if (char === "{") {
      const end = groupEnd(this.source, at);
      return end === undefined || !this.holds(at, end)
        ? undefined
        : { to: end, parts: this.parts(at + 1, end - 1, around) };
    }
    if (char !== "\\") {
      return undefined;
    }
    if (this.source.startsWith("\\\\", at)) {
      const space = this.source[at + 2] === "*" ? at + 3 : at + 2;
      const end = this.source[space] === "[" ? groupEnd(this.source, space) : space;
      return row(end ?? space);
    }
    const definition = texDefinitionEnd(this.source, at);
    if (definition !== undefined) {
      return { to: definition, parts: [], setup: { from: at, to: definition } };
    }
    const begin = this.match(BEGIN, at);
    if (begin !== null) {
      return this.environment(at, begin, around);
    }
    const command = this.match(COMMAND, at);
    return command === null ? undefined : this.command(at, command, around);
  }

  private environment(
    from: number,
    [opening, name]: RegExpExecArray,
    around: Surroundings,
  ): Found | undefined {
    const close = `\\end{${name}}`;
    const to = this.environmentEnd(name, from);
    if (to === undefined) {
      return undefined;
    }
    if (name === "tikzpicture" || name === "tikzcd") {
      return { to, parts: [this.drawing(from, to, around)] };
    }
    if (!Object.hasOwn(GROUPS, name)) {
      return this.holds(from, to) ? { to, parts: [this.drawing(from, to, around)] } : undefined;
    }
    const read = this.arguments(from + opening.length, GROUPS[name]);
    if (read === undefined) {
      return undefined;
    }
    const width = GROUPS[name].endsWith("m") ? read.texts.at(-1) : undefined;
    return {
      to,
      parts: [this.group(from, to, width, { from: read.to, to: to - close.length }, around)],
    };
  }

  private command(
    from: number,
    [opening, name]: RegExpExecArray,
    around: Surroundings,
  ): Found | undefined {
    const start = from + opening.length;
    const read = (pattern: Arguments): ReturnType<FigureReader["arguments"]> =>
      this.arguments(start, pattern);
    if (name === "par" || name === "newline") {
      return { to: start, parts: [{ kind: "row", from, to: start }] };
    }
    if (Object.hasOwn(LAYOUT, name)) {
      const found = read(LAYOUT[name]);
      return found === undefined ? undefined : { to: found.to, parts: [] };
    }
    if (Object.hasOwn(SETUP, name)) {
      const found = read(SETUP[name]);
      return found === undefined
        ? undefined
        : { to: found.to, parts: [], setup: { from, to: found.to } };
    }
    if (Object.hasOwn(DRAWN_BOXES, name)) {
      const found = read(DRAWN_BOXES[name]);
      return found === undefined || !this.holds(from, found.to)
        ? undefined
        : { to: found.to, parts: [this.drawing(from, found.to, around)] };
    }
    if (Object.hasOwn(PLAIN_BOXES, name)) {
      const content = read(PLAIN_BOXES[name])?.ranges.at(-1);
      return content === undefined || !this.holds(content.from, content.to)
        ? undefined
        : { to: content.to + 1, parts: this.parts(content.from, content.to, around) };
    }
    switch (name) {
      case "includegraphics": {
        const found = read("om");
        return found === undefined
          ? undefined
          : { to: found.to, parts: [this.image(from, found.to, found.texts, around)] };
      }
      case "input": {
        const found = read("m");
        return found === undefined
          ? undefined
          : { to: found.to, parts: [this.drawing(from, found.to, around)] };
      }
      case "caption":
      case "captionof": {
        const found = read(name === "caption" ? "om" : "mom");
        const content = found?.ranges.at(-1);
        return found === undefined || content === undefined
          ? undefined
          : { to: found.to, parts: this.caption(content) };
      }
      case "label": {
        const found = read("m");
        return found === undefined
          ? undefined
          : {
              to: found.to,
              parts: [{ kind: "label", from, to: found.to, name: found.texts[0] ?? "" }],
            };
      }
      // The caption of these is an argument, and the width belongs to the content.
      case "subfloat":
      case "subfigure": {
        const found = read("oom");
        return this.captioned(from, found, found?.ranges[1] ?? found?.ranges[0], undefined, around);
      }
      case "subcaptionbox": {
        const found = read("omoom");
        return this.captioned(from, found, found?.ranges[1], found?.texts[2], around);
      }
      case "parbox": {
        const found = read("ooomm");
        const content = found?.ranges[4];
        return found === undefined || content === undefined || !this.holds(content.from, content.to)
          ? undefined
          : {
              to: found.to,
              parts: [this.group(from, found.to, found.texts[3], content, around)],
            };
      }
      default:
        return undefined;
    }
  }

  private captioned(
    from: number,
    read: ReturnType<FigureReader["arguments"]>,
    caption: SourceRange | undefined,
    width: string | undefined,
    around: Surroundings,
  ): Found | undefined {
    const content = read?.ranges.at(-1);
    if (read === undefined || content === undefined) {
      return undefined;
    }
    const group = this.group(from, read.to, width, content, around);
    if (caption !== undefined) {
      group.parts.push(...this.caption(caption));
    }
    return { to: read.to, parts: [group] };
  }

  /** The caption in a range, and the labels that stand in it. */
  private caption({ from, to }: SourceRange): LatexFigurePart[] {
    const labels: LatexLabel[] = [];
    const text = this.source
      .slice(from, to)
      .replace(/\\label\s*\{([^{}]*)\}/gu, (label: string, name: string, offset: number) => {
        const start = from + offset;
        labels.push({ kind: "label", from: start, to: start + label.length, name });
        return "";
      });
    return text.trim() === ""
      ? labels
      : [{ kind: "caption", from, to, content: latexInlinesOf(text) }, ...labels];
  }

  private group(
    from: number,
    to: number,
    width: string | undefined,
    content: SourceRange,
    around: Surroundings,
  ): LatexGroup {
    const css = width === undefined ? undefined : cssLength(width);
    const widths = width === undefined ? around.widths : [...around.widths, width];
    const parts = this.parts(content.from, content.to, { ...around, widths });
    return { kind: "group", from, to, ...(css === undefined ? {} : { width: css }), parts };
  }

  private image(
    from: number,
    to: number,
    [options = "", file = ""]: ReadonlyArray<string | undefined>,
    around: Surroundings,
  ): LatexDrawing | LatexImage {
    const name = file.trim();
    const size = imageSize(options);
    return WEB_IMAGE.test(name) && !name.includes("\\") && size !== undefined
      ? { kind: "image", from, to, file: name, ...size }
      : this.drawing(from, to, around);
  }

  private drawing(from: number, to: number, { setup, widths }: Surroundings): LatexDrawing {
    const source = this.source.slice(from, to);
    const environments = Array.from(source.matchAll(TIKZ_ENVIRONMENT));
    const input = /^\\input\s*\{\s*[^}]*\.(tikz|tikzcd)\s*\}$/u.exec(source);
    const isLanguage = (name: string): "tikz" | "tikzcd" => (name === "tikzcd" ? name : "tikz");
    const common = {
      kind: "drawing",
      from,
      to,
      setup,
      widths,
      isTikz: HOLDS_TIKZ.test(source),
    } as const;
    if (input !== null) {
      return { ...common, isBare: true, language: isLanguage(input[1]) };
    }
    if (environments.length !== 1) {
      return { ...common, isBare: false, language: "tikz" };
    }
    const [{ index, 1: name }] = environments;
    const language = isLanguage(name);
    const start = from + index;
    const picture = { from: start, to: this.environmentEnd(name, start) ?? to, language };
    return picture.from === from && picture.to === to
      ? { ...common, isBare: true, language, picture }
      : { ...common, isBare: false, language: "tikz", picture };
  }

  private holds(from: number, to: number): boolean {
    return HOLDS_PICTURE.test(this.source.slice(from, to));
  }

  /** The position after the environment that begins at `from`. */
  private environmentEnd(name: string, from: number): number | undefined {
    const mark = new RegExp(String.raw`\\(begin|end)\s*\{${name.replace("*", "\\*")}\}`, "gu");
    mark.lastIndex = from;
    let depth = 0;
    for (let match = mark.exec(this.source); match !== null; match = mark.exec(this.source)) {
      depth += match[1] === "begin" ? 1 : -1;
      if (depth === 0) {
        return mark.lastIndex;
      }
    }
    return undefined;
  }

  /** The arguments at a place, or undefined if one in braces is missing. */
  private arguments(
    from: number,
    pattern: Arguments,
  ):
    | {
        to: number;
        ranges: Array<SourceRange | undefined>;
        texts: Array<string | undefined>;
      }
    | undefined {
    const ranges: Array<SourceRange | undefined> = [];
    let to = from;
    for (const argument of pattern) {
      let at = to;
      while (/\s/u.test(this.source[at] ?? "")) {
        at++;
      }
      const end =
        this.source[at] === (argument === "o" ? "[" : "{") ? groupEnd(this.source, at) : undefined;
      if (end === undefined && argument === "m") {
        return undefined;
      }
      ranges.push(end === undefined ? undefined : { from: at + 1, to: end - 1 });
      to = end ?? to;
    }
    return {
      to,
      ranges,
      texts: ranges.map((range) => range && this.source.slice(range.from, range.to)),
    };
  }

  /** The position after the piece of text at a place. */
  private textEnd(at: number): number {
    const char = this.source[at];
    if (char === "{") {
      return groupEnd(this.source, at) ?? at + 1;
    }
    if (char === "$") {
      const mark = this.source.startsWith("$$", at) ? "$$" : "$";
      const close = this.source.indexOf(mark, at + mark.length);
      return close === -1 ? at + mark.length : close + mark.length;
    }
    if (char !== "\\") {
      return at + 1;
    }
    const begin = this.match(BEGIN, at);
    if (begin !== null) {
      return this.environmentEnd(begin[1], at) ?? at + begin[0].length;
    }
    const command = this.match(COMMAND, at);
    return at + (command === null ? 2 : command[0].length);
  }

  private match(expression: RegExp, at: number): RegExpExecArray | null {
    expression.lastIndex = at;
    return expression.exec(this.source);
  }
}

/** The drawings in the parts of a figure, in the order of the source. */
export function drawingsIn(parts: readonly LatexFigurePart[]): LatexDrawing[] {
  return parts.flatMap((part) =>
    part.kind === "drawing" ? [part] : part.kind === "group" ? drawingsIn(part.parts) : [],
  );
}

function holdsPicture(parts: readonly LatexFigurePart[]): boolean {
  return parts.some(
    (part) =>
      part.kind === "drawing" ||
      part.kind === "image" ||
      (part.kind === "group" && holdsPicture(part.parts)),
  );
}

/** The parts of the figure that a raw TeX block is, if it holds a picture. */
export function latexFigureOf(source: string): LatexFigurePart[] | undefined {
  if (!FIGURE_START.test(source) || !HOLDS_PICTURE.test(source)) {
    return undefined;
  }
  const parts = new FigureReader(maskedComments(source)).parts(0, source.length, {
    setup: [],
    widths: [],
  });
  // The figure is the first thing in the source, or it cannot be read.
  return parts[0]?.kind !== "text" && holdsPicture(parts) ? parts : undefined;
}
