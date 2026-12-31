/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Citation attachments on disk
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A library names the attachment files of an entry. A file
 *                  that the library names can be absent: Zotero's BibTeX
 *                  export writes a file name without its braces and doubled
 *                  spaces. The open-attachment command opens the first file
 *                  that the engine gives, so the engine gives only the
 *                  files that are on disk.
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
import type { NamedAttachments } from "source/workspace-service/citations/ipc-contract";
import { CHICAGO_STYLE, CitationSettings, CitationsUnderTest } from "./citations-seam";
import { userData } from "./headless-electron-harness.cjs";

const LIBRARY = `@article{Nik80,
  author = {Nikulin, V. V.},
  title = {Integral symmetric bilinear forms and some of their applications},
  year = {1980},
  journaltitle = {Mathematics of the USSR-Izvestiya},
  file = {Nikulin 1980 - Integral forms.pdf;Nikulin1980.pdf},
}

@article{Cob19,
  author = {Coble, Arthur B.},
  title = {The ten nodes of the rational sextic and of the Cayley symmetroid},
  year = {1919},
  journaltitle = {American Journal of Mathematics},
  file = {Coble 1919 - The ten nodes.pdf},
}

@book{Dol12,
  author = {Dolgachev, Igor V.},
  title = {Classical algebraic geometry},
  year = {2012},
  publisher = {Cambridge University Press},
}
`;

describe("citation attachments on disk", function () {
  let directory: string;
  let libraryPath: string;
  let engine: CitationsUnderTest;

  before(async function () {
    directory = mkdtempSync(path.join(os.tmpdir(), "zettlr-citeproc-attachments-"));
    libraryPath = path.join(directory, "library.bib");
    writeFileSync(libraryPath, LIBRARY);
    // Of the three files that the library names, one is on disk.
    writeFileSync(path.join(directory, "Nikulin1980.pdf"), "%PDF-1.7\n");
    rmSync(path.join(userData, "citeproc-cache"), { recursive: true, force: true });
    engine = new CitationsUnderTest(
      new CitationSettings({ cslLibrary: libraryPath, cslStyle: CHICAGO_STYLE }),
    );
    await engine.citations.boot();
    await engine.citations.loadsEnded();
  });

  after(async function () {
    await engine.shutdown();
    rmSync(directory, { recursive: true, force: true });
  });

  async function attachments(citekey: string): Promise<NamedAttachments> {
    return await engine.service.invoke("citeproc-provider", {
      command: "get-attachments",
      payload: { database: libraryPath, citekey },
    });
  }

  it("gives the file on disk when the first file that the library names is absent", async function () {
    assert.deepEqual(await attachments("Nik80"), {
      state: "named",
      onDisk: [path.join(directory, "Nikulin1980.pdf")],
    });
  });

  it("gives no file when no file that the library names is on disk", async function () {
    assert.deepEqual(await attachments("Cob19"), { state: "named", onDisk: [] });
  });

  it("reports that the library names no file for an entry with no file field", async function () {
    assert.deepEqual(await attachments("Dol12"), { state: "not-named" });
  });
});
