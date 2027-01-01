/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The numbers and references of an export
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A reference in an export of Pandoc has the number that the
 *                  same document has in its PDF. The numbers of the PDF
 *                  itself are proven in pandoc-config
 *                  (`tests/test-cross-references.sh`); here a document goes
 *                  through the shipped defaults files and the filters of
 *                  ~/.pandoc, as an export of the application does.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { writeDefaults } from "source/app/service-providers/commands/exporter";
import {
  leadingFilters,
  syntaxFiltersOf,
} from "source/app/service-providers/commands/exporter/resolve-export";
import YAML from "yaml";

const run = promisify(execFile);
const PANDOC_DIRECTORY = path.join(homedir(), ".pandoc");

const DOCUMENT = `# First {#sec:first}

::: {.theorem #thm:one}
Statement.
:::

## Second {#sec:second}

::: {.lemma #lem:two}
Statement.
:::

$$a = b$$ {#eq:one}

![A picture](picture.png){#fig:a}

[@thm:one]; [@lem:two]; [@sec:second]; [@eq:one]; [@fig:a].
`;

describe("The numbers of an export", function () {
  this.timeout(60_000);
  let directory: string;

  before(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-export-numbers-"));
    await writeFile(path.join(directory, "input.md"), DOCUMENT);
  });

  after(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  /** Exports the document with a shipped defaults file and gives the output. */
  async function exported(
    defaultsFile: string,
    writer: string,
    override: { texTemplate?: string; template?: string } = {},
  ): Promise<string> {
    const output = path.join(directory, "output");
    const file = await writeDefaults(
      { ...YAML.parse(await readFile(`static/defaults/${defaultsFile}`, "utf8")), writer },
      {
        "input-files": [path.join(directory, "input.md")],
        "output-file": output,
        "self-contained": false,
        standalone: true,
      },
      {
        export: {
          cslStyle: "",
          stripTags: false,
          internalLinks: "no",
          enforceMarkSupport: true,
          htmlTemplate: "",
          latexTemplate: "",
        },
        zkn: { linkFormat: "link|title" },
      },
      leadingFilters(
        syntaxFiltersOf("markdown", {
          pandoc: PANDOC_DIRECTORY,
          application: path.resolve("static/lua-filter"),
        }),
        [],
      ),
      [],
      directory,
      { mathJaxDirectory: directory, pandocDirectory: PANDOC_DIRECTORY },
      directory,
      override,
    );
    await run("pandoc", ["--defaults", file], { cwd: directory });
    return await readFile(output, "utf8");
  }

  /** The words of an HTML page, without its markup. */
  function wordsOf(html: string): string {
    return html
      .slice(html.indexOf("<body"))
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;|\u00a0|\s+/g, " ");
  }

  it("prints in HTML the numbers of the PDF, at the reference and at its target", async function () {
    const words = wordsOf(await exported("HTML.yaml", "html"));
    assert.match(words, /theorem 1\.1; lemma 1A\.1; sec\. 1A; eq\. \(?1\)?; fig\. 1\./);
    assert.match(words, /Theorem 1\.1/);
    assert.match(words, /Lemma 1A\.1/);
    assert.match(words, /1A Second/);
  });

  it("numbers as the LaTeX template of the Project does, in each output", async function () {
    const words = wordsOf(
      await exported("HTML.yaml", "html", { texTemplate: "/book/uga-dissertation.tex" }),
    );
    assert.match(words, /I First/);
    assert.match(words, /chapter 1/);
  });

  it("prints the same references in plain text", async function () {
    const text = (await exported("Plain Text.yaml", "plain")).replace(/\u00a0|\s+/g, " ");
    assert.match(text, /theorem 1\.1; lemma 1A\.1; sec\. 1A; eq\. \(?1\)?; fig\. 1\./);
  });

  it("leaves the numbers of a LaTeX file to LaTeX, whose top headings are sections", async function () {
    const tex = await exported("LaTeX.yaml", "latex");
    assert.match(tex, /\\section\{First\}/);
    assert.doesNotMatch(tex, /\\chapter\{/);
    for (const label of ["thm:one", "lem:two", "sec:second", "eq:one", "fig:a"]) {
      assert.ok(tex.includes(`\\cref{${label}}`), `a \\cref for ${label}`);
      assert.ok(tex.includes(`\\label{${label}}`), `a \\label for ${label}`);
    }
  });
});
