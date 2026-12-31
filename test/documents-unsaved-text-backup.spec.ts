/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider unsaved text backup specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The application ends while a document has unsaved text.
 *                  The next start of the REAL DocumentManager over the same
 *                  application data has the text again: its tab is there, the
 *                  document is modified before an editor shows it, and the
 *                  file on disk is as it was (#268). A save and a discard
 *                  end that. The kill of the process is the subject of
 *                  e2e/unsaved-text-after-crash.spec.ts.
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { BrowserWindow } from "electron";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import {
  BACKUP_FAILED_CHANNEL,
  type BackupFailedBroadcast,
} from "source/types/common/document-collaboration";
import {
  FILE_REMOVED_KEPT_CHANNEL,
  REMOTE_CHANGE_KEPT_CHANNEL,
} from "source/types/common/documents";
import type { IpcBroadcastContracts } from "source/types/renderer/ipc-bridge";
import { allowWrites, refuseWrites } from "./database-lock";
import { bootDocumentManager } from "./documents-provider-seam";
import { messageBoxes, sentMessagesFor, userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";
import { removeStoredState, STATE_DATABASE } from "./stored-collaboration-state";

const SAVED = "A lattice is a free abelian group with a bilinear form.\n";
const PREFIX = "Definition. ";
const TYPED = `${PREFIX}${SAVED}`;
// The second button of the close prompt: discard the unsaved text.
const DISCARD = 1;

describe("Documents-provider backup of unsaved text", function () {
  let root: string;
  let filePath: string;
  let otherPath: string;
  let provider: DocumentManager;
  let window: BrowserWindow;

  function pane(): { windowId: string; leafId: string } {
    const windowId = provider.windowKeys()[0];
    return { windowId, leafId: provider.leafIds(windowId)[0] };
  }

  function messages(channel: keyof IpcBroadcastContracts): unknown[] {
    return sentMessagesFor(window)
      .filter(([sent]) => sent === channel)
      .map(([, payload]) => payload);
  }

  async function openTabs(): Promise<string[]> {
    const tabs: string[] = [];
    await provider.forEachLeaf(async (tabManager) => {
      tabs.push(...tabManager.openFiles.map((file) => file.path));
      return false;
    });
    return tabs;
  }

  async function open(file: string): Promise<void> {
    const { windowId, leafId } = pane();
    await provider.getDocument(file);
    assert.equal(await provider.openFile(windowId, leafId, file, true), true);
  }

  async function type(insert: string, at = 0): Promise<void> {
    await provider.applyWorkspaceTextEdits([
      { documentPath: filePath, range: { from: at, to: at }, insert },
    ]);
  }

  /** Ends the application, and starts it with a window that asks for its tabs. */
  async function restart(between: () => void = () => {}): Promise<void> {
    window.close();
    await provider.shutdown();
    between();
    provider = await bootDocumentManager([root]);
    window = new BrowserWindow();
    await invokeMain("documents-provider", {
      command: "retrieve-tab-config",
      payload: { windowId: pane().windowId },
    });
    for (let tick = 0; tick < 20; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-unsaved-backup-"));
    filePath = path.join(root, "Lattices.md");
    otherPath = path.join(root, "Groups.md");
    writeFileSync(filePath, SAVED, "utf-8");
    writeFileSync(otherPath, "A group is a set with an associative operation.\n", "utf-8");
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    removeStoredState();
    messageBoxes.shown.length = 0;
    messageBoxes.answer = undefined;
    provider = await bootDocumentManager([root]);
    window = new BrowserWindow();
    await open(filePath);
  });

  afterEach(async function () {
    allowWrites(STATE_DATABASE);
    window.close();
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    removeStoredState();
  });

  it("has the typed text of a document behind another tab, and leaves its file alone", async function () {
    await type(PREFIX);
    await open(otherPath);

    await restart();

    assert.deepEqual(await openTabs(), [filePath, otherPath]);
    assert.equal(provider.readMarkdownBufferContent(filePath), TYPED);
    assert.equal(provider.isModified(filePath), true);
    assert.equal(readFileSync(filePath, "utf-8"), SAVED);
    assert.deepEqual(messages(REMOTE_CHANGE_KEPT_CHANNEL), [], "the file did not change");

    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    assert.equal(readFileSync(filePath, "utf-8"), TYPED);
  });

  it("has the text that the author typed after a restart, at the next one", async function () {
    await type(PREFIX);
    await restart();
    await type("Remark. ");
    await restart();

    assert.equal(provider.readMarkdownBufferContent(filePath), `Remark. ${TYPED}`);
  });

  it("opens the saved file after a save", async function () {
    await type(PREFIX);
    await restart();
    assert.deepEqual(await provider.saveFile(filePath), { ok: true });

    const later = "Text of another program.\n";
    await restart(() => writeFileSync(filePath, later, "utf-8"));

    await provider.getDocument(filePath);
    assert.equal(provider.readMarkdownBufferContent(filePath), later);
    assert.equal(provider.isModified(filePath), false);
  });

  it("opens the file after the author discarded the text", async function () {
    await type(PREFIX);
    await restart();
    messageBoxes.answer = DISCARD;
    const { windowId, leafId } = pane();
    assert.equal(await provider.closeFile(windowId, leafId, filePath), true);

    await restart();

    assert.deepEqual(await openTabs(), []);
    await provider.getDocument(filePath);
    assert.equal(provider.readMarkdownBufferContent(filePath), SAVED);
    assert.equal(provider.isModified(filePath), false);
  });

  it("opens the file after an edit that the author undid", async function () {
    await type(PREFIX);
    await provider.applyWorkspaceTextEdits([
      { documentPath: filePath, range: { from: 0, to: PREFIX.length }, insert: "" },
    ]);

    await restart();

    await provider.getDocument(filePath);
    assert.equal(provider.readMarkdownBufferContent(filePath), SAVED);
    assert.equal(provider.isModified(filePath), false);
  });

  it("keeps the text over a file that changed meanwhile, and says so", async function () {
    await type(PREFIX);
    const changed = "Text of another program.\n";

    await restart(() => writeFileSync(filePath, changed, "utf-8"));

    assert.equal(provider.readMarkdownBufferContent(filePath), TYPED);
    assert.equal(provider.isModified(filePath), true);
    assert.equal(readFileSync(filePath, "utf-8"), changed);
    assert.deepEqual(messages(REMOTE_CHANGE_KEPT_CHANNEL), [
      { filePath, unsavedChanges: true, frozenReview: false },
    ]);
  });

  it("keeps the text of a file that is gone, and a save writes the file again", async function () {
    await type(PREFIX);

    await restart(() => unlinkSync(filePath));

    assert.deepEqual(await openTabs(), [filePath]);
    assert.equal(provider.readMarkdownBufferContent(filePath), TYPED);
    assert.deepEqual(messages(FILE_REMOVED_KEPT_CHANNEL), [{ filePath, saveWritesFile: true }]);
    assert.equal(existsSync(filePath), false);

    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    assert.equal(readFileSync(filePath, "utf-8"), TYPED);
  });

  it("opens a tab for a document whose tab the last session did not store", async function () {
    await type(PREFIX);

    await restart(() => unlinkSync(path.join(userData, "documents.yaml")));

    assert.deepEqual(await openTabs(), [filePath]);
    assert.equal(provider.readMarkdownBufferContent(filePath), TYPED);
  });

  it("goes on with the text and names the cause when the backup cannot be written", async function () {
    refuseWrites(STATE_DATABASE);
    await type(PREFIX);
    await provider.shutdown();

    const failures = messages(BACKUP_FAILED_CHANNEL) as BackupFailedBroadcast[];
    assert.deepEqual(
      failures.map((failure) => failure.filePath),
      [filePath],
    );
    assert.match(failures[0].cause, /locked/);
    allowWrites(STATE_DATABASE);
    provider = await bootDocumentManager([root]);
  });
});
