import { strict as assert } from "assert";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { bundleForBrowser } from "./visual/browser-bundle";
import { runProbe } from "./visual/display-probe";

interface ClickState {
  anchor: number;
  line: number;
  doc: string;
  folded: boolean;
  focused: boolean;
  scrollTop: number;
}

interface ClickResult {
  text: string;
  from: number;
  to: number;
  state: ClickState;
}

interface ProbeResult {
  results: ClickResult[];
  edited: ClickState;
  folded: ClickState;
  typedAfterFold: ClickState;
  unfolded: ClickState;
  typedAfterUnfold: ClickState;
  inCard: ClickState;
  pageDown: ClickState;
  foldedAroundCaret: ClickState;
  typedInFold: ClickState;
}

describe("The keyboard and the mouse in the Properties card", function () {
  let outputDirectory: string;
  let result: ProbeResult;

  before(async function () {
    this.timeout(120000);
    outputDirectory = await mkdtemp(path.join(tmpdir(), "zettlr-yaml-frontmatter-click-"));
    const root = process.cwd();
    await bundleForBrowser(
      "test/editor-yaml-frontmatter-click-entry.ts",
      path.join(outputDirectory, "yaml-frontmatter-click-bundle.js"),
    );
    const { stdout } = await runProbe(
      path.join(root, "test/editor-yaml-frontmatter-click-probe.mjs"),
      [outputDirectory],
    );
    const jsonLine = stdout.trim().split("\n").at(-1);
    assert.ok(jsonLine !== undefined);
    result = JSON.parse(jsonLine) as ProbeResult;
  });

  after(async function () {
    if (outputDirectory !== undefined) {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });

  it("puts the caret of the document where the author clicks", function () {
    assert.equal(result.results.length, 4);
    for (const { text, from, to, state } of result.results) {
      assert.ok(
        state.anchor >= from && state.anchor <= to,
        `clicking ${text} placed the caret at ${state.anchor}, outside ${from}..${to}`,
      );
      assert.equal(state.focused, true);
    }
  });

  it("types in the clicked line", function () {
    assert.match(result.edited.doc, /^---\ntitle: Cursor mapping proof updated\ntags:/);
  });

  it("leaves the keyboard in the text when the title folds and opens the card", function () {
    const { folded, typedAfterFold, unfolded, typedAfterUnfold } = result;
    assert.deepEqual([folded.folded, folded.focused], [true, true]);
    assert.match(typedAfterFold.doc, /# Body\nBody Xtext stays put\./);
    assert.equal(typedAfterFold.folded, true);
    assert.deepEqual([unfolded.folded, unfolded.focused], [false, true]);
    assert.match(typedAfterUnfold.doc, /# Body\nBody XYtext stays put\./);
  });

  it("opens a card that was folded around the caret when a letter is typed", function () {
    const { foldedAroundCaret, typedInFold } = result;
    assert.equal(foldedAroundCaret.folded, true);
    assert.equal(typedInFold.folded, false);
    assert.match(typedInFold.doc, /^---\ntitle: Cursor mapping proof updatedQ\ntags:/);
  });

  it("turns the page from a caret in the card", function () {
    assert.equal(result.inCard.line, 2);
    assert.ok(result.pageDown.line > 11, `the caret is in line ${result.pageDown.line}`);
    assert.ok(result.pageDown.scrollTop > result.inCard.scrollTop);
  });
});
