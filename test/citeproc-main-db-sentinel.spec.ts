/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CITEPROC_MAIN_DB sentinel resolution specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The CITEPROC_MAIN_DB sentinel names the globally
 *                  configured citation library. `export.cslLibrary` is
 *                  optional and ships empty, so the sentinel has to resolve
 *                  to nothing when no global library is configured, and to
 *                  that library when one is. The REAL
 *                  citation engine loads REAL .bib files through its own
 *                  loader and answers the 'get-items' command that the
 *                  editor's updateCitationKeys() sends for every document it
 *                  opens.
 *
 * END HEADER
 */

// The harness must load before any provider module: the provider graph
// imports 'electron' at module scope.
import "./headless-electron-harness.cjs";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import type { NamedAttachments } from "source/workspace-service/citations/ipc-contract";
import { CHICAGO_STYLE, CitationSettings, CitationsUnderTest } from "./citations-seam";
import { userData } from "./headless-electron-harness.cjs";

/** The bibliography a Quarto project manifest names. */
const PROJECT_LIBRARY = `@article{Cob19,
  author = {Coble, Arthur B.},
  title = {The ten nodes of the rational sextic and of the Cayley symmetroid},
  year = {1919},
  journaltitle = {American Journal of Mathematics},
}
`;

/** The file that the global library attaches to its entry, beside the library. */
const GLOBAL_ATTACHMENT = "Nikulin1980.pdf";

/** The library `export.cslLibrary` points at once the user configures one. */
const GLOBAL_LIBRARY = `@article{Nik80,
  author = {Nikulin, V. V.},
  title = {Integral symmetric bilinear forms and some of their applications},
  year = {1980},
  journaltitle = {Mathematics of the USSR-Izvestiya},
  file = {${GLOBAL_ATTACHMENT}},
}
`;

async function citekeysFor(
  engine: CitationsUnderTest,
  database: CitationDatabase,
): Promise<string[]> {
  const items = await engine.service.invoke("citeproc-provider", {
    command: "get-items",
    payload: { database },
  });
  return items.map((item) => item.id).sort();
}

/** The attachments of the entry of the global library, as the open-attachment command asks. */
async function attachments(
  engine: CitationsUnderTest,
  database: CitationDatabase,
): Promise<NamedAttachments> {
  return await engine.service.invoke("citeproc-provider", {
    command: "get-attachments",
    payload: { database, citekey: "Nik80" },
  });
}

describe("CITEPROC_MAIN_DB sentinel", function () {
  let directory: string;
  let projectLibraryPath: string;
  let globalLibraryPath: string;

  before(function () {
    directory = mkdtempSync(path.join(os.tmpdir(), "zettlr-citeproc-sentinel-"));
    projectLibraryPath = path.join(directory, "project.bib");
    globalLibraryPath = path.join(directory, "global.bib");
    writeFileSync(projectLibraryPath, PROJECT_LIBRARY);
    writeFileSync(globalLibraryPath, GLOBAL_LIBRARY);
    writeFileSync(path.join(directory, GLOBAL_ATTACHMENT), "%PDF-1.7\n");
    // A parse cache left by an earlier run would answer for a library this
    // run never wrote.
    rmSync(path.join(userData, "citeproc-cache"), { recursive: true, force: true });
  });

  after(function () {
    rmSync(directory, { recursive: true, force: true });
  });

  describe("with no global library configured", function () {
    let engine: CitationsUnderTest;

    before(async function () {
      engine = new CitationsUnderTest(
        new CitationSettings({ cslLibrary: "", cslStyle: CHICAGO_STYLE }),
      );
      await engine.citations.boot();
      await engine.citations.loadsEnded();
    });

    after(async function () {
      await engine.shutdown();
    });

    it("serves an empty item set for a document carrying no library of its own", async function () {
      assert.deepEqual(await citekeysFor(engine, CITEPROC_MAIN_DB), []);
      // An unconfigured global library is not a problem that a window shows.
      assert.deepEqual(engine.citations.problems(), []);
    });

    it("serves a project bibliography without the unconfigured global library", async function () {
      assert.deepEqual(await citekeysFor(engine, [projectLibraryPath, CITEPROC_MAIN_DB]), [
        "Cob19",
      ]);
      // An unconfigured global library is not a problem that a window shows.
      assert.deepEqual(engine.citations.problems(), []);
    });

    it("reports no attachment for a document carrying no library of its own", async function () {
      assert.deepEqual(await attachments(engine, CITEPROC_MAIN_DB), { state: "no-attachments" });
    });
  });

  describe("with a global library configured", function () {
    let engine: CitationsUnderTest;

    before(async function () {
      engine = new CitationsUnderTest(
        new CitationSettings({ cslLibrary: globalLibraryPath, cslStyle: CHICAGO_STYLE }),
      );
      await engine.citations.boot();
      await engine.citations.loadsEnded();
    });

    after(async function () {
      await engine.shutdown();
    });

    it("merges the global library into a project bibliography", async function () {
      assert.deepEqual(await citekeysFor(engine, [projectLibraryPath, CITEPROC_MAIN_DB]), [
        "Cob19",
        "Nik80",
      ]);
    });

    it("resolves the bare sentinel to the global library", async function () {
      assert.deepEqual(await citekeysFor(engine, CITEPROC_MAIN_DB), ["Nik80"]);
    });

    // The open-attachment command asks with the library of the document:
    // the bare sentinel, or the project bibliographies and the sentinel.
    it("finds the attachment of a global entry for a document with no library of its own", async function () {
      assert.deepEqual(await attachments(engine, CITEPROC_MAIN_DB), {
        state: "named",
        onDisk: [path.join(directory, GLOBAL_ATTACHMENT)],
      });
    });

    it("finds the attachment of a global entry behind a project bibliography", async function () {
      const library = [projectLibraryPath, CITEPROC_MAIN_DB];
      assert.deepEqual(await citekeysFor(engine, library), ["Cob19", "Nik80"]);
      assert.deepEqual(await attachments(engine, library), {
        state: "named",
        onDisk: [path.join(directory, GLOBAL_ATTACHMENT)],
      });
    });
  });
});
