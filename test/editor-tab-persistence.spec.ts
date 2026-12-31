/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The return to an editor tab
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Drives the real EditorPane/MainEditor component tree in
 *                  Chromium. The author edits a document, goes to another tab
 *                  and comes back: the document has the scroll position, the
 *                  selection, the folds and the undo history that it had.
 *
 * END HEADER
 */

import { strict as assert } from "assert";
import { execFile } from "child_process";
import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { promisify } from "util";
import type { TabState } from "./editor-tab-persistence-entry";
import { runProbe } from "./visual/display-probe";

const execFileAsync = promisify(execFile);

interface ProbeReport {
  original: TabState;
  left: TabState;
  other: TabState;
  returned: TabState;
  undone: TabState;
}

describe("a tab that the author comes back to", function () {
  let outputDirectory: string;
  let report: ProbeReport;

  before(async function () {
    this.timeout(240000);
    outputDirectory = await mkdtemp(path.join(tmpdir(), "zettlr-tab-persistence-"));
    const root = process.cwd();

    await execFileAsync(
      "node",
      [
        path.join(root, "test/visual-build.cjs"),
        path.join(root, "test/editor-tab-persistence-entry.ts"),
        "editor-tab-persistence-bundle.js",
        outputDirectory,
      ],
      { maxBuffer: 32 * 1024 * 1024 },
    );

    await runProbe(path.join(root, "test/editor-tab-persistence-capture.mjs"), [outputDirectory]);

    report = JSON.parse(
      await readFile(path.join(outputDirectory, "report.json"), "utf8"),
    ) as ProbeReport;
  });

  after(async function () {
    if (outputDirectory !== undefined) {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });

  it("has its text, scroll position, selection and folds, and its undo history", function () {
    const { original, left, other, returned, undone } = report;
    assert.ok(left.text.includes(" typed"), "the author typed in the document");
    assert.equal(left.folds.length, 1, "the author folded a section");
    assert.equal(left.scrollTop, 600, "the author scrolled");
    assert.ok(other.text.startsWith("# Beta"), "the pane showed the other document");
    assert.deepEqual(other.folds, [], "the other document has no fold");

    assert.deepEqual(
      { ...returned, scrollTop: Math.round(returned.scrollTop) },
      { ...left, scrollTop: Math.round(left.scrollTop) },
    );
    assert.equal(undone.text, original.text, "one undo removes the typed text");
  });
});
