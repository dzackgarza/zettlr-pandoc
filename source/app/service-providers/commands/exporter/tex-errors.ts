/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        texErrorsOfRecipeRun
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The PDF recipe of ~/.pandoc runs latexmk in force mode
 *                  (`_compile-pandoc-latexmk`). For a document with a TeX
 *                  error that still gives a PDF it keeps the PDF, prints one
 *                  report and ends with exit code 0. This function reads the
 *                  errors of TeX from the output of such a run.
 *
 * END HEADER
 */

/** The report of the recipe for a PDF that latexmk wrote with errors. */
const RECIPE_REPORT = /latexmk exited (\d+) but PDF was produced/;

/** The lines around the list of the recipe for a PDF with undefined references. */
const UNDEFINED_START = "Undefined citations or references:";
const UNDEFINED_END = "End of the undefined citations or references";

/** An error of TeX starts a line with this. */
const ERROR_MARK = "! ";

/** The line of the TeX file at which an error is, as TeX prints it. */
const ERROR_LINE = /^l\.\d+ /;

/**
 * The line `l.<number> <text>` of the error that starts at `start`: the first
 * such line before the next error. TeX prints the context of the error
 * between the two.
 */
function lineOfError(output: string[], start: number): string | undefined {
  for (let index = start + 1; index < output.length; index += 1) {
    const line = output[index];
    if (line.startsWith(ERROR_MARK)) {
      return undefined;
    }
    if (ERROR_LINE.test(line)) {
      return line.trimEnd();
    }
  }
  return undefined;
}

/**
 * Each error of TeX in the output of latexmk, in the order of the output.
 * latexmk runs TeX more than one time, so each error is given one time.
 */
export function texErrorsOf(output: string[]): string[] {
  const errors = new Set<string>();
  for (const [index, line] of output.entries()) {
    if (!line.startsWith(ERROR_MARK)) {
      continue;
    }
    const message = line.slice(ERROR_MARK.length).trim();
    const place = lineOfError(output, index);
    errors.add(place === undefined ? message : `${message} ${place}`);
  }
  return [...errors];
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
export function texErrorsOfRecipeRun(output: string[]): string[] {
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
  return errors.length === 0 ? [`latexmk ended with the exit code ${exitCode}.`] : errors;
}
