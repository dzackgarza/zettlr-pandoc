/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editors and saves on the collaboration protocol
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Two REAL editors on one document of the REAL
 *                  DocumentManager, connected as two panes are. A save holds
 *                  the edits of its editor that the document has not
 *                  confirmed. The file must have the text that the author
 *                  sees at the save, and no edit of an editor may be lost or
 *                  taken two times, in any order of pushes and saves (#237).
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { getSyncedVersion, sendableUpdates } from "@codemirror/collab";
import type { EditorView } from "@codemirror/view";
import { strict as assert } from "assert";
import { readFileSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import {
  type PushUpdateCallback,
  unconfirmedEdits,
  windowEdits,
} from "source/common/modules/markdown-editor/plugins/remote-doc";
import type { EditorEdits, SaveFileResult } from "source/types/common/documents";
import { connectedEditor } from "./connected-editor";
import { bootDocumentManager } from "./documents-provider-seam";
import { appListeners, userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";

const SOURCE = "Let L be an even lattice.\n";

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe("Editors of one document and the document authority", function () {
  let root: string;
  let filePath: string;
  let provider: DocumentManager;
  let views: EditorView[];

  const push = async (edits: EditorEdits): Promise<boolean> =>
    await invokeMain("documents-authority", { command: "push-updates", payload: edits });

  /** A push that arrives in main only after `release`. */
  function heldPush(): { push: PushUpdateCallback; release: () => void } {
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    return {
      release: () => release(),
      push: async (edits) => {
        await released;
        return await push(edits);
      },
    };
  }

  async function openEditor(pushUpdates: PushUpdateCallback = push): Promise<EditorView> {
    const { content, startVersion } = await provider.getDocument(filePath);
    let open = true;
    const view = connectedEditor(
      filePath,
      content,
      startVersion,
      async (_path, version) => {
        while (open) {
          const updates = await invokeMain("documents-authority", {
            command: "pull-updates",
            payload: { filePath, version },
          });
          if (updates === false || updates.length > 0) {
            return updates;
          }
          await pause(5);
        }
        return [];
      },
      pushUpdates,
    );
    const destroy = view.destroy.bind(view);
    view.destroy = () => {
      open = false;
      destroy();
    };
    views.push(view);
    return view;
  }

  function type(view: EditorView, at: number, insert: string): void {
    view.dispatch({ changes: { from: at, insert } });
  }

  const save = async (view: EditorView): Promise<SaveFileResult> =>
    await invokeMain("documents:save-file", unconfirmedEdits(view.state, filePath));

  const onDisk = (): string => readFileSync(filePath, "utf-8");
  const inMain = (): string | undefined => provider.readMarkdownBufferContent(filePath);

  /** Waits until each editor has the text of main and no unconfirmed update. */
  async function settled(): Promise<void> {
    const deadline = Date.now() + 5000;
    const isSettled = (): boolean =>
      views.every(
        (view) =>
          sendableUpdates(view.state).length === 0 && view.state.doc.toString() === inMain(),
      );
    while (!isSettled()) {
      assert.ok(Date.now() < deadline, "the editors and main do not get to one text");
      await pause(5);
    }
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-edit-protocol-"));
    filePath = path.join(root, "Lattice.md");
    writeFileSync(filePath, SOURCE, "utf-8");
    await rm(path.join(userData, "documents.yaml"), { force: true });
    await rm(path.join(userData, "review-sidecars"), { recursive: true, force: true });
    appListeners.delete("before-quit");
    views = [];
    provider = await bootDocumentManager([root]);
  });

  afterEach(async function () {
    for (const view of views) {
      view.destroy();
    }
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("writes the text that the author sees when no push of it arrived", async function () {
    const held = heldPush();
    const view = await openEditor(held.push);
    type(view, 0, "Definition. ");
    type(view, 0, "(Nikulin) ");

    assert.deepEqual(await save(view), { ok: true });
    assert.equal(onDisk(), `(Nikulin) Definition. ${SOURCE}`);

    // The push that started before the save arrives after it.
    held.release();
    await settled();
    assert.equal(view.state.doc.toString(), `(Nikulin) Definition. ${SOURCE}`);
    assert.equal(inMain(), `(Nikulin) Definition. ${SOURCE}`, "the document took each update once");
  });

  it("puts a save over the edits that the document took from another pane", async function () {
    const held = heldPush();
    const behind = await openEditor(held.push);
    const other = await openEditor();
    type(behind, SOURCE.length, "It has a genus.\n");
    const edits = unconfirmedEdits(behind.state, filePath);
    type(other, 0, "Definition. ");
    while (inMain() === SOURCE) {
      await pause(1);
    }

    // The request was made before the edit of the other pane arrived.
    assert.deepEqual(await invokeMain("documents:save-file", edits), { ok: true });
    assert.equal(onDisk(), `Definition. ${SOURCE}It has a genus.\n`);

    held.release();
    await settled();
    assert.equal(inMain(), `Definition. ${SOURCE}It has a genus.\n`);
  });

  it("loses no edit and doubles none when two panes type, push and save together", async function () {
    const [first, second] = [await openEditor(), await openEditor()];
    const words: string[] = [];
    const saves: Array<Promise<SaveFileResult>> = [];
    for (let step = 0; step < 150; step++) {
      const view = step % 3 === 0 ? second : first;
      const word = `w${step};`;
      words.push(word);
      type(view, (step * 7) % (view.state.doc.length + 1), word);
      if (step % 5 === 0) {
        const seen = view.state.doc.length;
        saves.push(
          save(view).then((result) => {
            assert.ok(onDisk().length >= seen, "the file has at least the text at the save");
            return result;
          }),
        );
      }
      if (step % 4 === 0) {
        await pause(1);
      }
    }
    for (const result of await Promise.all(saves)) {
      assert.deepEqual(result, { ok: true });
    }
    await settled();
    assert.deepEqual(await save(first), { ok: true });
    assert.equal(onDisk(), first.state.doc.toString());
    assert.equal(first.state.doc.toString(), second.state.doc.toString());
    // The words can stand inside each other, so the characters are compared.
    const characters = (text: string): string => [...text].sort().join("");
    assert.equal(characters(onDisk()), characters(SOURCE + words.join("")));
  });

  it("takes the last edits of an editor that goes before it pushed them", async function () {
    const view = await openEditor();
    type(view, 0, "a"); // Its push is under way when the author types the rest
    type(view, 1, "bc");
    view.destroy();
    while (inMain()?.startsWith("abc") !== true) {
      await pause(1);
    }
    assert.equal(inMain(), `abc${SOURCE}`);
  });

  it("saves all with the edits of each editor of the window", async function () {
    const [first, second] = [await openEditor(heldPush().push), await openEditor(heldPush().push)];
    type(first, 0, "Definition. ");
    type(second, SOURCE.length, "It has a genus.\n");
    await provider.takeWindowEdits(windowEdits());
    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    assert.equal(onDisk(), `Definition. ${SOURCE}It has a genus.\n`);
  });

  it("refuses the save of an editor whose version the document does not know", async function () {
    const view = await openEditor();
    const edits = unconfirmedEdits(view.state, filePath);
    const result = await invokeMain("documents:save-file", {
      ...edits,
      version: getSyncedVersion(view.state) + 1,
    });
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.refusal.reason, "session-lost");
    assert.equal(onDisk(), SOURCE);
    assert.equal(inMain(), SOURCE);
  });

  it("has nothing to save after an undo back to the text of the file", async function () {
    const view = await openEditor();
    type(view, 0, "Draft. ");
    await settled();
    assert.equal(provider.isModified(filePath), true);
    view.dispatch({ changes: { from: 0, to: "Draft. ".length } });
    await settled();
    assert.equal(provider.isModified(filePath), false);

    type(view, 0, "Kept. ");
    await settled();
    assert.deepEqual(await save(view), { ok: true });
    assert.equal(provider.isModified(filePath), false);
    view.dispatch({ changes: { from: 0, to: "Kept. ".length } });
    await settled();
    assert.equal(provider.isModified(filePath), true, "the file has the saved text now");
  });
});
