/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider taken remote change specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Another program changes the file of an open document that
 *                  has no unsaved text. The REAL DocumentManager takes the
 *                  change as an edit of the document, so the letters that the
 *                  author types meanwhile, which an editor sends for the text
 *                  before the change, are in the document with it (#309).
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { ChangeSet } from "@codemirror/state";
import { strict as assert } from "assert";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import serializeChangeSet from "source/common/util/serialize-change-set";
import { DP_EVENTS, type EditorEdits } from "source/types/common/documents";
import { bootDocumentManager, emitWatchdogEvent } from "./documents-provider-seam";
import { userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";

const FIRST = "First paragraph.\n";
const LAST = "Last paragraph.\n";

describe("Documents-provider remote change of a saved document", function () {
  let root: string;
  let filePath: string;
  let provider: DocumentManager;
  let writes: number;
  let events: string[];

  /** The text of the document, and the version that an editor of it has. */
  let version: number;

  /** Another program writes the file. */
  function writeOutside(content: string): void {
    writeFileSync(filePath, content, "utf-8");
    writes += 1;
    const later = new Date(Date.now() + writes * 10_000);
    utimesSync(filePath, later, later);
    emitWatchdogEvent("change", filePath);
  }

  /** Letters for the text of `version` that an editor has and the document has not. */
  function typed(changes: ChangeSet): EditorEdits {
    const updates = [{ clientID: "editor", changes: serializeChangeSet(changes) }];
    return { filePath, version, updates };
  }

  /** The editor sends letters for the text of `version`. */
  async function type(changes: ChangeSet): Promise<unknown> {
    return await invokeMain("documents-authority", {
      command: "push-updates",
      payload: typed(changes),
    });
  }

  const text = (): string => provider.readMarkdownBufferContent(filePath) ?? "";

  async function until(condition: () => boolean): Promise<void> {
    const deadline = Date.now() + 2000;
    while (!condition() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-remote-taken-"));
    filePath = path.join(root, "Chapter.md");
    writeFileSync(filePath, FIRST + LAST, "utf-8");
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    provider = await bootDocumentManager([root], { alwaysReloadFiles: true });
    version = (await provider.getDocument(filePath)).startVersion;
    writes = 0;
    events = [];
    for (const event of [DP_EVENTS.FILE_REMOTELY_CHANGED, DP_EVENTS.FILE_LOADED_AGAIN]) {
      provider.on(event, () => events.push(event));
    }
  });

  afterEach(async function () {
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("keeps a letter that an editor sends for the text before the change", async function () {
    writeOutside(`${FIRST}${LAST}Appended.\n`);
    await until(() => text().includes("Appended."));
    const taken = await type(
      ChangeSet.of({ from: FIRST.length - 1, insert: " Typed." }, (FIRST + LAST).length),
    );

    assert.equal(taken, true);
    assert.equal(text(), `First paragraph. Typed.\n${LAST}Appended.\n`);
    assert.equal(provider.isModified(filePath), true, "the letters are not in the file");
    assert.deepEqual(events, [DP_EVENTS.FILE_REMOTELY_CHANGED]);
    assert.equal((await provider.saveFile(filePath)).ok, true, "the document has both texts");
    assert.equal(readFileSync(filePath, "utf-8"), text());
  });

  it("keeps a letter at its place between two changed places", async function () {
    writeOutside(`Title\n${FIRST}${LAST}Appended.\n`);
    await until(() => text().includes("Appended."));
    await type(ChangeSet.of({ from: FIRST.length - 1, insert: " Typed." }, (FIRST + LAST).length));

    assert.equal(text(), `Title\nFirst paragraph. Typed.\n${LAST}Appended.\n`);
  });

  it("takes no change once a letter is unsaved", async function () {
    writeFileSync(filePath, `${FIRST}${LAST}Appended.\n`, "utf-8");
    await type(ChangeSet.of({ from: 0, insert: "Typed. " }, (FIRST + LAST).length));
    writeOutside(`${FIRST}${LAST}Appended.\n`);
    await new Promise((resolve) => setTimeout(resolve, 200));

    assert.equal(text(), `Typed. ${FIRST}${LAST}`);
    assert.deepEqual(await invokeMain("documents-provider", { command: "get-disk-states" }), {
      [filePath]: "changed",
    });
  });

  it("gives an editor each change as an update of the text that it has", async function () {
    writeOutside(`${FIRST}${LAST}Appended.\n`);
    await until(() => text().includes("Appended."));
    const updates = await invokeMain("documents-authority", {
      command: "pull-updates",
      payload: { filePath, version },
    });

    assert.equal(updates !== false && updates.length, 1);
    assert.equal(provider.isModified(filePath), false);
  });

  it("makes the editors load the document again when the author gives up the text", async function () {
    await type(ChangeSet.of({ from: 0, insert: "Typed. " }, (FIRST + LAST).length));
    await invokeMain("documents-provider", {
      command: "load-from-disk",
      payload: { path: filePath, edits: [] },
    });

    assert.equal(text(), FIRST + LAST);
    assert.equal(provider.isModified(filePath), false);
    assert.deepEqual(events, [DP_EVENTS.FILE_LOADED_AGAIN]);
  });

  it("gives up the letters that the window had not sent yet", async function () {
    const letters = ChangeSet.of({ from: 0, insert: "Typed. " }, (FIRST + LAST).length);
    await invokeMain("documents-provider", {
      command: "load-from-disk",
      payload: { path: filePath, edits: [typed(letters)] },
    });
    await type(letters); // The same letters, which the window was sending

    assert.equal(text(), FIRST + LAST);
    assert.equal(provider.isModified(filePath), false);
  });

  const diskStates = async (): Promise<unknown> =>
    await invokeMain("documents-provider", { command: "get-disk-states" });

  it("keeps its text when the file loses all of it, and takes the text that follows", async function () {
    writeOutside("");
    await until(() => provider.isModified(filePath));

    assert.equal(text(), FIRST + LAST, "an empty file replaces nothing");
    assert.deepEqual(await diskStates(), { [filePath]: "changed" });
    const save = await provider.saveFile(filePath);
    assert.equal(save.ok ? undefined : save.refusal.reason, "disk-changed");
    assert.equal(readFileSync(filePath, "utf-8"), "");

    writeOutside(`${FIRST}Written later.\n`);
    await until(() => text().includes("Written later."));
    assert.equal(text(), `${FIRST}Written later.\n`);
    assert.deepEqual(await diskStates(), {});
    assert.equal(provider.isModified(filePath), false);
  });

  it("keeps the letters that the author typed between the empty file and its text", async function () {
    writeOutside("");
    await until(() => provider.isModified(filePath));
    await type(ChangeSet.of({ from: 0, insert: "Typed. " }, (FIRST + LAST).length));
    writeOutside(`${FIRST}Written later.\n`);
    await new Promise((resolve) => setTimeout(resolve, 200));

    assert.equal(text(), `Typed. ${FIRST}${LAST}`);
    assert.deepEqual(await diskStates(), { [filePath]: "changed" });
  });

  it("takes a file that another program replaces with an older one", async function () {
    writeFileSync(filePath, `${FIRST}Older.\n`, "utf-8");
    const past = new Date(Date.now() - 1_000_000);
    utimesSync(filePath, past, past);
    emitWatchdogEvent("change", filePath);
    await until(() => text().includes("Older."));

    assert.equal(text(), `${FIRST}Older.\n`);
  });
});
