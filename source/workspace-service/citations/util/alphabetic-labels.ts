/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        workLabels, labelSuffixes
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The label that the PDF prints for a work, e.g. [Bac01] or
 *                  [BBS13a]: the alphabetic labels of biblatex. citeproc makes
 *                  another label of its own from the same work, and keeps the
 *                  `citation-label` of a work that has one.
 *
 *                  The rule is that of biblatex and biber (the style
 *                  `alphabetic`):
 *                  - \DeclareLabelalphaTemplate in biblatex.def: the shorthand
 *                    alone; or else the field `label` or the names, then the
 *                    last two characters of the year.
 *                  - One name gives three characters, and up to three names
 *                    give one each. Of a longer list, the first name and `+`
 *                    stand for all (maxalphanames=3, minalphanames=1).
 *                  - normalise_string_label in Biber/Utils.pm: punctuation has
 *                    no place in a label.
 *                  - extraalpha: the cited works with the same label get a, b,
 *                    ... in the order of the bibliography, by name, year, title
 *                    and volume.
 *                  The exports have the same rule in the filter
 *                  `citation-labels.lua` of pandoc-config. Both are compared
 *                  with one table of labels that biber gave
 *                  (test/fixtures/citation-labels.json).
 *
 * END HEADER
 */

import { bibtex } from "astrocite";
import { BibLatexParser, CSLExporter } from "biblatex-csl-converter";

/** The label of one work, and what it is sorted by among the works with the same label. */
export interface WorkLabel {
  label: string;
  order: string[];
}

interface Name {
  family?: string;
  given?: string;
  literal?: string;
  "non-dropping-particle"?: string;
  "dropping-particle"?: string;
}

/** The fields of an entry as the .bib file has them. */
type SourceFields = Partial<Record<string, string>>;

/** The fields that the label needs from the source: a CSL item has no place for them, or changes them. */
const SOURCE_FIELDS = new Set([
  "author",
  "editor",
  "label",
  "options",
  "shortauthor",
  "shorteditor",
  "shorthand",
  "year",
]);

