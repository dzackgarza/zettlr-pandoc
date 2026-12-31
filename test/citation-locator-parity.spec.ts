/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Citation locator parity tests
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     The editor shows the locator of a citation with the words
 *                  that the export prints. Pandoc itself, with the same style
 *                  and the same bibliography, gives the expected text.
 *
 * END HEADER
 */

import { parseCitationSuffix } from "@lezer/markdown";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { CitationSettings, CitationsUnderTest } from "./citations-seam";
import { execPandocReference } from "./pandoc-reference";

const BIBLIOGRAPHY =
  "@book{AW71, author = {Artin, Michael and Winters, Gayn}, title = {Curves}, year = 1971}\n";

/** A style that prints the label of the locator and the locator. */
const STYLE = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl/1.0" class="in-text" version="1.0" default-locale="en-US">
  <info><title>Locator</title><id>http://www.zotero.org/styles/locator</id><updated>2026-01-01T00:00:00+00:00</updated></info>
  <citation>
    <layout prefix="[" suffix="]" delimiter="; ">
      <group delimiter=", ">
        <text variable="title"/>
        <group delimiter=" ">
          <label variable="locator" form="short"/>
          <text variable="locator"/>
        </group>
      </group>
    </layout>
  </citation>
  <bibliography><layout><text variable="title"/></layout></bibliography>
</style>
`;

const SUFFIXES = [
  ", Chapter 6",
  ", chap. 6",
  ", p. 5",
  ", pp. 33-35",
  ", 5",
  ", Section 10A, the second proof",
  ", Theorem 3.6",
  ", Table 2",
  ", Supplement 1",
  ", Equation 4",
  ", vol. 2",
];

describe("Locators of rendered citations", function () {
  let directory: string;
  let environment: CitationsUnderTest;
  let bibliography: string;
  let exported: string[];

  before(async function () {
    directory = mkdtempSync(path.join(tmpdir(), "zettlr-locators-"));
    bibliography = path.join(directory, "refs.bib");
    const style = path.join(directory, "locator.csl");
    writeFileSync(bibliography, BIBLIOGRAPHY);
    writeFileSync(style, STYLE);
    environment = new CitationsUnderTest(
      new CitationSettings({ cslLibrary: "", cslStyle: style }),
      {
        home: directory,
      },
    );
    await environment.citations.boot();
    await environment.citations.synchronizeDatabases([bibliography]);
    exported = execPandocReference(
      [
        "--from=markdown",
        "--to=plain",
        "--wrap=none",
        "--citeproc",
        `--bibliography=${bibliography}`,
        `--csl=${style}`,
        "--metadata=suppress-bibliography=true",
      ],
      { input: SUFFIXES.map((suffix) => `[@AW71${suffix}]`).join("\n\n") },
    )
      .trim()
      .split("\n\n");
  });

  after(async function () {
    await environment.shutdown();
    rmSync(directory, { recursive: true });
  });

  SUFFIXES.forEach((suffix, index) => {
    it(`shows [@AW71${suffix}] as the export prints it`, function () {
      const shown = environment.citations.getCitation(
        bibliography,
        [{ id: "AW71", ...parseCitationSuffix(suffix) }],
        false,
      );
      const text = new DOMParser().parseFromString(shown ?? "", "text/html").body.textContent;
      const plain = (value: string): string => value.replace(/\s/g, " ");
      assert.equal(plain(text ?? ""), plain(exported[index]));
    });
  });
});
