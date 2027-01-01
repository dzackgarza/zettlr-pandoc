/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Create-reference-label dialog probe specs (issue #1)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Drives the real CreateReferenceLabelDialog Vue component
 *                  and the offer to rename an edited label in
 *                  Chromium (webpack renderer bundle, xvfb Electron, real
 *                  keyboard input — the reference-search-overlay trio
 *                  harness) against the reference-workspace fixture. Locks
 *                  the workstream-3 creation contract: the dialog fixes the
 *                  family prefix from the invoking context, proposes an
 *                  editable slug, says as the user types whether the key is
 *                  new and one that Pandoc reads, gives the keyboard back, and confirming records the
 *                  explicit-label insertion plus the '@prefix:key'
 *                  clipboard payload at the emit seam (clipboard write and
 *                  toast are host-owned). Separately, editing a definition
 *                  id and moving the selection out of it must show one offer
 *                  of the workspace rename, and only a press of it asks for
 *                  the rename (#340).
 *
 * END HEADER
 */

import { strict as assert } from "assert";
import { execFile } from "child_process";
import { readFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { promisify } from "util";
import { runProbe } from "./visual/display-probe";

const execFileAsync = promisify(execFile);

interface DialogState {
  prefix: string | null;
  slug: string | null;
  verdict: string | null;
  confirmDisabled: boolean | null;
}

interface CreateIntent {
  key: string;
  insertText: string;
  clipboardText: string;
}

interface RenameIntent {
  documentPath: string;
  oldKey: string;
  newKey: string;
  range: { from: number; to: number };
}

interface CreateLabelProbeResult {
  componentAvailable: boolean;
  componentFailure: string | null;
  initialState: DialogState | null;
  invalidStates: DialogState[];
  narrowedState: DialogState | null;
  textAfterDialog: string | null;
  createIntents: CreateIntent[];
  renameOffer: {
    offersShown: [number, number];
    textHasKeyboard: boolean;
    intents: RenameIntent[];
  };
  screenshots: string[];
}

const THEOREMS_RELATIVE = path.join("ProjectA", "Theorems.md");

describe("Create-reference-label dialog and the offer to rename an edited label", function () {
  let outputDirectory: string;
  let result: CreateLabelProbeResult;

  before(async function () {
    this.timeout(240000);
    outputDirectory = await mkdtemp(path.join(tmpdir(), "zettlr-create-label-"));
    const root = process.cwd();
    await execFileAsync(
      "node",
      [
        path.join(root, "test/visual-build.cjs"),
        path.join(root, "test/reference-create-label-entry.ts"),
        "reference-create-label-bundle.js",
        outputDirectory,
      ],
      { maxBuffer: 8 * 1024 * 1024 },
    );
    const { stdout } = await runProbe(path.join(root, "test/reference-create-label-probe.mjs"), [
      outputDirectory,
    ]);
    const jsonLine = stdout
      .trim()
      .split("\n")
      .findLast((line) => line.startsWith("{") && line.endsWith("}"));
    assert.ok(
      jsonLine !== undefined,
      "the create-label probe must return its observed result object",
    );
    result = JSON.parse(jsonLine) as CreateLabelProbeResult;
  });

  after(async function () {
    if (outputDirectory !== undefined) {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });

  it("mounts the CreateReferenceLabelDialog component from source/win-main", function () {
    assert.equal(
      result.componentFailure,
      null,
      `the create-label dialog component must exist and mount: ${result.componentFailure ?? ""}`,
    );
    assert.equal(result.componentAvailable, true, "the dialog must report a successful mount");
  });

  it("fixes the family prefix and reports the taken proposed slug", function () {
    // thm:torelli is defined (twice) in the workspace, so the proposal
    // 'torelli' under the fixed 'thm' family must be reported as taken and
    // confirmation must be blocked.
    assert.deepEqual(
      result.initialState,
      { prefix: "thm:", slug: "torelli", verdict: "taken", confirmDisabled: true },
      "the dialog must open with the fixed prefix, the editable proposal, and a live taken verdict",
    );
  });

  it("typing a unique slug flips the verdict to available and unblocks confirmation", function () {
    // Real keyboard input replaced the selected proposal: thm:torelli-note is
    // defined nowhere in the workspace.
    assert.deepEqual(
      result.narrowedState,
      { prefix: "thm:", slug: "torelli-note", verdict: "available", confirmDisabled: false },
      "the uniqueness verdict must track the authored slug",
    );
  });

  it("refuses a slug that Pandoc does not read as one key", function () {
    assert.deepEqual(
      result.invalidStates,
      ["my key", "a}b", "a--b", "end."].map((slug) => ({
        prefix: "thm:",
        slug,
        verdict: "invalid",
        confirmDisabled: true,
      })),
    );
  });

  it("gives the keyboard back to the text once it is gone", function () {
    assert.equal(result.textAfterDialog, "and on");
  });

  it("Enter records the explicit-label insertion and clipboard payload at the emit seam", function () {
    assert.deepEqual(
      result.createIntents,
      [
        {
          key: "thm:torelli-note",
          insertText: "#thm:torelli-note",
          clipboardText: "@thm:torelli-note",
        },
      ],
      "confirming must emit exactly one create intent carrying the label token and the @-reference to copy",
    );
  });

  it("shows one offer once the caret has left an edited definition id, and a press asks for its rename", function () {
    // Independent oracle: the scene edits '#thm:torelli' into
    // '#thm:torelli-v2' inside the real Theorems.md content, so the
    // post-edit token range is recomputable from the raw fixture.
    const source = readFileSync(
      path.join("test", "fixtures", "reference-workspace", THEOREMS_RELATIVE),
      "utf-8",
    );
    const from = source.indexOf("#thm:torelli");
    assert.ok(from >= 0, "the fixture must author the torelli definition id token");
    const { offersShown, textHasKeyboard, intents } = result.renameOffer;

    assert.deepEqual(offersShown, [0, 1], "no offer while the caret is in the id, one after");
    assert.equal(textHasKeyboard, true, "the press leaves the keyboard in the text");
    assert.equal(intents.length, 1, JSON.stringify(intents));
    const [{ documentPath, ...intent }] = intents;
    assert.ok(documentPath.endsWith(THEOREMS_RELATIVE), documentPath);
    assert.deepEqual(intent, {
      oldKey: "thm:torelli",
      newKey: "thm:torelli-v2",
      range: { from, to: from + "#thm:torelli-v2".length },
    });
  });
});
