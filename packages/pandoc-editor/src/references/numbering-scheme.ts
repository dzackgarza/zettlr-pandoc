/**
 * How a TeX template numbers a document: the rules `numbering` of
 * pandoc-config's authoring.json. The PDF counts by them because the styles of
 * the templates do, and the filter cross-references.lua counts by them for each
 * other writer. The editor and an export of the application take the rules from
 * here, so that a reference shows one number everywhere.
 *
 * Renderer-safe: no Node built-ins, filesystem access, or CodeMirror imports.
 */

import { language } from "./generated/authoring";

/** One level of headings. */
export interface SectionLevel {
  /** The key of the words of a reference to a heading of the level (`numberingWords`) */
  word: string;
  /** How the number is written: `1`, `A` or `I`, with a point in front when it follows the number above it */
  number: string;
  /** Whether the number is no part of the numbers below it and does not restart them */
  standsAlone?: boolean;
}

export interface NumberingScheme {
  /** The `--top-level-division` of Pandoc for the template */
  topLevelDivision: string;
  /** The levels of numbered headings, the first is the top level */
  sections: readonly SectionLevel[];
  theorems: {
    /** How many levels of headings stand in front of the number of a theorem */
    within: number;
    /** The classes that count for themselves */
    ownCounter: readonly string[];
  };
  /** How many levels of headings stand in front of the number of each other kind; absent for none */
  within: Readonly<Record<string, number>>;
}

const { numbering } = language;
const TEMPLATES: Readonly<Record<string, string>> = numbering.templates;
const SCHEMES: Readonly<Record<string, NumberingScheme>> = numbering.schemes;

/** The last segment of a path, with either separator; a name stays as it is. */
function baseName(value: string): string {
  return value.slice(Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")) + 1);
}

/** The rules of a TeX template, by its file name. A template that has no rules of its own counts as the default template does. */
export function numberingScheme(template: string): NumberingScheme {
  const name = baseName(template);
  return SCHEMES[Object.hasOwn(TEMPLATES, name) ? TEMPLATES[name] : numbering.defaultScheme];
}
