/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Unreadable citation style specs (#76)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     `export.cslStyle` names the citation style of the editor.
 *                  When the engine cannot load that file, the app starts,
 *                  each window can read the problem with its path and its
 *                  cause, and no citation is rendered in another style. A
 *                  style that loads again removes the problem, and the
 *                  windows learn that the rendered citations changed.
 *
 * END HEADER
 */

// The harness must load before any provider module: the provider graph
// imports 'electron' at module scope.
import "./headless-electron-harness.cjs";
import type { CitationResourceProblem } from "@dzack/pandoc-editor/references/citation-database";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { readFile } from "fs/promises";
import os from "os";
import path from "path";
import { CitationStyleError, type Citations } from "source/workspace-service/citations";
import { CHICAGO_STYLE, CitationSettings, CitationsUnderTest } from "./citations-seam";
import { userData } from "./headless-electron-harness.cjs";

const LIBRARY = `@article{AW71,
  title = {Degenerate {{Fibers}} and {{Stable Reduction}} of {{Curves}}},
  author = {Artin, M. and Winters, G.},
  year = 1971,
  journal = {Topology},
  volume = {10},
  pages = {373--383},
}
`;

// A style that renders a citation as the year in square brackets.
const YEAR_STYLE = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbib/csl" class="in-text" version="1.0">
  <info>
    <title>Year in brackets</title>
    <id>https://example.org/year-in-brackets</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation>
    <layout prefix="[" suffix="]" delimiter="; ">
      <date variable="issued"><date-part name="year"/></date>
    </layout>
  </citation>
  <bibliography>
    <layout><text variable="title"/></layout>
  </bibliography>
</style>
`;

describe("a citation style that the engine cannot load", function () {
  let directory: string;
  let libraryPath: string;
  let yearStyle: string;
  let missingStyle: string;
  let notAStyle: string;
  let engine: CitationsUnderTest;
  /** What an open window heard of the engine, in order. */
  let problemEvents: CitationResourceProblem[][];
  let updateEvents: number;

  before(function () {
    directory = mkdtempSync(path.join(os.tmpdir(), "zettlr-citeproc-style-"));
    libraryPath = path.join(directory, "references.bib");
    writeFileSync(libraryPath, LIBRARY);
    yearStyle = path.join(directory, "year.csl");
    writeFileSync(yearStyle, YEAR_STYLE);
    missingStyle = path.join(directory, "unmounted", "journal.csl");
    notAStyle = path.join(directory, "notes.csl");
    writeFileSync(notAStyle, "These are notes, not a citation style.\n");
    rmSync(path.join(userData, "citeproc-cache"), { recursive: true, force: true });
  });

  afterEach(async function () {
    await engine.shutdown();
  });

  after(function () {
    rmSync(directory, { recursive: true, force: true });
  });

  /** An engine with an open window, on settings that a spec changes. */
  function engineWith(settings: { cslLibrary: string; cslStyle: string }): {
    provider: Citations;
    set: CitationSettings["set"];
  } {
    const made = new CitationSettings(settings);
    engine = new CitationsUnderTest(made);
    problemEvents = [];
    updateEvents = 0;
    engine.service.on("citeproc-problems", (problems) => {
      problemEvents.push(problems);
    });
    engine.service.on("citeproc-database-updated", () => {
      updateEvents += 1;
    });
    return { provider: engine.citations, set: made.set.bind(made) };
  }

  /** What a window reads when it asks for the problems. It heard each event before. */
  async function problemsReadByAWindow(): Promise<CitationResourceProblem[]> {
    return await engine.service.invoke("citeproc-provider", { command: "get-problems" });
  }

  async function until(condition: () => boolean): Promise<void> {
    const deadline = Date.now() + 5000;
    while (!condition() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async function readFailure(file: string): Promise<string> {
    const error: Error = await readFile(file, "utf8").then(
      () => new Error(`${file} is readable`),
      (cause: Error) => cause,
    );
    return error.message;
  }

  it("starts, and names the path and the cause to a window that asks", async function () {
    const { provider } = engineWith({ cslLibrary: "", cslStyle: missingStyle });

    await provider.boot();

    assert.deepEqual(await problemsReadByAWindow(), [
      { resource: "style", path: missingStyle, cause: await readFailure(missingStyle) },
    ]);
  });

  it("gives the cite keys of a library, and renders no citation", async function () {
    const { provider } = engineWith({ cslLibrary: "", cslStyle: missingStyle });
    await provider.boot();
    await provider.synchronizeDatabases([libraryPath]);

    assert.deepEqual(
      provider.getItems(libraryPath).map((item) => item.id),
      ["AW71"],
    );
    assert.throws(
      () => provider.getCitation(libraryPath, [{ id: "AW71" }], false),
      CitationStyleError,
    );
    assert.throws(() => provider.makeBibliography(libraryPath, ["AW71"]), CitationStyleError);
  });

  it("tells the windows when a change of the setting names a file that is absent", async function () {
    const { provider, set } = engineWith({ cslLibrary: "", cslStyle: CHICAGO_STYLE });
    await provider.boot();
    await provider.synchronizeDatabases([libraryPath]);
    assert.equal(
      provider.getCitation(libraryPath, [{ id: "AW71" }], false),
      "(Artin and Winters 1971)",
    );

    set("cslStyle", missingStyle);
    await until(() => problemEvents.length >= 1);

    const problem = {
      resource: "style",
      path: missingStyle,
      cause: await readFailure(missingStyle),
    };
    assert.deepEqual(problemEvents, [[problem]]);
    assert.deepEqual(await problemsReadByAWindow(), [problem]);
    // The style of the last setting is not the style of this one.
    assert.throws(
      () => provider.getCitation(libraryPath, [{ id: "AW71" }], false),
      CitationStyleError,
    );
  });

  it("names a file that is not a citation style", async function () {
    const { provider } = engineWith({ cslLibrary: "", cslStyle: notAStyle });
    await provider.boot();
    await provider.synchronizeDatabases([libraryPath]);

    const problems = await problemsReadByAWindow();
    assert.deepEqual(
      problems.map((problem) => [problem.resource, problem.path]),
      [["style", notAStyle]],
    );
    assert.throws(
      () => provider.getCitation(libraryPath, [{ id: "AW71" }], false),
      CitationStyleError,
    );
  });

  it("renders in the style of the setting when the setting names a style again", async function () {
    const { provider, set } = engineWith({ cslLibrary: "", cslStyle: missingStyle });
    await provider.boot();
    await provider.synchronizeDatabases([libraryPath]);
    await problemsReadByAWindow();
    const updatesBefore = updateEvents;

    set("cslStyle", yearStyle);
    await until(() => problemEvents.length >= 2);

    // An open window gets the problem of the start, and then its end.
    assert.deepEqual(problemEvents, [
      [{ resource: "style", path: missingStyle, cause: await readFailure(missingStyle) }],
      [],
    ]);
    assert.deepEqual(await problemsReadByAWindow(), []);
    assert.equal(provider.getCitation(libraryPath, [{ id: "AW71" }], false), "[1971]");
    assert.equal(
      updateEvents,
      updatesBefore + 1,
      "the windows learn that the rendered citations changed",
    );
  });

  it("tells the windows that the rendered citations changed when one style replaces another", async function () {
    const { provider, set } = engineWith({ cslLibrary: "", cslStyle: CHICAGO_STYLE });
    await provider.boot();
    await provider.synchronizeDatabases([libraryPath]);
    await problemsReadByAWindow();
    const updatesBefore = updateEvents;

    set("cslStyle", yearStyle);
    await until(() => updateEvents > updatesBefore);

    assert.equal(updateEvents, updatesBefore + 1);
    assert.equal(provider.getCitation(libraryPath, [{ id: "AW71" }], false), "[1971]");
    assert.deepEqual(problemEvents, []);
    assert.deepEqual(await problemsReadByAWindow(), []);
  });

  it("names a main library that is absent at the start", async function () {
    const missingLibrary = path.join(directory, "unmounted", "references.bib");
    const { provider } = engineWith({ cslLibrary: missingLibrary, cslStyle: CHICAGO_STYLE });

    await provider.boot();
    await provider.loadsEnded();

    const problems = await problemsReadByAWindow();
    assert.deepEqual(
      problems.map((problem) => [problem.resource, problem.path]),
      [["library", missingLibrary]],
    );
  });
});
