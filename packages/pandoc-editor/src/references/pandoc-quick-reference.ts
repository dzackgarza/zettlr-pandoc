import { language } from "./generated/authoring";

export const PANDOC_CITATION_EXAMPLES = [
  { kind: "parenthetical", syntax: "[@Ols04]" },
  { kind: "narrative", syntax: "@Ols04 says …" },
  { kind: "locator", syntax: "[@Ols04, pp. 7-9]" },
  { kind: "prefix-and-suffix", syntax: "[see @Ols04, Lem. 7.1]" },
  { kind: "multiple", syntax: "[see @Ols04; @AEGS23]" },
  { kind: "suppress-author", syntax: "Smith argues this [-@Smith04]." },
] as const;

export const PANDOC_CROSS_REFERENCE_EXAMPLES = language.crossrefs;

export const PANDOC_REFERENCE_MODIFIERS = [
  { kind: "group", syntax: "[@fig:first; @fig:second]" },
  { kind: "custom-prefix", syntax: "[See @fig:key]" },
  { kind: "suppress-prefix", syntax: "[-@fig:key]" },
] as const;

export const PANDOC_ATTRIBUTE_EXAMPLES = [
  { kind: "attributes", syntax: '{#identifier .class key="value"}' },
  { kind: "fenced-div", syntax: "::: {.theorem #main-result}\nContent\n:::" },
  { kind: "bracketed-span", syntax: "[text]{.class #identifier}" },
] as const;

/**
 * The crossref label-family authority (review B5): the typed model's
 * CROSSREF_FAMILIES tuple in references/types.ts is DERIVED from this
 * list, so the help examples and the reference model cannot drift apart.
 */
export const PANDOC_CROSSREF_PREFIXES = PANDOC_CROSS_REFERENCE_EXAMPLES.map(
  (example) => example.prefix,
);

/**
 * The shared quick-help text filter (issue #1, review A2 / US-06): keeps the
 * entries whose named parts contain the query as a case-insensitive
 * substring. The empty query keeps everything. Each help section supplies
 * its own partsOf projection (titles, details, syntax, examples), so the
 * component never grows a parallel hand-authored matcher.
 *
 * @param   {readonly T[]}                          entries  The section's entries
 * @param   {string}                                query    The typed filter query
 * @param   {(entry: T) => Array<string|undefined>} partsOf  The searchable parts
 *
 * @return  {T[]}                                            The matching entries
 */
export function filterHelpEntries<T>(
  entries: readonly T[],
  query: string,
  partsOf: (entry: T) => Array<string | undefined>,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return [...entries];
  }

  return entries.filter((entry) => {
    return partsOf(entry).some((part) => part !== undefined && part.toLowerCase().includes(needle));
  });
}

export function isSupportedPandocCrossref(id: string): boolean {
  return PANDOC_CROSSREF_PREFIXES.some(
    (prefix) => id.startsWith(`${prefix}:`) || id.startsWith(`${prefix}-`),
  );
}

/**
 * One referenceable theorem-like family. Identity, fenced-div class, and
 * display name are authored together so no consumer can add a family while
 * omitting the word rendered for it.
 */
export interface TheoremFamilyMetadata {
  prefix: string;
  divClass: string;
  displayName: string;
}

export const THEOREM_FAMILY_METADATA = language.theorems;

export type TheoremFamilyPrefix = (typeof THEOREM_FAMILY_METADATA)[number]["prefix"];

export const QUARTO_FAMILY_ALIASES = language.aliases;

export const THEOREM_CLASS_TO_PREFIX: Readonly<Record<string, TheoremFamilyPrefix>> =
  Object.fromEntries([
    ...THEOREM_FAMILY_METADATA.flatMap((metadata) => [
      [metadata.divClass, metadata.prefix],
      [metadata.prefix, metadata.prefix],
    ]),
    ...QUARTO_FAMILY_ALIASES.map((alias) => [alias.prefix, alias.family]),
  ]);

export const REFERENCEABLE_DIV_CLASSES: readonly string[] = Object.keys(THEOREM_CLASS_TO_PREFIX);

/**
 * Returns the fenced-div class owned by a supported theorem family.
 */
export function theoremDivClass(prefix: TheoremFamilyPrefix): string {
  for (const metadata of THEOREM_FAMILY_METADATA) {
    if (metadata.prefix === prefix) {
      return metadata.divClass;
    }
  }

  throw new Error(`Theorem family ${prefix} has no fenced-div metadata`);
}

export function isReferenceableDivClass(className: string): boolean {
  return REFERENCEABLE_DIV_CLASSES.includes(className.toLowerCase());
}

/**
 * One fenced-div labeling example pairing a theorem-div label prefix with
 * the exact authored syntax that defines and cites it.
 */
export interface TheoremDivExample {
  /** The authored label prefix */
  prefix: string;
  /** The fenced-div class the prefix labels */
  divClass: string;
  /** The name of the family, as the metadata registry gives it */
  displayName: string;
  /** The exact authored definition example */
  label: string;
  /** The exact authored reference example */
  reference: string;
}

/**
 * The exact fenced-div prefix examples the quick help shows: one for each
 * entry of `THEOREM_FAMILY_METADATA`, with its name, label
 * `::: {.<divClass> #<prefix>:key}` and reference `@<prefix>:key`. Proof-like
 * divs are absent: no ID cites them.
 */
export const THEOREM_DIV_EXAMPLES: readonly TheoremDivExample[] = THEOREM_FAMILY_METADATA.map(
  (metadata) => ({
    prefix: metadata.prefix,
    divClass: metadata.divClass,
    displayName: metadata.displayName,
    label: `::: {.${metadata.divClass} #${metadata.prefix}:key}`,
    reference: `@${metadata.prefix}:key`,
  }),
);
