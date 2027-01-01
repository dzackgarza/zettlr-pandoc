/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        latexListOf, latexInlinesOf
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Reads a LaTeX `itemize`, `enumerate` or `description`
 *                  environment. A list with a command that the reader does not
 *                  know has no reading, so that a preview never leaves out
 *                  something that the author wrote. The text of a figure is
 *                  always read, and such a command is shown as it is written.
 *
 * END HEADER
 */

import { groupEnd, withoutTexComments } from "./tex-commands";

export type LatexInline =
  | { kind: "text"; text: string }
  | { kind: "math"; source: string; display: boolean }
  | { kind: "style"; element: "em" | "strong" | "code" | "span"; content: LatexInline[] }
  | { kind: "line" }
  | { kind: "paragraph" }
  | LatexList;

export interface LatexListItem {
  /** The label that the item gives itself (`\item[label]`). */
  label?: LatexInline[];
  content: LatexInline[];
}

export interface LatexList {
  kind: "list";
  environment: "itemize" | "enumerate" | "description";
  /** The label of an item by its number, if the list states one. */
  labelOf?: (number: number) => string;
  items: LatexListItem[];
}

const STYLES: Record<string, "em" | "strong" | "code" | "span" | undefined> = {
  emph: "em",
  textit: "em",
  textsl: "em",
  textbf: "strong",
  texttt: "code",
  text: "span",
  textrm: "span",
  textnormal: "span",
};

const MATH_ENVIRONMENTS =
  /^(?:equation|align|alignat|flalign|gather|multline|eqnarray|displaymath)\*?$/u;

/** The options of the package enumitem that change only distances. */
const DISTANCES =
  /^(?:noitemsep|nosep|nolistsep|(?:leftmargin|rightmargin|labelsep|labelwidth|labelindent|itemindent|itemsep|topsep|partopsep|parsep|listparindent|align|wide)(?:\s*=.*)?)$/su;

class UnknownLatex extends Error {}

function roman(number: number): string {
  const values: Array<[number, string]> = [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ];
  let rest = number;
  let text = "";
  for (const [value, digits] of values) {
    while (rest >= value) {
      text += digits;
      rest -= value;
    }
  }
  return text;
}

const COUNTERS: Record<string, (number: number) => string> = {
  arabic: String,
  alph: (number) => String.fromCharCode(96 + number),
  Alph: (number) => String.fromCharCode(64 + number),
  roman,
  Roman: (number) => roman(number).toUpperCase(),
};

/** The counter that a letter in the short form of a label stands for (`(a)`, `i.`). */
const SHORT_COUNTERS: Record<string, string> = {
  "1": "arabic",
  a: "alph",
  A: "Alph",
  i: "roman",
  I: "Roman",
};

/** The labels that the option of a list states; undefined for the usual ones. */
function labelsOf(option: string): LatexList["labelOf"] {
  let label: string | undefined;
  for (const part of option.split(",").map((text) => text.trim())) {
    if (part === "" || DISTANCES.test(part)) {
      continue;
    }
    if (label !== undefined) {
      throw new UnknownLatex(option);
    }
    label = part.replace(/^label\s*=\s*/u, "").replace(/^\{(.*)\}$/su, "$1");
  }
  if (label === undefined) {
    return undefined;
  }
  const named =
    /^([^\\{}$A-Za-z0-9]*)\\(arabic|alph|Alph|roman|Roman)\*([^\\{}$A-Za-z0-9]*)$/u.exec(label);
  const short = /^([^\\{}$A-Za-z0-9]*)([1aAiI])([^\\{}$A-Za-z0-9]*)$/u.exec(label);
  const found = named ?? short;
  if (found === null) {
    throw new UnknownLatex(option);
  }
  const [, before, name, after] = found;
  const counter = COUNTERS[named === null ? SHORT_COUNTERS[name] : name];
  return (number) => `${before}${counter(number)}${after}`;
}

function characters(text: string): string {
  return text
    .replaceAll("---", "\u2014")
    .replaceAll("--", "\u2013")
    .replaceAll("``", "\u201c")
    .replaceAll("''", "\u201d")
    .replaceAll("`", "\u2018")
    .replaceAll("'", "\u2019")
    .replace(/\s+/gu, " ")
    .replaceAll("~", "\u00a0");
}

/** Reads the inlines of a piece of LaTeX, in its order. */
class Reader {
  private at = 0;

  constructor(
    private readonly source: string,
    /** Whether a command that the reader does not know is text. */
    private readonly literal = false,
  ) {}

  /** The items up to the end of the list whose `\begin{…}` was read. */
  list(environment: LatexList["environment"]): LatexList {
    this.space();
    const option = this.source[this.at] === "[" ? this.group() : undefined;
    const labelOf = option === undefined ? undefined : labelsOf(option);
    const items: LatexListItem[] = [];
    const end = `\\end{${environment}}`;
    this.space();
    while (!this.source.startsWith(end, this.at)) {
      const item = /\\item(?![A-Za-z@])[ \t]*/uy;
      item.lastIndex = this.at;
      if (!item.test(this.source)) {
        throw new UnknownLatex(this.source.slice(this.at, this.at + 20));
      }
      this.at = item.lastIndex;
      const label = this.source[this.at] === "[" ? this.inGroup() : undefined;
      this.space();
      items.push({ ...(label === undefined ? {} : { label }), content: this.inlines() });
    }
    this.at += end.length;
    return {
      kind: "list",
      environment,
      ...(labelOf === undefined ? {} : { labelOf }),
      items,
    };
  }

