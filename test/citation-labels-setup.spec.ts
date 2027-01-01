/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The labels of the app after a change of the biblatex setup
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The setup of LaTeX in ~/.pandoc/styles decides the labels
 *                  of a paper. An option that the author changes there changes
 *                  them in the PDF, and in the app too.
 *
 * END HEADER
 */

// Installs process-wide test doubles; it must load before the modules that read them.
import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { CitationSettings, CitationsUnderTest } from "./citations-seam";

const run = promisify(execFile);

const LABEL_STYLE = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info>
    <title>Labels</title>
    <id>https://example.invalid/styles/labels</id>
    <updated>2027-01-01T00:00:00+00:00</updated>
    <category citation-format="label"/>
  </info>
  <citation><layout prefix="[" suffix="]"><text variable="citation-label"/></layout></citation>
  <bibliography>
    <layout><text variable="citation-label" prefix="[" suffix="] "/><text variable="title"/></layout>
  </bibliography>
</style>`;

const WORKS = `
@article{three, author = {Alexeev, Valery and Argüz, Hülya and Bousseau, Pierrick}, title = {Three}, journal = {J}, year = {2024}}
@article{one, author = {Erdős, Paul}, title = {One}, journal = {J}, year = {1992}}
`;

describe("The labels of the app after a change of the biblatex setup", function () {
  let directory: string;
  let styles: string;
  let library: string;
  let engine: CitationsUnderTest;

  before(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-citation-setup-"));
    const home = path.join(directory, "home");
    styles = path.join(home, ".pandoc", "styles");
    for (const folder of ["styles", "filters"]) {
      await cp(path.join(homedir(), ".pandoc", folder), path.join(home, ".pandoc", folder), {
        recursive: true,
        dereference: true,
      });
    }
    // biblatex reads this file of the author after its own defaults.
    await writeFile(
      path.join(styles, "biblatex.cfg"),
      "\\ExecuteBibliographyOptions{maxalphanames=1}\n",
    );
    library = path.join(directory, "works.bib");
    await writeFile(library, WORKS);
    const cslStyle = path.join(directory, "labels.csl");
    await writeFile(cslStyle, LABEL_STYLE);
    engine = new CitationsUnderTest(new CitationSettings({ cslLibrary: "", cslStyle }), { home });
    await engine.citations.boot();
    await engine.citations.synchronizeDatabases([library]);
  });

  after(async function () {
    await engine.shutdown();
    await rm(directory, { recursive: true });
  });

  /** The label of each work in a PDF with the setup of the author. */
  async function labelsOfThePdf(keys: string[]): Promise<Array<string | undefined>> {
    const folder = path.join(directory, "latex");
    await mkdir(folder);
    await writeFile(
      path.join(folder, "cited.tex"),
      [
        "\\documentclass{article}",
        "\\usepackage{dzg-unified}",
        `\\addbibresource{${library}}`,
        "\\begin{document}",
        ...keys.map((key) => `\\cite{${key}}\\par`),
        "\\end{document}",
      ].join("\n"),
    );
    await run("latexmk", ["-norc", "-pdf", "-interaction=nonstopmode", "cited.tex"], {
      cwd: folder,
      env: { ...process.env, TEXINPUTS: `${styles}//:` },
    });
    const { stdout } = await run("pdftotext", ["cited.pdf", "-"], { cwd: folder });
    return [...stdout.matchAll(/\[(.*?)\]/g)].map(([, label]) => label);
  }

  it("are those of the PDF", async function () {
    const keys = ["three", "one"];
    const pdf = await labelsOfThePdf(keys);
    assert.deepEqual(pdf, ["Ale+24", "Erd92"]);
    const bibliography = await engine.service.invoke("citeproc-provider", {
      command: "get-bibliography",
      payload: { database: library, citations: keys },
    });
    assert.deepEqual(
      bibliography?.[1].map((entry) => /\[(.*?)\]/.exec(entry)?.[1]).sort(),
      [...pdf].sort(),
    );
  });
});
