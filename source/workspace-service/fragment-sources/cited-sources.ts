/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The library and the macros of a fragment
 * CVM-Role:        Utility Functions
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Pandoc reads the whole library and all macros of an export,
 *                  which takes longer than the rest of its work for a few
 *                  paragraphs. A fragment gives it only the entries and the
 *                  definitions that its text uses (#354). One more than that
 *                  changes nothing in the result, so each case that is not
 *                  plain keeps more.
 *
 * END HEADER
 */

import { groupEnd, TexCommands, texDefinitionsIn } from "@dzack/pandoc-editor/util/tex-commands";
import type { CitationForms } from "../citations/util/citation-forms";

/** The start of an entry of a BibTeX file. */
const ENTRY = /@\s*([A-Za-z]+)\s*([{(])/gu;
/** The entries that the others read. */
const SHARED = new Set(["string", "preamble"]);
/** The fields that name other entries. */
const RELATION =
  /\b(?:crossref|xref|xdata|related|entryset|ids)\s*=\s*(?:\{([^{}]*)\}|"([^"]*)")/giu;
const CITED = /@\{([^{}]+)\}|@([^\s\][;,{}]+)/gu;

interface Entry {
  key: string;
  source: string;
}

/**
 * The keys that the text can cite. A key ends before the punctuation of its
 * sentence, and each of its beginnings can be the key.
 */
function citableKeys(text: string): Set<string> {
  const keys = new Set<string>();
  for (const [, braced, bare] of text.matchAll(CITED)) {
    if (braced !== undefined) {
      keys.add(braced);
      continue;
    }
    for (let key = bare; key !== ""; key = key.replace(/(?:[\p{L}\p{N}_]+|[^\p{L}\p{N}_])$/u, "")) {
      keys.add(key);
    }
  }
  return keys;
}

/**
 * The entries of a BibTeX library that a text cites, with those that they
 * refer to, as a library. Undefined when only the whole library is certain to
 * have them all: the text cites every work (`@*`), or an entry is not written
 * in balanced braces.
 *
 * @param   {string}         library  The content of the library
 * @param   {string}         text     The Markdown of the fragment
 * @param   {CitationForms}  forms    The citation forms of ~/.pandoc
 */
export function citedEntries(
  library: string,
  text: string,
  forms: Pick<CitationForms, "resolve">,
): string | undefined {
  const entries: Entry[] = [];
  const shared: string[] = [];
  ENTRY.lastIndex = 0;
  for (let match = ENTRY.exec(library); match !== null; match = ENTRY.exec(library)) {
    const type = match[1].toLowerCase();
    if (type === "comment") {
      continue;
    }
    const end = match[2] === "{" ? groupEnd(library, ENTRY.lastIndex - 1) : undefined;
    if (end === undefined) {
      return undefined;
    }
    const source = library.slice(match.index, end);
    if (SHARED.has(type)) {
      shared.push(source);
    } else {
      const from = ENTRY.lastIndex - match.index;
      entries.push({ key: source.slice(from, source.indexOf(",", from)).trim(), source });
    }
    ENTRY.lastIndex = end;
  }

  const wanted = citableKeys(text);
  if (wanted.has("*")) {
    return undefined;
  }
  for (const key of [...wanted]) {
    wanted.add(forms.resolve(key).key);
  }
  const cited = new Set<Entry>();
  for (let size = -1; cited.size > size; ) {
    size = cited.size;
    for (const entry of entries) {
      if (!cited.has(entry) && (wanted.has(entry.key) || isNamed(entry, wanted))) {
        cited.add(entry);
        for (const key of relationsOf(entry)) {
          wanted.add(key);
        }
      }
    }
  }
  return [...shared, ...entries.filter((entry) => cited.has(entry)).map(({ source }) => source)]
    .join("\n\n")
    .concat("\n");
}

/** The keys in the fields of an entry that name other entries, or the entry itself (`ids`). */
function relationsOf({ source }: Entry): string[] {
  return Array.from(source.matchAll(RELATION), ([, braced, quoted]) => braced ?? quoted)
    .flatMap((keys) => keys.split(","))
    .map((key) => key.trim());
}

/** Whether the text cites another name of an entry. */
function isNamed({ source }: Entry, wanted: ReadonlySet<string>): boolean {
  const ids = /\bids\s*=\s*\{([^{}]*)\}/iu.exec(source);
  return ids !== null && ids[1].split(",").some((key) => wanted.has(key.trim()));
}

/**
 * The definitions of a macro input (`MACRO_INPUT`) that a text uses, as a
 * macro input.
 */
export function usedMacros(macroInput: string, text: string): string {
  const commands = new TexCommands(texDefinitionsIn(macroInput));
  return `::: {.math-macros}\n${commands.usedBy(text)}\n:::\n`;
}
