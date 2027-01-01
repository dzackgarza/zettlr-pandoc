/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The dates of cited works that are ranges
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A range of dates can have an open end, and a more exact
 *                  start or end: the editor prints each as Pandoc does.
 *
 * END HEADER
 */

// Installs process-wide test doubles; it must load before the modules that read them.
import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CitationSettings, CitationsUnderTest } from "./citations-seam";
import { execPandocReference } from "./pandoc-reference";

/** A style that prints the year, the date in words and the date in numbers. */
const STYLE = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="en-US">
  <info><title>Dates</title><id>dates</id><updated>2027-01-01T00:00:00+00:00</updated></info>
  <citation>
    <layout>
      <date variable="issued"><date-part name="year"/></date>
      <text value=" | "/>
      <date variable="issued" form="text"/>
      <text value=" | "/>
      <date variable="issued" form="numeric"/>
    </layout>
  </citation>
  <bibliography><layout><text variable="title"/></layout></bibliography>
</style>
`;

const DATES = [
  "2001",
  "2001/",
  "/2001",
  "2001-02/",
  "2001-02-03/",
  "/2001-05",
  "2001/2003",
  "2001/2002-05",
  "2001/2002-05-06",
  "2001-03/2002",
  "2001-02-03/2002",
  "2001/2001-05",
  "2001-03/2001-05-04",
  "2001-03-05/2001-04",
  "2001-03-04/2001-03-05",
];

const key = (date: string): string => `d${DATES.indexOf(date)}`;

/** The CSL JSON that Pandoc writes for a date of a .bib file. */
const jsonDate = (date: string): number[][] =>
  date.split("/").map((end) => (end === "" ? [0] : end.split("-").map(Number)));

const LIBRARIES = {
  "refs.bib": DATES.map(
    (date) => `@book{${key(date)}, author = {Cox, D.}, title = {T}, date = {${date}}}\n`,
  ).join(""),
  "refs.json": JSON.stringify(
    DATES.map((date) => ({
      id: key(date),
      type: "book",
      title: "T",
      issued: { "date-parts": jsonDate(date) },
    })),
  ),
};

for (const [library, source] of Object.entries(LIBRARIES)) {
  describe(`A date of a cited work in ${library}`, function () {
    let directory: string;
    let file: string;
    let environment: CitationsUnderTest;
    let exported: string[];

    const shown = (date: string): string => {
      const html = environment.citations.getCitation(file, [{ id: key(date) }], false) ?? "";
      return new DOMParser().parseFromString(html, "text/html").body.textContent.trim();
    };

    before(async function () {
      directory = mkdtempSync(path.join(tmpdir(), "zettlr-dates-"));
      file = path.join(directory, library);
      const style = path.join(directory, "dates.csl");
      writeFileSync(file, source);
      writeFileSync(style, STYLE);
      environment = new CitationsUnderTest(
        new CitationSettings({ cslLibrary: "", cslStyle: style }),
        { home: directory },
      );
      await environment.citations.boot();
      await environment.citations.synchronizeDatabases([file]);
      exported = execPandocReference(
        [
          "--from=markdown",
          "--to=plain",
          "--wrap=none",
          "--citeproc",
          `--bibliography=${file}`,
          `--csl=${style}`,
          "--metadata=suppress-bibliography=true",
        ],
        { input: DATES.map((date) => `[@${key(date)}]`).join("\n\n") },
      )
        .trim()
        .split("\n\n")
        .map((text) => text.trim());
    });

    after(async function () {
      await environment.shutdown();
      rmSync(directory, { recursive: true });
    });

    DATES.forEach((date, index) => {
      it(`is for ${date} what the export prints`, function () {
        assert.equal(shown(date), exported[index]);
      });
    });
  });
}