  /** The inlines up to the next item, the end of the environment or of the source. */
  inlines(): LatexInline[] {
    const found: LatexInline[] = [];
    let text = "";
    const flush = (): void => {
      if (text !== "") {
        found.push({ kind: "text", text: characters(text) });
        text = "";
      }
    };
    const add = (inline: LatexInline): void => {
      flush();
      found.push(inline);
    };
    while (this.at < this.source.length) {
      const rest = this.source.slice(this.at, this.at + 80);
      const char = rest[0];
      const paragraph = /^[ \t]*\n[ \t]*\n\s*/u.exec(rest);
      if (paragraph !== null) {
        this.space();
        add({ kind: "paragraph" });
        continue;
      }
      if (char === "$") {
        const mark = rest.startsWith("$$") ? "$$" : "$";
        add(this.math(mark, mark, mark === "$$"));
        continue;
      }
      if (char === "{") {
        add({ kind: "style", element: "span", content: this.inGroup() });
        continue;
      }
      if (char !== "\\") {
        if (!this.literal && "}#&^_".includes(char)) {
          throw new UnknownLatex(rest);
        }
        text += char;
        this.at++;
        continue;
      }
      const name = /^\\([A-Za-z@]+)/u.exec(rest)?.[1];
      if (name === undefined) {
        const symbol = rest[1];
        if (symbol === "(" || symbol === "[") {
          add(this.math(`\\${symbol}`, symbol === "(" ? "\\)" : "\\]", symbol === "["));
        } else if (symbol === "\\") {
          this.at += 2;
          add({ kind: "line" });
        } else if (symbol !== undefined && "%&_#$ {}".includes(symbol)) {
          this.at += 2;
          text += symbol;
        } else if (this.literal) {
          this.at += 2;
          text += rest.slice(0, 2);
        } else {
          throw new UnknownLatex(rest);
        }
        continue;
      }
      if (name === "item" || name === "end") {
        break;
      }
      this.at += name.length + 1;
      if (name === "begin") {
        add(this.environment(this.group()));
      } else if (name === "noindent") {
        this.space();
      } else if (name === "ldots" || name === "dots") {
        text += "\u2026";
      } else {
        const element = STYLES[name];
        if (element === undefined || this.source[this.at] !== "{") {
          if (this.literal) {
            text += `\\${name}${this.arguments()}`;
            continue;
          }
          throw new UnknownLatex(rest);
        }
        add({ kind: "style", element, content: this.inGroup() });
      }
    }
    flush();
    return found;
  }

  private environment(name: string): LatexInline {
    if (name === "itemize" || name === "enumerate" || name === "description") {
      return this.list(name);
    }
    if (!MATH_ENVIRONMENTS.test(name)) {
      throw new UnknownLatex(name);
    }
    const close = `\\end{${name}}`;
    const end = this.source.indexOf(close, this.at);
    if (end === -1) {
      throw new UnknownLatex(name);
    }
    const body = this.source.slice(this.at, end);
    this.at = end + close.length;
    return { kind: "math", source: `\\begin{${name}}${body}${close}`, display: true };
  }

  private math(open: string, close: string, display: boolean): LatexInline {
    const start = this.at + open.length;
    let end = start;
    while (end < this.source.length && !this.source.startsWith(close, end)) {
      end += this.source[end] === "\\" ? 2 : 1;
    }
    if (end >= this.source.length) {
      throw new UnknownLatex(open);
    }
    this.at = end + close.length;
    return { kind: "math", source: this.source.slice(start, end), display };
  }

  /** The content of the group in braces or brackets at the place of the reader. */
  private group(): string {
    const end = groupEnd(this.source, this.at);
    if (end === undefined) {
      throw new UnknownLatex(this.source.slice(this.at, this.at + 20));
    }
    const content = this.source.slice(this.at + 1, end - 1);
    this.at = end;
    return content;
  }

  private inGroup(): LatexInline[] {
    return new Reader(this.group(), this.literal).inlines();
  }

  /** The groups after a command, as they are written. */
  private arguments(): string {
    const from = this.at;
    while (this.source[this.at] === "{" || this.source[this.at] === "[") {
      this.group();
    }
    return this.source.slice(from, this.at);
  }

  private space(): void {
    while (this.at < this.source.length && /\s/u.test(this.source[this.at])) {
      this.at++;
    }
  }

  get done(): boolean {
    this.space();
    return this.at === this.source.length;
  }

  static listOf(source: string): LatexList | undefined {
    const begin = /^\s*\\begin\{(itemize|enumerate|description)\}/u.exec(source);
    if (begin === null) {
      return undefined;
    }
    const reader = new Reader(withoutTexComments(source));
    reader.at = begin[0].length;
    const list = reader.list(begin[1] as LatexList["environment"]);
    return reader.done && list.items.length > 0 ? list : undefined;
  }
}

/** The list that a piece of raw TeX is, or undefined if it is anything else. */
export function latexListOf(source: string): LatexList | undefined {
  try {
    return Reader.listOf(source);
  } catch (error) {
    if (error instanceof UnknownLatex) {
      return undefined;
    }
    throw error;
  }
}

/** The text of a caption or beside a picture, in which nothing is left out. */
export function latexInlinesOf(source: string): LatexInline[] {
  for (const literal of [false, true]) {
    try {
      const reader = new Reader(source.trim(), literal);
      const inlines = reader.inlines();
      if (reader.done) {
        return inlines;
      }
    } catch (error) {
      if (!(error instanceof UnknownLatex)) {
        throw error;
      }
    }
  }
  return [{ kind: "text", text: source.trim() }];
}
