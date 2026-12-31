/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider places and splits
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The author comes back to the place in a document that they
 *                  left: in another pane, after its tab closed and opened
 *                  again, after a restart and after a rename. A split shows
 *                  the document in both panes, and the close of a tab shows
 *                  the tab that the author used before it.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DocumentLocation } from "@dzack/pandoc-editor/references/types";
import type DocumentManager from "source/app/service-providers/documents";
import { bootDocumentManager } from "./documents-provider-seam";
import { invokeMain } from "./main-ipc";

function at(documentPath: string, line: number): DocumentLocation {
  return {
    documentPath,
    selection: { anchor: { line, column: 1 }, head: { line, column: 1 } },
    top: { position: { line: line - 3, column: 0 }, margin: -4 },
    folds: [],
    textLength: 24,
  };
}

describe("The place of the author in a document", function () {
  let root: string;
  let provider: DocumentManager;
  let windowId: string;
  let leafId: string;
  let files: string[];

  const leave = (pane: string, location: DocumentLocation): Promise<unknown> =>
    invokeMain("documents-provider", {
      command: "set-document-place",
      payload: { leafId: pane, location },
    });
  const placeOf = (file: string, pane: string): Promise<DocumentLocation | undefined> =>
    invokeMain("documents-provider", {
      command: "get-document-place",
      payload: { path: file, leafId: pane },
    });

  async function start(): Promise<void> {
    provider = await bootDocumentManager([root]);
    windowId = provider.windowKeys()[0];
    leafId = provider.leafIds(windowId)[0];
  }

  beforeEach(async function () {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "zettlr-places-")));
    files = ["first.md", "second.md", "third.md"].map((name) => path.join(root, name));
    for (const file of files) {
      await writeFile(file, "A root spans its lattice\n");
    }
    await start();
    await provider.closeAllTabs(windowId);
    leafId = provider.leafIds(windowId)[0];
    for (const file of files) {
      assert.equal(await provider.openFile(windowId, leafId, file, true), true);
    }
  });

  afterEach(async function () {
    await provider.closeAllTabs(windowId);
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("is kept while the tab is closed", async function () {
    const [first] = files;
    await leave(leafId, at(first, 12));
    await provider.closeFile(windowId, leafId, first);
    assert.equal(await provider.reopenClosedTab(windowId), true);
    assert.deepEqual(await placeOf(first, leafId), at(first, 12));
  });

  it("is kept over a restart", async function () {
    const [first] = files;
    await leave(leafId, at(first, 12));
    await provider.shutdown();
    await start();
    assert.deepEqual(await placeOf(first, leafId), at(first, 12));
  });

  it("follows the document to its new name", async function () {
    const [first] = files;
    const renamed = path.join(root, "renamed.md");
    await provider.getDocument(first);
    await leave(leafId, at(first, 12));
    await provider.hasMovedFile(first, renamed);
    assert.deepEqual(await placeOf(renamed, leafId), at(renamed, 12));
  });

  it("goes with the document into the new pane of a split, and then each pane has its own", async function () {
    const [first] = files;
    await leave(leafId, at(first, 12));
    const split = await provider.splitLeaf(
      windowId,
      leafId,
      "horizontal",
      "after",
      first,
      undefined,
      undefined,
      true,
    );
    assert.ok(split !== undefined);
    assert.deepEqual(provider.leafIds(windowId), [leafId, split]);
    assert.equal(provider.getActiveFile(split), first);
    assert.equal(await provider.openFile(windowId, leafId, first, true), true, "it stays here");
    assert.deepEqual(await placeOf(first, split), at(first, 12));

    await leave(split, at(first, 20));
    assert.deepEqual(await placeOf(first, leafId), at(first, 12));
    assert.deepEqual(await placeOf(first, split), at(first, 20));
  });

  it("is in the tab used before when a tab closes, and when a tab moves to a new pane", async function () {
    const [first, second, third] = files;
    await provider.openFile(windowId, leafId, second, true);
    await provider.openFile(windowId, leafId, first, true);
    await provider.openFile(windowId, leafId, third, true);
    await provider.closeFile(windowId, leafId, third);
    assert.equal(provider.getActiveFile(leafId), first);

    const split = await provider.splitLeaf(windowId, leafId, "horizontal", "after", first);
    assert.ok(split !== undefined);
    assert.equal(provider.getActiveFile(split), first);
    assert.equal(provider.getActiveFile(leafId), second);
  });
});
