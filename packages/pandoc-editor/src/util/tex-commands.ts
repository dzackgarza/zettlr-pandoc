/**
 * The TeX commands that a document defines (`\newcommand`,
 * `\DeclareMathOperator`, `\def`, ...). Pandoc expands them in the formulas
 * after the definition (`latex_macros`), and the figure filter of the author
 * (`filters/tikzcd.lua` in pandoc-config) puts them into the job of a figure.
 * A formula and a figure in the editor take the same ones from here.
 */

/** What follows the name of a defined command: its groups in braces. */
const GROUPS_AFTER_NAME: Readonly<Record<string, number>> = {
  newcommand: 1,
  renewcommand: 1,
  providecommand: 1,
  DeclareRobustCommand: 1,
  DeclareMathOperator: 1,
  DeclarePairedDelimiter: 2,
  DeclarePairedDelimiterX: 3,
  NewDocumentCommand: 2,
  RenewDocumentCommand: 2,
  ProvideDocumentCommand: 2,
  DeclareDocumentCommand: 2,
};

const PRIMITIVES: ReadonlySet<string> = new Set(["def", "gdef", "edef", "xdef", "let"]);

/** The declarers that replace an earlier definition; `\newcommand` does not. */
const REPLACING: ReadonlySet<string> = new Set([
  "renewcommand",
  "DeclareRobustCommand",
  "RenewDocumentCommand",
  "DeclareDocumentCommand",
  ...PRIMITIVES,
]);

export interface TexDefinition {
  /** The name of the command without its backslash. */
  name: string;
  /** The definition as TeX, without comments. */
  text: string;
  replaces: boolean;
}

/**
 * The source without its TeX comments. A `%` after an odd number of
 * backslashes is a character.
 */
export function withoutTexComments(source: string): string {
  return source.includes("%") ? source.replace(/(?<!\\)((?:\\\\)*)%.*/gu, "$1") : source;
}

/** The position after the group in braces or brackets that opens at `from`. */
export function groupEnd(source: string, from: number): number | undefined {
  const open = source[from];
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  for (let at = from; at < source.length; at++) {
    const char = source[at];
    if (char === "\\") {
      at++;
    } else if (char === open) {
      depth++;
    } else if (char === close) {
      depth--;
      if (depth === 0) {
        return at + 1;
      }
    }
  }
  return undefined;
}

function afterSpace(source: string, from: number): number {
  let at = from;
  while (at < source.length && /\s/u.test(source[at])) {
    at++;
  }
  return at;
}

function definitionEnd(source: string, declarer: string, afterName: number): number | undefined {
  if (declarer === "let") {
    const token = /\s*=?\s*(?:\\[A-Za-z@]+|\\.|\S)/uy;
    token.lastIndex = afterName;
    return token.test(source) ? token.lastIndex : undefined;
  }
  if (PRIMITIVES.has(declarer)) {
    const body = source.indexOf("{", afterName);
    return body === -1 ? undefined : groupEnd(source, body);
  }
  let at: number | undefined = afterSpace(source, afterName);
  while (at !== undefined && source[at] === "[") {
    const option = groupEnd(source, at);
    at = option === undefined ? undefined : afterSpace(source, option);
  }
  let end: number | undefined;
  for (let group = 0; group < GROUPS_AFTER_NAME[declarer]; group++) {
    if (at === undefined || source[at] !== "{") {
      return undefined;
    }
    end = groupEnd(source, at);
    at = end === undefined ? undefined : afterSpace(source, end);
  }
  return end;
}

const DECLARER_RE = new RegExp(
  String.raw`\\(${[...Object.keys(GROUPS_AFTER_NAME), ...PRIMITIVES].join("|")})(?![A-Za-z@])\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))`,
  "gu",
);

/** The position after the definition that begins at `from`, if one does. */
export function texDefinitionEnd(source: string, from: number): number | undefined {
  const declarer = new RegExp(DECLARER_RE.source, "uy");
  declarer.lastIndex = from;
  const match = declarer.exec(source);
  return match === null ? undefined : definitionEnd(source, match[1], declarer.lastIndex);
}

/** The definitions in a piece of raw TeX, and the TeX that defines nothing. */
interface ReadTex {
  definitions: TexDefinition[];
  rest: string;
}

