/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the window's panes and modified documents (#261)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A window follows its panes, its tabs and the documents with
 *                  unsaved text from the messages of the documents provider
 *                  alone. The REAL DocumentManager gets each operation, the
 *                  REAL store gets the messages that a window gets, and after
 *                  each operation the store has the state of the provider. The
 *                  window asks for that state one time, when it starts.
 *
 * END HEADER
 */

// Must be the first local import: the store reads window.ipc when it loads.
import "./document-collaboration-ipc-double";
// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { ChangeSet } from "@codemirror/state";
import type { BranchNodeJSON, LeafNodeJSON } from "@dts/common/documents";
import { DP_EVENTS } from "@dts/common/documents";
import { strict as assert } from "assert";
import { BrowserWindow } from "electron";
import { mkdirSync, realpathSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { createPinia, setActivePinia } from "pinia";
import type DocumentManager from "source/app/service-providers/documents";
import type { DocumentsUpdateBroadcast } from "source/app/service-providers/documents";
import { useDocumentTreeStore } from "source/pinia/document-tree-store";
import { documentCollaborationIpcDouble as ipc } from "./document-collaboration-ipc-double";
import { bootDocumentManager } from "./documents-provider-seam";
import {
  appListeners,
  appQuitRequests,
  messageBoxes,
  sentMessagesFor,
  userData,
} from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";
import { removeStoredState } from "./stored-collaboration-state";
import { provideWindowConfig } from "./window-config-double";

const TEXT = "A root system spans its lattice.\n";
/** The answer "Don't save" of the prompt of a close. */
const DISCARD = 1;

const leafsOf = (tree: BranchNodeJSON | LeafNodeJSON): LeafNodeJSON[] =>
  tree.type === "leaf" ? [tree] : tree.nodes.flatMap(leafsOf);

/** The value without the proxies of Vue. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("The panes and the modified documents of a window", function () {
  let root: string;
  let provider: DocumentManager;
  let windowId: string;
  let window: BrowserWindow;
  let store: ReturnType<typeof useDocumentTreeStore>;
  let delivered: number;

  /** The messages that the window did not get yet. */
  function newMessages(): DocumentsUpdateBroadcast[] {
    const messages = sentMessagesFor(window).filter(([channel]) => channel === "documents-update");
    const fresh = messages.slice(delivered).map(([, update]) => update as DocumentsUpdateBroadcast);
    delivered = messages.length;
    return structuredClone(fresh);
  }

  /** Gives the window its messages, and compares it with the provider. */
  async function assertWindowFollows(): Promise<void> {
    for (const message of newMessages()) {
      ipc.emit("documents-update", message);
    }
    const tree = await invokeMain("documents-provider", {
      command: "retrieve-tab-config",
      payload: { windowId },
    });
    const modified = await invokeMain("documents-provider", {
      command: "get-file-modification-status",
    });
    assert.deepEqual(plain(store.paneData), plain(leafsOf(tree)), "the panes and their tabs");
    assert.deepEqual([...store.modifiedDocuments].sort(), [...modified].sort());
  }

  /** Answers the requests that the stores send when a window starts. */
  async function askProvider({ command }: { command: string }): Promise<unknown> {
    switch (command) {
      case "retrieve-tab-config":
        return await invokeMain("documents-provider", { command, payload: { windowId } });
      case "get-file-modification-status":
        return await invokeMain("documents-provider", { command });
      default:
        return { snippets: [], diagnostics: [] }; // The snippets of the author: none
    }
  }

  function write(name: string): string {
    const filePath = path.join(root, name);
    writeFileSync(filePath, TEXT, "utf-8");
    return filePath;
  }

  async function open(filePath: string, leafId = provider.leafIds(windowId)[0]): Promise<void> {
    await provider.getDocument(filePath);
    assert.equal(await provider.openFile(windowId, leafId, filePath, true), true);
  }

  /** The author types a word at the start of the document. */
  async function type(filePath: string, version: number): Promise<void> {
    const length = TEXT.length + version * 2;
    const changes = ChangeSet.of({ from: 0, insert: "x " }, length).toJSON();
    const taken = await invokeMain("documents-authority", {
      command: "push-updates",
      payload: { filePath, version, updates: [{ changes, clientID: "window" }] },
    });
    assert.equal(taken, true, "the provider takes the text");
  }

  async function startStore(): Promise<void> {
    store = useDocumentTreeStore();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  beforeEach(async function () {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), "zettlr-panes-")));
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    removeStoredState();
    appListeners.delete("before-quit");
    appQuitRequests.length = 0;
    messageBoxes.shown.length = 0;
    messageBoxes.answer = undefined;

    provider = await bootDocumentManager([root]);
    windowId = provider.windowKeys()[0];
    window = new BrowserWindow();
    delivered = 0;
    ipc.reset();
    ipc.setInvokeResponder(askProvider);
    provideWindowConfig({
      app: { openWorkspaces: [root] },
      fileManager: { expandedDirectories: [] },
      window: { fileManagerVisible: true, sidebarVisible: true },
    });
    globalThis.window.history.replaceState(null, "", `?window_id=${windowId}`);
    setActivePinia(createPinia());
    await startStore();
  });

  afterEach(async function () {
    window.close();
    ipc.reset();
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("follow each change of the tabs and the panes", async function () {
    const [first, second] = [write("first.md"), write("second.md")];
    await open(first);
    await assertWindowFollows();
    assert.equal(store.lastLeafActiveFile?.path, first);
    await open(second);
    await assertWindowFollows();

    const [leafId] = provider.leafIds(windowId);
    await invokeMain("documents-provider", {
      command: "set-pinned",
      payload: { windowId, leafId, path: second, pinned: true },
    });
    await assertWindowFollows();
    provider.sortOpenFiles(windowId, leafId, [second, first]);
    await assertWindowFollows();
    await provider.navigateBack(windowId, leafId);
    await assertWindowFollows();
    assert.equal(store.lastLeafActiveFile?.path, first);

    await provider.splitLeaf(windowId, leafId, "horizontal", "after", first);
    await assertWindowFollows();
    assert.equal(store.paneData.length, 2);
    const [, target] = provider.leafIds(windowId);
    provider.closeLeaf(windowId, target);
    await assertWindowFollows();
    assert.equal(store.lastLeafId, leafId, "the pane that stays has the focus");
  });

  it("carry the place that a jump goes to", async function () {
    const target = write("target.md");
    const targetRange = { from: 2, to: 6 };
    const [leafId] = provider.leafIds(windowId);
    await provider.openFile(windowId, leafId, target, true, { targetRange });
    await assertWindowFollows();
    assert.deepEqual(plain(store.pendingRangeNavigation), {
      leafId,
      filePath: target,
      range: targetRange,
    });
  });

  it("follow the first change of a document and its save, and get nothing between", async function () {
    const filePath = write("note.md");
    await open(filePath);
    await assertWindowFollows();

    await type(filePath, 0);
    await assertWindowFollows();
    assert.deepEqual(plain(store.modifiedDocuments), [filePath]);

    await type(filePath, 1);
    assert.deepEqual(
      newMessages().map(({ event }) => event),
      [DP_EVENTS.TEXT_CHANGED],
      "a modified document stays modified",
    );

    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    await assertWindowFollows();
    assert.deepEqual(plain(store.modifiedDocuments), []);
  });

  it("follow a modified document to its new path", async function () {
    const filePath = write("old.md");
    const newPath = path.join(root, "new.md");
    await open(filePath);
    await type(filePath, 0);
    await provider.hasMovedFile(filePath, newPath);
    await assertWindowFollows();
    assert.deepEqual(plain(store.modifiedDocuments), [newPath]);
  });

  it("drop a document whose text the author discards or loads from disk", async function () {
    const [closed, reloaded] = [write("closed.md"), write("reloaded.md")];
    await open(closed);
    await open(reloaded);
    await type(closed, 0);
    await type(reloaded, 0);
    await assertWindowFollows();
    assert.equal(store.modifiedDocuments.length, 2);

    await provider.notifyRemoteChange(reloaded);
    await assertWindowFollows();
    assert.deepEqual(plain(store.modifiedDocuments), [closed]);

    messageBoxes.answer = DISCARD;
    const [leafId] = provider.leafIds(windowId);
    assert.equal(await provider.closeFile(windowId, leafId, closed), true);
    await assertWindowFollows();
    assert.deepEqual(plain(store.modifiedDocuments), []);
  });

  it("name the document that a new window shows before a pane has the keyboard", async function () {
    const filePath = write("restored.md");
    await open(filePath);
    setActivePinia(createPinia());
    newMessages(); // The messages of a time without this window
    await startStore();
    assert.equal(store.lastLeafActiveFile?.path, filePath);
  });

  it("apply the messages that arrive before the first answer after it", async function () {
    const filePath = write("early.md");
    let answer = (): void => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    ipc.reset();
    ipc.setInvokeResponder(async (message) => {
      const state = structuredClone(await askProvider(message));
      await waiting;
      return state;
    });
    setActivePinia(createPinia());
    await startStore();
    newMessages();
    await open(filePath);
    await type(filePath, 0);
    for (const message of newMessages()) {
      ipc.emit("documents-update", message);
    }
    answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await assertWindowFollows();
    assert.equal(store.lastLeafActiveFile?.path, filePath);
    assert.deepEqual(plain(store.modifiedDocuments), [filePath]);
  });
});
