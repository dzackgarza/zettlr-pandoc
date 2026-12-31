/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Reload of a changed main citation library (#143)
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Better BibTeX rewrites its auto-export after each change in
 *                  Zotero. The engine must reload the main library when the
 *                  file changes, wherever the file is: the library of this
 *                  machine is ~/.pandoc/bib/references.bib, below a
 *                  dot-directory. The REAL citation engine watches a REAL
 *                  .bib file.
 *
 * END HEADER
 */

// The harness must load before any provider module: the provider graph
// imports 'electron' at module scope.
import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { CHICAGO_STYLE, CitationSettings, CitationsUnderTest } from "./citations-seam";

const NIKULIN = `@article{Nik80,
  author = {Nikulin, V. V.},
  title = {Integral symmetric bilinear forms and some of their applications},
  year = {1980},
  journaltitle = {Mathematics of the USSR-Izvestiya},
}
`;

const WALL = `@article{Wal62,
  author = {Wall, C. T. C.},
  title = {On the orthogonal groups of unimodular quadratic forms},
  year = {1962},
  journaltitle = {Mathematische Annalen},
}
`;

describe("A changed main citation library", function () {
  let directory: string;
  let libraryPath: string;
  let engine: CitationsUnderTest;

  before(async function () {
    directory = mkdtempSync(path.join(os.tmpdir(), "zettlr-citeproc-reload-"));
    mkdirSync(path.join(directory, ".pandoc"));
    libraryPath = path.join(directory, ".pandoc", "references.bib");
    writeFileSync(libraryPath, NIKULIN);
    engine = new CitationsUnderTest(
      new CitationSettings({ cslLibrary: libraryPath, cslStyle: CHICAGO_STYLE }),
    );
    await engine.citations.boot();
    await engine.citations.loadsEnded();
    assert.deepEqual(engine.citations.problems(), [], "the main library loaded");
  });

  after(async function () {
    await engine.shutdown();
    rmSync(directory, { recursive: true, force: true });
  });

  it("is reloaded when the library is below a dot-directory", async function () {
    assert.equal(engine.citations.mainLibraryHas("Wal62"), false);
    writeFileSync(libraryPath, NIKULIN + WALL);
    assert.equal(await engine.citations.awaitMainLibraryItem("Wal62", 15000), true);
    assert.equal(
      engine.citations.getItem("main", "Wal62")?.title,
      "On the orthogonal groups of unimodular quadratic forms",
    );
    assert.equal(engine.citations.mainLibraryHas("Nik80"), true);
  });
});