/** An environment is a TeX group, so what it defines ends with it. */
function readTex(rawTex: string): ReadTex {
  const definitions: TexDefinition[] = [];
  if (!rawTex.includes("\\") || /^\s*\\begin(?![A-Za-z@])/u.test(rawTex)) {
    return { definitions, rest: rawTex };
  }
  const source = withoutTexComments(rawTex);
  let rest = "";
  let read = 0;
  const declarers = new RegExp(DECLARER_RE);
  for (let match = declarers.exec(source); match !== null; match = declarers.exec(source)) {
    const [, declarer, braced, bare] = match;
    const end = definitionEnd(source, declarer, declarers.lastIndex);
    if (end === undefined) {
      continue;
    }
    definitions.push({
      name: braced ?? bare,
      text: source.slice(match.index, end),
      replaces: REPLACING.has(declarer),
    });
    declarers.lastIndex = end;
    rest += source.slice(read, match.index);
    read = end;
  }
  return { definitions, rest: rest + source.slice(read) };
}

/** The definitions in a piece of raw TeX, in its order. */
export function texDefinitionsIn(rawTex: string): TexDefinition[] {
  return readTex(rawTex).definitions;
}

/** The definitions of raw TeX that holds nothing else but comments. */
export function onlyTexDefinitions(rawTex: string): TexDefinition[] | undefined {
  const { definitions, rest } = readTex(rawTex);
  return definitions.length > 0 && rest.trim() === "" ? definitions : undefined;
}

/** The names of the commands in a piece of TeX, without their backslash. */
export function texCommandNames(source: string): string[] {
  return source.includes("\\")
    ? Array.from(source.matchAll(/\\([A-Za-z@]+)/gu), (match) => match[1])
    : [];
}

/** Where a piece of TeX gets the commands that it uses. */
export interface TexScope {
  /** The definitions that a piece of TeX uses, as TeX. */
  usedBy: (source: string) => string;
}

interface EffectiveDefinition extends TexDefinition {
  /** The number of definitions that the document has before this one. */
  order: number;
}

/**
 * The commands of a document in the order of their definitions. A place in
 * the document is the number of definitions before it. A part of a document
 * has the commands of the document around it too.
 */
export class TexCommands {
  private readonly byName = new Map<string, EffectiveDefinition[]>();
  private count = 0;

  constructor(
    definitions: Iterable<TexDefinition> = [],
    private readonly around?: TexScope,
  ) {
    this.add(definitions);
  }

  /** The number of definitions. */
  get size(): number {
    return this.count;
  }

  add(definitions: Iterable<TexDefinition>): void {
    for (const definition of definitions) {
      const effective = { ...definition, order: this.count++ };
      const known = this.byName.get(definition.name);
      if (known === undefined) {
        this.byName.set(definition.name, [effective]);
      } else if (definition.replaces) {
        known.push(effective);
      }
    }
  }

  /**
   * The definitions that a piece of TeX uses, also through another command,
   * as TeX. The rest of the document can change without a change to this
   * value, so a formula or a figure is made again only for its own commands.
   */
  usedBy(source: string, place = this.count): string {
    const used = new Map<string, EffectiveDefinition>();
    const visit = (tex: string): void => {
      for (const name of texCommandNames(tex)) {
        const definition = used.has(name) ? undefined : this.at(name, place);
        if (definition !== undefined) {
          used.set(name, definition);
          visit(definition.text);
        }
      }
    };
    if (this.count > 0) {
      visit(source);
    }
    const own = asTex(used.values());
    const outer = this.around?.usedBy(own === "" ? source : `${own}\n${source}`) ?? "";
    return own === "" || outer === "" ? outer + own : `${outer}\n${own}`;
  }

  /** All definitions before a place, as TeX. */
  before(place = this.count): string {
    const all = Array.from(this.byName.keys(), (name) => this.at(name, place));
    return asTex(all.filter((definition) => definition !== undefined));
  }

  /** The names, and the names of the commands that use one of them. */
  dependentsOf(names: Iterable<string>): Set<string> {
    const users = new Map<string, Set<string>>();
    for (const [name, definitions] of this.byName) {
      for (const used of definitions.flatMap(({ text }) => texCommandNames(text))) {
        const known = users.get(used);
        if (known === undefined) {
          users.set(used, new Set([name]));
        } else {
          known.add(name);
        }
      }
    }
    const found = new Set(names);
    for (const name of found) {
      for (const user of users.get(name) ?? []) {
        found.add(user);
      }
    }
    return found;
  }

  private at(name: string, place: number): EffectiveDefinition | undefined {
    return this.byName.get(name)?.findLast(({ order }) => order < place);
  }
}

function asTex(definitions: Iterable<EffectiveDefinition>): string {
  return Array.from(definitions)
    .sort((a, b) => a.order - b.order)
    .map(({ text }) => text)
    .join("\n");
}
