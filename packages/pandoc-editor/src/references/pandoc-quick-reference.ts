/**
 * Syntax displayed by the in-app Pandoc quick reference.
 *
 * Keep cross-reference prefixes here so the editor renderer and the help
 * surface cannot silently drift apart.
 */

export const PANDOC_CITATION_EXAMPLES = [
  { kind: "parenthetical", syntax: "[@Ols04]" },
  { kind: "narrative", syntax: "@Ols04 says …" },
  { kind: "locator", syntax: "[@Ols04, pp. 7-9]" },
  { kind: "prefix-and-suffix", syntax: "[see @Ols04, Lem. 7.1]" },
  { kind: "multiple", syntax: "[see @Ols04; @AEGS23]" },
  { kind: "suppress-author", syntax: "Smith argues this [-@Smith04]." },
] as const;

export const PANDOC_CROSS_REFERENCE_EXAMPLES = [
  {
    kind: "figure",
    prefix: "fig",
    displayName: "Figure",
    label: "![Caption](figure.png){#fig:key}",
    reference: "@fig:key",
  },
  {
    kind: "table",
    prefix: "tbl",
    displayName: "Table",
    label: "::: {#tbl:key}\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n: Caption\n\n:::",
    reference: "@tbl:key",
  },
  {
    kind: "equation",
    prefix: "eq",
    displayName: "Equation",
    label: "$$ E = mc^2 $$ {#eq:key}",
    reference: "@eq:key",
  },
  {
    kind: "section",
    prefix: "sec",
    displayName: "Section",
    label: "## Heading {#sec:key}",
    reference: "@sec:key",
  },
  {
    kind: "listing",
    prefix: "lst",
    displayName: "Listing",
    label: "```{#lst:key}",
    reference: "@lst:key",
  },
] as const;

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

/**
 * The fixed authority for theorem-family identity and presentation.
 * Proof-like divs (`proof`, `sketch`, `solution`) are deliberately absent:
 * they stay unnumbered and unreferenceable.
 */
export const THEOREM_FAMILY_METADATA = [
  { prefix: "thm", divClass: "theorem", displayName: "Theorem" },
  { prefix: "lem", divClass: "lemma", displayName: "Lemma" },
  { prefix: "prop", divClass: "proposition", displayName: "Proposition" },
  { prefix: "cor", divClass: "corollary", displayName: "Corollary" },
  { prefix: "def", divClass: "definition", displayName: "Definition" },
  { prefix: "rmk", divClass: "remark", displayName: "Remark" },
  { prefix: "ex", divClass: "example", displayName: "Example" },
  { prefix: "conj", divClass: "conjecture", displayName: "Conjecture" },
  { prefix: "clm", divClass: "claim", displayName: "Claim" },
  { prefix: "obs", divClass: "observation", displayName: "Observation" },
  { prefix: "qst", divClass: "question", displayName: "Question" },
  { prefix: "prob", divClass: "problem", displayName: "Problem" },
  { prefix: "ass", divClass: "assumption", displayName: "Assumption" },
  { prefix: "warn", divClass: "warning", displayName: "Warning" },
  { prefix: "exr", divClass: "exercise", displayName: "Exercise" },
  { prefix: "cons", divClass: "construction", displayName: "Construction" },
  { prefix: "not", divClass: "notation", displayName: "Notation" },
  { prefix: "conv", divClass: "convention", displayName: "Convention" },
] as const satisfies readonly TheoremFamilyMetadata[];

export type TheoremFamilyPrefix = (typeof THEOREM_FAMILY_METADATA)[number]["prefix"];

export const QUARTO_FAMILY_ALIASES = [
  { prefix: "prp", family: "prop" },
  { prefix: "cnj", family: "conj" },
  { prefix: "exm", family: "ex" },
  { prefix: "rem", family: "rmk" },
  { prefix: "wrn", family: "warn" },
] as const satisfies ReadonlyArray<{ prefix: string; family: TheoremFamilyPrefix }>;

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
