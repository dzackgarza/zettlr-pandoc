/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider kept remote change specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A loaded file changes on disk while the user does not
 *                  reload changes automatically. The REAL DocumentManager
 *                  keeps the editor contents, asks nothing, and tells each
 *                  window once; the window's "Load from disk" replaces the
 *                  buffer with the disk version.
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { BrowserWindow } from "electron";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import {
  REMOTE_CHANGE_KEPT_CHANNEL,
  type RemoteChangeKeptBroadcast,
  type SaveFileResult,
} from "source/types/common/documents";
import { bootDocumentManager, emitWatchdogEvent } from "./documents-provider-seam";
import { messageBoxes, sentMessagesFor, userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";

const EDITOR_SOURCE = "The editor version.\n";
const DISK_SOURCE = "The disk version.\n";

describe("Documents-provider kept remote change", function () {
  let root: string;
  let filePath: string;
  let provider: DocumentManager;
  let window: BrowserWindow;

  /** Waits until the watchdog event has run through the provider. */
  async function settle(): Promise<void> {
    for (let tick = 0; tick < 20; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  function keptBroadcasts(): RemoteChangeKeptBroadcast[] {
    return sentMessagesFor(window)
      .filter(([channel]) => channel === REMOTE_CHANGE_KEPT_CHANNEL)
      .map(([, payload]) => payload as RemoteChangeKeptBroadcast);
  }

  /** Writes the disk version with a modification time after the loaded one. */
  function changeOnDisk(content: string, secondsAhead: number): void {
    writeFileSync(filePath, content, "utf-8");
    const later = new Date(Date.now() + secondsAhead * 1000);
    utimesSync(filePath, later, later);
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-remote-kept-"));
    filePath = path.join(root, "Chapter.md");
    writeFileSync(filePath, EDITOR_SOURCE, "utf-8");
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    messageBoxes.shown.length = 0;
    messageBoxes.answer = undefined;
    provider = await bootDocumentManager([root]);
    await provider.getDocument(filePath);
    window = new BrowserWindow();
  });

  afterEach(async function () {
    window.close();
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("keeps the editor contents, asks nothing, and tells the window once", async function () {
    changeOnDisk(DISK_SOURCE, 10);
    emitWatchdogEvent("change", filePath);
    emitWatchdogEvent("change", filePath);
    await settle();

    assert.deepEqual(messageBoxes.shown, []);
    assert.equal(provider.readMarkdownBufferContent(filePath), EDITOR_SOURCE);
    assert.equal(provider.isModified(filePath), true);
    assert.deepEqual(keptBroadcasts(), [{ filePath, unsavedChanges: false, frozenReview: false }]);

    changeOnDisk("A second disk version.\n", 20);
    emitWatchdogEvent("change", filePath);
    await settle();
    assert.equal(keptBroadcasts().length, 2, "a newer disk version is a new notice");
  });

  /** The author types at the start of the document. */
  async function type(text: string): Promise<void> {
    await provider.applyWorkspaceTextEdits([
      { documentPath: filePath, range: { from: 0, to: 0 }, insert: text },
    ]);
  }

  async function diskStates(): Promise<unknown> {
    return await invokeMain("documents-provider", { command: "get-disk-states" });
  }

  it("does not save over the text of another program before the author says so (#273)", async function () {
    await type("Unsaved. ");
    changeOnDisk(DISK_SOURCE, 10);
    emitWatchdogEvent("change", filePath);
    await settle();
    assert.deepEqual(await diskStates(), { [filePath]: "changed" });

    const refused = await provider.saveFile(filePath);

    assert.equal(refused.ok ? undefined : refused.refusal.reason, "disk-changed");
    assert.equal(readFileSync(filePath, "utf-8"), DISK_SOURCE);
    assert.equal(provider.isModified(filePath), true);
    assert.deepEqual(
      await invokeMain("documents-provider", {
        command: "compare-with-disk",
        payload: { path: filePath, edits: [] },
      }),
      { disk: DISK_SOURCE, editor: `Unsaved. ${EDITOR_SOURCE}` },
    );

    const overwritten = (await invokeMain("documents-provider", {
      command: "overwrite-disk-version",
      payload: { path: filePath, edits: [] },
    })) as SaveFileResult;

    assert.equal(overwritten.ok, true);
    assert.equal(readFileSync(filePath, "utf-8"), `Unsaved. ${EDITOR_SOURCE}`);
    assert.equal(provider.isModified(filePath), false);
    assert.deepEqual(await diskStates(), {});
    assert.equal((await provider.saveFile(filePath)).ok, true, "the next save asks nothing");
  });

  it("refuses the save when no event told of the change on disk yet (#273)", async function () {
    await type("Unsaved. ");
    changeOnDisk(DISK_SOURCE, 10);

    const refused = await provider.saveFile(filePath);

    assert.equal(refused.ok ? undefined : refused.refusal.reason, "disk-changed");
    assert.equal(readFileSync(filePath, "utf-8"), DISK_SOURCE);
    assert.deepEqual(await diskStates(), { [filePath]: "changed" });
  });

  it("is over when the other program takes its change back (#273)", async function () {
    changeOnDisk(DISK_SOURCE, 10);
    emitWatchdogEvent("change", filePath);
    await settle();
    changeOnDisk(EDITOR_SOURCE, 20);
    emitWatchdogEvent("change", filePath);
    await settle();

    assert.deepEqual(await diskStates(), {});
    assert.equal(provider.isModified(filePath), false);
  });

  it("replaces the buffer with the disk version when the user loads it", async function () {
    changeOnDisk(DISK_SOURCE, 10);
    emitWatchdogEvent("change", filePath);
    await settle();

    await invokeMain("documents-provider", {
      command: "load-from-disk",
      payload: { path: filePath, edits: [] },
    });
    await provider.getDocument(filePath);

    assert.equal(provider.readMarkdownBufferContent(filePath), DISK_SOURCE);
    assert.equal(provider.isModified(filePath), false);
    assert.deepEqual(await diskStates(), {});
  });
});