function sourceFields(source: string): Map<string, SourceFields> {
  const entries = new Map<string, SourceFields>();
  for (const entry of bibtex.AST.parse(source).children) {
    if (entry.kind !== "Entry" || entries.has(entry.id)) {
      continue;
    }
    const fields: SourceFields = {};
    for (const { key, value } of entry.properties) {
      const parts = Array.isArray(value) ? value : [value];
      const from = parts[0]?.loc.start.offset;
      const to = parts.at(-1)?.loc.end.offset;
      // A macro has no quotes or braces before it. Its text is not here.
      if (
        SOURCE_FIELDS.has(key) &&
        from !== undefined &&
        (/[{"]/.test(source[from - 1]) || parts[0].kind === "Number")
      ) {
        fields[key] = source.slice(from, to);
      }
    }
    entries.set(entry.id, fields);
  }
  return entries;
}

/** A field of the source as the library reads it in the place of another field. */
function readFieldAs(text: string, field: "title" | "author" | "editor"): unknown {
  const { entries } = new BibLatexParser(`@book{key, ${field} = {${text}}}`).parse();
  return new CSLExporter(entries, false, { useEntryKeys: true }).parse().key?.[field];
}

/** The text without the tags that an item has for italics and the like. */
function withoutTags(text: unknown): string {
  return String(text ?? "").replace(/<[^>]*>/g, "");
}

/** The text without opening, closing and other punctuation and symbols. Dashes stay. */
function plain(text: unknown): string {
  return withoutTags(text)
    .replace(/[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Po}\p{Pc}\p{S}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

function characters(text: string): string[] {
  return Array.from(graphemes.segment(text), ({ segment }) => segment);
}

function first(text: string, count: number): string {
  return characters(text).slice(0, count).join("");
}

/** The parts of a text at a separator that no brace holds. */
function splitOutsideBraces(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (const match of text.matchAll(new RegExp(`\\\\.|[{}]|${separator.source}`, "giu"))) {
    if (match[0] === "{") {
      depth++;
    } else if (match[0] === "}") {
      depth--;
    } else if (depth === 0 && match[0][0] !== "\\") {
      parts.push(text.slice(start, match.index));
      start = match.index + match[0].length;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/**
 * The names as the source has them. The reader of the .bib file drops the
 * braces of a family name and takes the particle out of `{van der Geer}`,
 * which is one name to biblatex.
 */
function withBracedFamilies(names: Name[], source: string | undefined): Name[] {
  if (source === undefined || !names.some((name) => particleOf(name) !== "")) {
    return names;
  }
  const written = splitOutsideBraces(source, /\s+and\s+/);
  return names.map((name, index) => {
    const parts = splitOutsideBraces(written[index] ?? "", /,/);
    if (
      particleOf(name) === "" ||
      parts.length === 1 ||
      splitOutsideBraces(parts[0].trim(), /\s+/).some((word) => /^\p{Ll}/u.test(word))
    ) {
      return name;
    }
    return { family: withoutTags(readFieldAs(`{${parts[0]}}`, "title")), given: name.given };
  });
}

function particleOf(name: Name): string {
  return name["non-dropping-particle"] ?? name["dropping-particle"] ?? "";
}

function familyOf(name: Name): string {
  return name.family ?? name.literal ?? name.given ?? "";
}

/**
 * The letters of one name. The particle has no place in the label, unless the
 * entry says that it belongs to the name; then each part of it gives a letter.
 */
function letters(name: Name, count: number, usePrefix: boolean): string {
  const initials = usePrefix
    ? plain(particleOf(name))
        .split(" ")
        .map((word) => first(word, 1))
        .join("")
    : "";
  return initials + first(plain(familyOf(name)), count);
}

function yearOf(item: CSLItem, source: SourceFields): string {
  const issued = item.issued as { "date-parts"?: unknown[][] } | undefined;
  const start = issued?.["date-parts"]?.[0]?.[0];
  // The year 0 is the open start of a range: biblatex prints no year for it.
  return source.year ?? (Number(start ?? 0) === 0 ? "" : String(start));
}

/** The names that stand for a work, and whether `+` stands for more of them. */
function namesOf(item: CSLItem, source: SourceFields): { names: Name[]; more: boolean } {
  const list = (field: "author" | "editor"): Name[] | undefined => {
    const short = source[`short${field}`];
    const names = short === undefined ? item[field] : readFieldAs(short, field);
    return Array.isArray(names) && names.length > 0
      ? withBracedFamilies(names, short ?? source[field])
      : undefined;
  };
  const names = list("author") ?? list("editor") ?? [];
  const others = names.at(-1)?.literal === "others";
  const given = others ? names.slice(0, -1) : names;
  return given.length > 3
    ? { names: given.slice(0, 1), more: true }
    : { names: given, more: others };
}

function baseLabel(item: CSLItem, source: SourceFields): string {
  if (typeof item["citation-label"] === "string") {
    return item["citation-label"];
  }
  if (source.shorthand !== undefined) {
    return plain(readFieldAs(`{${source.shorthand}}`, "title"));
  }
  const year = characters(plain(yearOf(item, source)))
    .slice(-2)
    .join("");
  if (source.label !== undefined) {
    return plain(readFieldAs(`{${source.label}}`, "title")) + year;
  }
  const { names, more } = namesOf(item, source);
  const usePrefix = /useprefix\s*=\s*true/.test(source.options ?? "");
  return (
    names.map((name) => letters(name, names.length === 1 ? 3 : 1, usePrefix)).join("") +
    (more ? "+" : "") +
    year
  );
}

/** The names, the year, the title and the volume. A year that is no number goes last. */
function orderOf(item: CSLItem, source: SourceFields): string[] {
  const year = yearOf(item, source);
  return [
    namesOf(item, source)
      .names.map((name) => `${particleOf(name)} ${familyOf(name)} ${name.given ?? ""}`.trim())
      .join(" "),
    /^\d+$/.test(year) ? year.padStart(8, "0") : "last",
    withoutTags(item.title),
    withoutTags(item.volume).padStart(8, "0"),
  ];
}

/** The label of each work of a library. `source` is the text of a .bib file. */
export function workLabels(
  items: Record<string, CSLItem>,
  source?: string,
): Record<string, WorkLabel> {
  const entries = source === undefined ? undefined : sourceFields(source);
  return Object.fromEntries(
    Object.entries(items).map(([id, item]) => {
      const fields = entries?.get(id) ?? {};
      return [id, { label: baseLabel(item, fields), order: orderOf(item, fields) }];
    }),
  );
}

// The collation of biber: a space goes before punctuation, and punctuation
// before digits and letters (`variable => 'non-ignorable'`). A capital goes before its small letter.
const { compare } = new Intl.Collator("en", { caseFirst: "upper" });

function compareOrder(a: WorkLabel, b: WorkLabel): number {
  for (const [index, key] of a.order.entries()) {
    const order = compare(key, b.order[index]);
    if (order !== 0) {
      return order;
    }
  }
  return 0;
}

/** 1 is a, 26 is z, 27 is aa. */
function suffix(number: number): string {
  let text = "";
  for (let rest = number; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    text = String.fromCharCode(97 + ((rest - 1) % 26)) + text;
  }
  return text;
}

/** The letter after the label of each cited work whose label another cited work has too. */
export function labelSuffixes(cited: ReadonlyMap<string, WorkLabel>): Map<string, string> {
  const suffixes = new Map<string, string>();
  for (const same of Map.groupBy(cited, ([, { label }]) => label).values()) {
    if (same.length > 1) {
      same
        .sort(([, a], [, b]) => compareOrder(a, b))
        .forEach(([id], index) => suffixes.set(id, suffix(index + 1)));
    }
  }
  return suffixes;
}
