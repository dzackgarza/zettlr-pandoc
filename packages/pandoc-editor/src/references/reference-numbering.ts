/**
 * The numbers of the sections, theorems, formulas, figures, tables and
 * listings of a document, as its PDF prints them.
 *
 * TeX counts a PDF, pandoc-config's filter cross-references.lua counts every
 * other export, and this module counts for the editor. The three count by the
 * same rules (`numbering-scheme.ts`), so a reference has one number
 * everywhere. A change of the rules belongs in authoring.json; a change of the
 * way to count belongs here and in the filter, and
 * test/reference-numbering.spec.ts holds this module to the filter's fixture.
 *
 * Renderer-safe: no Node built-ins, filesystem access, or CodeMirror imports.
 */

import { language } from "./generated/authoring";
import type { NumberingScheme } from "./numbering-scheme";
import type { NumberedElement } from "./types";

/** What a reference to a label prints. */
export interface PrintedReference {
  /** The word in front of the number, such as `lemma` or `fig.` */
  word: string;
  /** The number, in parentheses for a formula */
  number: string;
}

/** The number of a labelled element, and what it counts among. */
export interface NumberedTarget {
  /** The key of its words, as `lemma`, `eq` or `subsec` */
  kind: string;
  /** The number without the parentheses that a reference to a formula has */
  number: string;
  /** The last part of the number */
  count: number;
  /** What the count belongs to: two elements with one scope follow each other by their counts */
  scope: string;
}

/**
 * How far the counters of a PDF have come, as the metadata field
 * `numbering-context` of the filter cross-references.lua takes it.
 */
interface CountersState {
  sections: number[];
  counts: Record<string, number>;
  scopes: Record<string, string>;
  lastSection: NumberedTarget;
}

/**
 * What the numbers of a part of a document come from: the metadata field
 * `numbering-context` of the filter cross-references.lua.
 */
export interface NumberingContext extends CountersState {
  /** The labels that the part refers to, each with its place among the others */
  targets: Record<string, NumberedTarget & { place: number }>;
  /** The TeX template whose rules the numbers follow; empty for the default one */
  template: string;
}

export interface DocumentNumbers {
  /** The number of each label; the first element with a label has it */
  references: Map<string, NumberedTarget>;
  /** The number of each heading, in the order of the text; empty for one that has none */
  headings: string[];
}

const WORDS: Readonly<Record<string, readonly string[]>> = language.numbering.words;
const THEOREM_NAMES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    language.theorems.map(({ divClass, displayName }) => [divClass, displayName]),
  ),
  ...language.numberedOnly,
};

/** Whether a div of this class is a numbered theorem. A proof has no number. */
export function numbersTheorem(divClass: string): boolean {
  return Object.hasOwn(THEOREM_NAMES, divClass);
}

function wordOf(kind: string): string {
  return Object.hasOwn(WORDS, kind) ? WORDS[kind][0] : THEOREM_NAMES[kind].toLowerCase();
}

/** What a reference to an element prints. */
export function printedReference({ kind, number }: NumberedTarget): PrintedReference {
  return { word: wordOf(kind), number: kind === "eq" ? `(${number})` : number };
}

const ROMAN: ReadonlyArray<readonly [number, string]> = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

function roman(count: number): string {
  let rest = count;
  let text = "";
  for (const [value, digits] of ROMAN) {
    while (rest >= value) {
      text += digits;
      rest -= value;
    }
  }
  return text;
}

/** Writes a count as the style of its level does: `1`, `A` or `I`, after its separator. */
function written(style: string, count: number): string {
  const separator = style.slice(0, -1);
  switch (style.at(-1)) {
    case "I":
      return separator + roman(count);
    case "A":
      return count === 0 ? separator : separator + String.fromCharCode(64 + count);
    default:
      return `${separator}${count}`;
  }
}

/** The counters of one PDF, which go on from one of its files to the next. */
export class NumberCounters {
  private readonly sections: number[];
  /** The count of each other counter, and the sections in which it began */
  private readonly counts = new Map<string, { scope: string; count: number }>();
  private lastSection: NumberedTarget = { kind: "sec", number: "", count: 0, scope: "" };

