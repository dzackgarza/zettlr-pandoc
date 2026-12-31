/**
 * What raw TeX numbers itself: each row of the numbered environments of
 * mathematics, and each captioned figure and table. The environments are
 * those of pandoc-config's authoring.json, and the reading is that of
 * `number_raw_tex` in its filter cross-references.lua.
 *
 * Renderer-safe: no Node built-ins, filesystem access, or CodeMirror imports.
 */

import { language } from "./generated/authoring";

export interface NumberedTex {
  kind: "eq" | "fig" | "tbl";
  /** The argument of the `\label` of a row */
  label?: string;
}

const NUMBERED_MATH: Readonly<Record<string, string>> = language.numbering.mathEnvironments;
const FLOATS: Readonly<Record<string, "fig" | "tbl">> = { figure: "fig", table: "tbl" };
/** These commands give a row another number than the counter does, or none. */
const OWN_NUMBER = new Set(["\\tag", "\\tag*", "\\notag", "\\nonumber"]);

interface Environment {
  name: string;
  /** `each` numbers each row, `whole` the environment, undefined nothing */
  rows: string | undefined;
  /** The count of the open braces around it */
  depth: number;
  hasOwnNumber: boolean;
  label: string | undefined;
}

/** The elements of a piece of TeX that count, in its order. */
export function numberedTex(source: string): NumberedTex[] {
  const numbered: NumberedTex[] = [];
  if (!source.includes("\\")) {
    return numbered;
  }
  const open: Environment[] = [];
  let depth = 0;

  const endRow = (row: Environment): void => {
    if (!row.hasOwnNumber) {
      numbered.push({ kind: "eq", ...(row.label === undefined ? {} : { label: row.label }) });
    }
    row.hasOwnNumber = false;
    row.label = undefined;
  };

  const tokens = /%.*|[{}]|\\(?:[A-Za-z]+\*?|[^])/gu;
  for (const { 0: token, index } of source.matchAll(tokens)) {
    if (token === "{") {
      depth++;
      continue;
    }
    if (token === "}") {
      depth--;
      continue;
    }
    const environment = open.at(-1);
    const argument = (): string | undefined => {
      const group = /\s*\{([^{}]*)\}/uy;
      group.lastIndex = index + token.length;
      return group.exec(source)?.[1];
    };
    if (token === "\\begin") {
      const name = argument();
      if (name !== undefined) {
        const rows = Object.hasOwn(NUMBERED_MATH, name) ? NUMBERED_MATH[name] : undefined;
        open.push({ name, rows, depth, hasOwnNumber: false, label: undefined });
      }
    } else if (token === "\\end" && environment !== undefined && environment.name === argument()) {
      if (environment.rows !== undefined) {
        endRow(environment);
      }
      open.pop();
    } else if (token === "\\caption") {
      const float = open.find(({ name }) => Object.hasOwn(FLOATS, name));
      if (float !== undefined) {
        numbered.push({ kind: FLOATS[float.name] });
      }
    } else if (environment?.rows !== undefined) {
      if (token === "\\\\" && environment.rows === "each" && depth === environment.depth) {
        endRow(environment);
      } else if (OWN_NUMBER.has(token)) {
        environment.hasOwnNumber = true;
      } else if (token === "\\label") {
        environment.label = argument();
      }
    }
  }
  return numbered;
}
