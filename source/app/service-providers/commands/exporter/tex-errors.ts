/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        texErrorsOf, texErrorsOfRecipeRun, inDocuments
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The PDF recipe of ~/.pandoc runs latexmk in force mode
 *                  (`_compile-pandoc-latexmk`). For a document with a TeX
 *                  error that still gives a PDF it keeps the PDF, prints one
 *                  report and ends with exit code 0. This file reads the
 *                  errors of TeX from the output of a run, and finds the
 *                  place of each in the documents.
 *
 * END HEADER
 */

import type { DocumentError } from "@dts/common/author-message";

/** The report of the recipe for a PDF that latexmk wrote with errors. */
const RECIPE_REPORT = /latexmk exited (\d+) but PDF was produced/;

/** The lines around the list of the recipe for a PDF with undefined references. */
const UNDEFINED_START = "Undefined citations or references:";
const UNDEFINED_END = "End of the undefined citations or references";

/** An error of TeX starts a line with this. */
const ERROR_MARK = "! ";

/** TeX ends without a PDF. The error before this is the cause. */
const STOP = /^(?:Emergency stop|\s*==> Fatal error occurred)/;

/** The line of the TeX file at which an error is, as TeX prints it. */
const ERROR_LINE = /^l\.(\d+) (.*)/;

/** An error of TeX. */
export interface TexError {
  message: string;
  /** The line of the TeX file, and what TeX has read of it. */
  at?: { line: number; text: string };
}

/**
 * The line `l.<number> <text>` of the error that starts at `start`: the first
 * such line before the next error. TeX prints the context of the error
 * between the two.
 */
function lineOfError(output: string[], start: number): TexError["at"] {
  for (let index = start + 1; index < output.length; index += 1) {
    const line = output[index];
    if (line.startsWith(ERROR_MARK)) {
      return undefined;
    }
    const found = ERROR_LINE.exec(line);
    if (found !== null) {
      return { line: Number(found[1]), text: found[2].trimEnd() };
    }
  }
  return undefined;
}

/**
 * Each error of TeX in the output of latexmk. The one that stopped TeX comes
 * first; the others are in the order of the
 * output. latexmk runs TeX more than one time, so each error is given one time.
 */
export function texErrorsOf(output: string[]): TexError[] {
  const errors = new Map<string, TexError>();
  const stopped = new Set<TexError>();
  let last: TexError | undefined;
  for (const [index, line] of output.entries()) {
    if (!line.startsWith(ERROR_MARK)) {
      continue;
    }
    const message = line.slice(ERROR_MARK.length).trim();
    const at = lineOfError(output, index);
    if (STOP.test(message) && last !== undefined) {
      last.at ??= at;
      stopped.add(last);
      continue;
    }
    const key = `${message} ${at?.line} ${at?.text}`;
    last = errors.get(key) ?? { message, at };
    errors.set(key, last);
  }
  return [...new Set([...stopped, ...errors.values()])];
}

/** A document of an export. */
export interface ExportedText {
  path: string;
  text: string;
}

/** The last command of a line, or its last word, with the argument after it. */
const LAST_TOKEN = /(?:\\(?:[A-Za-z@]+\*?|.)|[^\s\\]+)\s*(?:\{[^{}]*\})?$/u;

/** The end of the longest part before the end of `read` that `text` has, and its length. */
function longestEnd(text: string, read: string): { length: number; ends: number[] } {
  let found = 0;
  let missing = read.length + 1;
  while (missing - found > 1) {
    const length = Math.floor((found + missing) / 2);
    if (text.includes(read.slice(read.length - length))) {
      found = length;
    } else {
      missing = length;
    }
  }
  const ends: number[] = [];
  const part = read.slice(read.length - found);
  for (let at = text.indexOf(part); found > 0 && at !== -1; at = text.indexOf(part, at + 1)) {
    ends.push(at + found);
  }
  return { length: found, ends };
}

/**
 * The line of a document that TeX was reading. Pandoc writes the formulas and
 * the TeX of a document as they are, so the end of what TeX has read of its
 * line stands in the document. Undefined for what stands there more than once.
 */
function placeOf({ at }: TexError, documents: readonly ExportedText[]): DocumentError["place"] {
  const token = at === undefined ? undefined : LAST_TOKEN.exec(at.text)?.[0];
  if (at === undefined || token === undefined) {
    return undefined;
  }
  // Pandoc writes the delimiters of LaTeX for the dollars of a document.
  const dollars = at.text.replace(/\\[()]/gu, "$").replace(/\\[[\]]/gu, "$$$$");
  const matches = documents.flatMap(({ path, text }) =>
    [at.text, dollars].map((read) => ({ path, text, ...longestEnd(text, read) })),
  );
  const longest = Math.max(...matches.map(({ length }) => length));
  const places = new Map(
    matches
      .filter(({ length }) => length === longest)
      .flatMap(({ path, text, ends }) =>
        ends.map((end) => [
          `${path}:${end}`,
          { path, line: text.slice(0, end).split("\n").length },
        ]),
      ),
  );
  return longest >= token.length && places.size === 1 ? [...places.values()][0] : undefined;
}

/** The errors of TeX as the author reads them: at a line of a document, or of the TeX file. */
export function inDocuments(
  errors: readonly TexError[],
  documents: readonly ExportedText[],
): DocumentError[] {
  return errors.map((error) => {
    const { message, at } = error;
    const place = placeOf(error, documents);
    if (at === undefined) {
      return { text: message };
    }
    return place === undefined
      ? { text: `${message} l.${at.line} ${at.text}` }
      : { text: `${message} ${at.text}`, place };
  });
}

/**
 * The citations and references without a target that the recipe names for a
 * PDF that it wrote all the same: "Citation 'FS86'".
 */
export function undefinedReferencesOfRecipeRun(output: string[]): string[] {
  const start = output.findIndex((line) => line.includes(UNDEFINED_START));
  const end = output.findIndex((line) => line.includes(UNDEFINED_END));
  return start === -1 || end === -1 ? [] : output.slice(start + 1, end);
}

/**
 * The errors that TeX reported in a run of the PDF recipe that still wrote
 * its PDF. The recipe decides whether TeX failed: without its report the run
 * has no error. A run whose report comes with no
 * error of TeX gives the exit code of latexmk.
 *
 * @param   {string[]}  output  The standard output of the recipe, by line
 *
 * @return  {string[]}          One entry for each error; empty for a run
 *                              without the report of the recipe
 */
export function texErrorsOfRecipeRun(output: string[]): TexError[] {
  let exitCode: string | undefined;
  for (const line of output) {
    const report = RECIPE_REPORT.exec(line);
    if (report !== null) {
      exitCode = report[1];
    }
  }
  if (exitCode === undefined) {
    return [];
  }

  const errors = texErrorsOf(output);
  return errors.length === 0
    ? [{ message: `latexmk ended with the exit code ${exitCode}.` }]
    : errors;
}
