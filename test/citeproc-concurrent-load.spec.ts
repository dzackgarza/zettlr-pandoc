/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Concurrent citation database requests
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Each window asks for the items of a citation database when
 *                  it opens a document, so several requests for one database
 *                  arrive before its first load ends. The engine answers all
 *                  of them from one load: a second load would give the
 *                  library other item objects, and the cluster-wide
 *                  disambiguation of citeproc requires that they stay the
 *                  same. The REAL citation engine loads a REAL .bib file.
 *
 * END HEADER
 */

// The harness must load before any provider module: the provider graph
// imports 'electron' at module scope.
import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { CHICAGO_STYLE, CitationSettings, CitationsUnderTest } from "./citations-seam";
import { userData } from "./headless-electron-harness.cjs";

const LIBRARY = `@article{Nik80,
  author = {Nikulin, V. V.},
  title = {Integral symmetric bilinear forms and some of their applications},
  year = {1980},
  journaltitle = {Mathematics of the USSR-Izvestiya},
}
`;

describe("Concurrent requests for one citation database", function () {
  let directory: string;
  let libraryPath: string;
  let engine: CitationsUnderTest;

  before(async function () {
    directory = mkdtempSync(path.join(os.tmpdir(), "zettlr-citeproc-concurrent-"));
    libraryPath = path.join(directory, "library.bib");
    writeFileSync(libraryPath, LIBRARY);
    // Without a parse cache each load parses the file.
    rmSync(path.join(userData, "citeproc-cache"), { recursive: true, force: true });
    engine = new CitationsUnderTest(
      new CitationSettings({ cslLibrary: "", cslStyle: CHICAGO_STYLE }),
    );
    await engine.citations.boot();
  });

  after(async function () {
    await engine.shutdown();
    rmSync(directory, { recursive: true, force: true });
  });

  it("are answered from one load", async function () {
    const requests = [1, 2, 3].map(
      async () =>
        await engine.service.invoke("citeproc-provider", {
          command: "get-items",
          payload: { database: libraryPath },
        }),
    );
    await Promise.race(requests);
    const loaded = engine.citations.getItem(libraryPath, "Nik80");
    assert.ok(loaded !== undefined);
    for (const items of await Promise.all(requests)) {
      assert.deepEqual(
        items.map((item) => item.id),
        ["Nik80"],
      );
    }
    assert.equal(engine.citations.getItem(libraryPath, "Nik80"), loaded);
  });
});