  constructor(private readonly scheme: NumberingScheme) {
    this.sections = scheme.sections.map(() => 0);
  }

  get state(): CountersState {
    const counters = [...this.counts];
    return {
      sections: [...this.sections],
      counts: Object.fromEntries(counters.map(([name, { count }]) => [name, count])),
      scopes: Object.fromEntries(counters.map(([name, { scope }]) => [name, scope])),
      lastSection: this.lastSection,
    };
  }

  /** Counts the elements of the next file. */
  number(elements: readonly NumberedElement[]): DocumentNumbers {
    const references: DocumentNumbers["references"] = new Map();
    const headings: string[] = [];
    const refer = (label: string | undefined, target: NumberedTarget): void => {
      if (label !== undefined && !references.has(label)) {
        references.set(label, target);
      }
    };
    for (const element of elements) {
      switch (element.kind) {
        case "heading": {
          const own = element.unnumbered !== true && this.countHeading(element.level);
          headings.push(own ? this.lastSection.number : "");
          refer(element.label, this.lastSection);
          break;
        }
        case "theorem": {
          const { divClass, label } = element;
          refer(label, { kind: divClass, ...this.countTheorem(divClass) });
          break;
        }
        case "fig": {
          const figure = this.countElement("fig");
          refer(element.label, { kind: "fig", ...figure });
          for (const [index, part] of (element.parts ?? []).entries()) {
            refer(part ?? undefined, {
              kind: "fig",
              number: figure.number + String.fromCharCode(97 + index),
              count: index + 1,
              scope: `figure ${figure.number}`,
            });
          }
          break;
        }
        default:
          refer(element.label, { kind: element.kind, ...this.countElement(element.kind) });
      }
    }
    return { references, headings };
  }

  /** The number of the section at a level. TeX prints a level that has not begun with the count zero. */
  private sectionNumber(level: number): string {
    return this.scheme.sections
      .slice(0, level)
      .map(({ number, standsAlone }, index) =>
        standsAlone === true && index + 1 !== level ? "" : written(number, this.sections[index]),
      )
      .join("");
  }

  /**
   * Counts a heading. The answer is false for a level that the template does
   * not number: a reference to such a heading prints the number of the section
   * around it.
   */
  private countHeading(level: number): boolean {
    const rules = this.scheme.sections;
    if (level > rules.length) {
      return false;
    }
    const { word, standsAlone } = rules[level - 1];
    this.sections[level - 1]++;
    if (standsAlone !== true) {
      this.sections.fill(0, level);
    }
    this.lastSection = {
      kind: word,
      number: this.sectionNumber(level),
      count: this.sections[level - 1],
      scope: `${level} ${this.sectionNumber(level - 1)}`,
    };
    return true;
  }

  /** Counts one more of a counter that begins again with each section of the level `within`. */
  private step(counter: string, within: number): { count: number; scope: string; section: string } {
    const scope = this.sections
      .slice(0, within)
      .filter((_count, index) => this.scheme.sections[index].standsAlone !== true)
      .join(".");
    const last = this.counts.get(counter);
    const count = last?.scope === scope ? last.count + 1 : 1;
    this.counts.set(counter, { scope, count });
    return { count, scope, section: within === 0 ? "" : this.sectionNumber(within) };
  }

  private countTheorem(divClass: string): Omit<NumberedTarget, "kind"> {
    const { within, ownCounter } = this.scheme.theorems;
    const { count, scope, section } = this.step(
      ownCounter.includes(divClass) ? divClass : "theorem",
      within,
    );
    return { number: within === 0 ? `${count}` : `${section}.${count}`, count, scope };
  }

  /** A chapter that has not begun is no part of the number of a figure: the report class writes it so. */
  private countElement(kind: string): Omit<NumberedTarget, "kind"> {
    const within = Object.hasOwn(this.scheme.within, kind) ? this.scheme.within[kind] : 0;
    const { count, scope, section } = this.step(kind, within);
    const hasBegun = within > 0 && this.sections[within - 1] > 0;
    return { number: hasBegun ? `${section}.${count}` : `${count}`, count, scope };
  }
}
