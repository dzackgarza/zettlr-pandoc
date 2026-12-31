/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        A recipe runner that records its runs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A PDF export starts `just` with a literal argument vector.
 *                  A spec of that export puts this `just` first on the PATH
 *                  of its process. It is a real executable: it records its
 *                  working directory and each argument as the process got
 *                  them, and leaves the file that the recipe leaves,
 *                  "<title>-<date>.pdf". For `compile-pandoc` it also keeps
 *                  the text of the input and the wikilink map of the
 *                  export. No application code is replaced.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * What the recipe prints for a PDF that TeX wrote with an error: the lines of
 * a run of `compile-pandoc` on a document with `\\undefinedmacro{genus}`.
 * latexmk runs TeX two times and the recipe ends with its own report
 * (`_compile-pandoc-latexmk`).
 */
export const RECIPE_OUTPUT_WITH_TEX_ERROR = [
  "Latexmk: applying rule 'pdflatex'...",
  "[1{/opt/texlive/texmf-var/fonts/map/pdftex/updmap/pdftex.map}]",
  "! Undefined control sequence.",
  "l.117 \\undefinedmacro",
  "                     {genus}",
  "[2]",
  "Latexmk: applying rule 'pdflatex'...",
  "! Undefined control sequence.",
  "l.117 \\undefinedmacro",
  "                     {genus}",
  "[2]",
  "Latexmk: Errors, in force_mode: so I tried finishing targets",
  "⚠️  latexmk exited 12 but PDF was produced — check warnings above",
  "",
].join("\n");

/** What the recipe prints for a PDF with a reference that has no target. */
export const RECIPE_OUTPUT_WITH_UNDEFINED_REFERENCE = [
  "LaTeX Warning: Reference `thm:genus' on page 1 undefined on input line 106.",
  "⚠️  Undefined citations or references:",
  "Reference 'thm:genus'",
  "⚠️  End of the undefined citations or references",
  "",
].join("\n");

/** One run of the recipe runner. */
export interface RecipeRun {
  /** The working directory of the run. */
  cwd: string;
  /** The arguments of the run. */
  argv: string[];
}

export interface RecordingJust {
  /** Each run since the last `forget`, in the order of the runs. */
  runs: () => Promise<RecipeRun[]>;
  /** The run of an export that started the runner one time. */
  onlyRun: () => Promise<RecipeRun>;
  /** The text of the input that the last `compile-pandoc` run got. */
  inputText: () => Promise<string>;
  /** The wikilink map that the last `compile-pandoc` run got, as JSON text. */
  wikilinkMap: () => Promise<string>;
  /** Makes each run until the next `forget` print this text on its standard output. */
  print: (text: string) => Promise<void>;
  /**
   * Makes each run until the next `forget` fail as the recipe does: with
   * these texts on its two outputs, the exit code 1 and no PDF.
   */
  fail: (output: string, error: string) => Promise<void>;
  /** Drops the recorded runs, the text of `print` and the failure. */
  forget: () => Promise<void>;
  /** Gives the process its PATH back and removes the runner. */
  remove: () => Promise<void>;
}

/**
 * The runner. Each run adds one record: the working directory and the
 * arguments, each ended by NUL, then one RS. The title is the fourth argument
 * of `compile-pandoc-project` and the fifth of `compile-pandoc`. The input of
 * `compile-pandoc` is its fourth argument, a path that the recipe reads from
 * its working directory. A run prints the text of `output.txt` when a spec
 * wrote one, and fails with the text of `error.txt`.
 */
const RUNNER = [
  "#!/bin/sh",
  `{ printf '%s\\0' "$PWD" "$@"; printf '\\036'; } >> "$(dirname "$0")/record.bin"`,
  'case "$3" in',
  '  compile-pandoc-project) title="$4" ;;',
  "  *)",
  '    title="$5"',
  '    cat "$4" > "$(dirname "$0")/input.md"',
  '    cat "$PANDOC_WIKILINKS" > "$(dirname "$0")/wikilinks.json"',
  "    ;;",
  "esac",
  'if [ -f "$(dirname "$0")/output.txt" ]; then cat "$(dirname "$0")/output.txt"; fi',
  'if [ -f "$(dirname "$0")/error.txt" ]; then cat "$(dirname "$0")/error.txt" >&2; exit 1; fi',
  ': > "$PWD/$title-01-01-26.pdf"',
  "",
].join("\n");

/** Puts the recording `just` first on the PATH of this process. */
export async function installRecordingJust(): Promise<RecordingJust> {
  const pathOfTheRun = process.env.PATH;
  if (pathOfTheRun === undefined) {
    throw new Error("The process of the spec has no PATH");
  }

  const directory = await mkdtemp(path.join(tmpdir(), "zettlr-recording-just-"));
  const recordFile = path.join(directory, "record.bin");
  const outputFile = path.join(directory, "output.txt");
  const errorFile = path.join(directory, "error.txt");
  const runner = path.join(directory, "just");
  await writeFile(runner, RUNNER);
  await chmod(runner, 0o755);
  await writeFile(recordFile, "");
  process.env.PATH = `${directory}${path.delimiter}${pathOfTheRun}`;

  async function runs(): Promise<RecipeRun[]> {
    const records = (await readFile(recordFile, "utf8")).split("\x1e");
    assert.equal(records[records.length - 1], "", "each record ends with RS");
    return records.slice(0, -1).map((record) => {
      const tokens = record.split("\0");
      assert.equal(tokens[tokens.length - 1], "", "each token ends with NUL");
      const [cwd, ...argv] = tokens.slice(0, -1);
      return { cwd, argv };
    });
  }

  return {
    runs,
    onlyRun: async () => {
      const recorded = await runs();
      assert.equal(recorded.length, 1, "one export starts the recipe runner one time");
      return recorded[0];
    },
    inputText: async () => await readFile(path.join(directory, "input.md"), "utf8"),
    wikilinkMap: async () => await readFile(path.join(directory, "wikilinks.json"), "utf8"),
    print: async (text: string) => {
      await writeFile(outputFile, text);
    },
    fail: async (output: string, error: string) => {
      await writeFile(outputFile, output);
      await writeFile(errorFile, error);
    },
    forget: async () => {
      await writeFile(recordFile, "");
      await rm(outputFile, { force: true });
      await rm(errorFile, { force: true });
    },
    remove: async () => {
      process.env.PATH = pathOfTheRun;
      await rm(directory, { recursive: true });
    },
  };
}
