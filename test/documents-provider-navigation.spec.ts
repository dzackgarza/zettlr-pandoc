/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider navigation join specs (issue #1, review C6)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Locks the documents-provider half of the reference
 *                  navigation join at the provider layer (the TabManager
 *                  history semantics themselves stay locked by
 *                  test/tab-manager-history.spec.ts). Driven per the
 *                  provider-shell pattern: the REAL DocumentManager is
 *                  constructed over its injected AppServiceContainer seam,
 *                  booted against the real on-disk fixture workspace, and
 *                  invoked through the REAL registered 'documents-provider'
 *                  ipcMain handler. Proven joins:
 *
 *                  - 'open-file' carrying targetRange/sourceLocation STAMPS
 *                    the origin pane's current history entry with the sent
 *                    DocumentLocation and ECHOES targetRange on the
 *                    ACTIVE_FILE broadcast context (the renderer's cue to
 *                    select the definition token).
 *                  - 'navigate-back' returns the WIDENED history entry: the
 *                    ACTIVE_FILE broadcast carries the origin path plus the
 *                    exact stamped DocumentLocation, and the forward leg
 *                    restores the stamped destination location symmetrically.
 *                  - 'leave-place' puts a place inside a document into the
 *                    history (#312), and a step that the history does not have
 *                    broadcasts nothing.
 *
 * END HEADER
 */

// The harness must load before any provider module: the provider graph
// imports 'electron' at module scope.
import "./headless-electron-harness.cjs";
import { DP_EVENTS } from "@dts/common/documents";
import type { DocumentLocation } from "@dzack/pandoc-editor/references/types";
import { strict as assert } from "assert";
import { mkdirSync, readFileSync, rmSync } from "fs";
import path from "path";
import type { AppServiceContainer } from "source/app/app-service-container";
import DocumentManager, {
  type DocumentsUpdateContext,
} from "source/app/service-providers/documents";
import LogProvider from "source/app/service-providers/log";
import { userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";
import { workspaceServiceDouble } from "./workspace-service-double";

const FIXTURE_ROOT = path.resolve("test", "fixtures", "reference-workspace");
const HALPHEN = path.join(FIXTURE_ROOT, "ProjectA", "Halphen_Surfaces.md");
const THEOREMS = path.join(FIXTURE_ROOT, "ProjectA", "Theorems.md");

/**
 * The harness's Electron userData directory. Read from the harness rather than
 * recomputed: it is created per process, and a second copy of the path here is
 * how the two came to share one fixed directory across concurrent runs.
 */
const USER_DATA: string = userData;

describe("Documents-provider navigation join (review C6)", function () {
  let provider: DocumentManager;
  let windowId: string;
  let leafId: string;
  /** Every ACTIVE_FILE broadcast context, in emission order. */
  const activeFileEvents: DocumentsUpdateContext[] = [];

  before(async function () {
    // Isolate the provider's persisted tab-tree store: a fresh boot must
    // create one window with one empty pane.
    mkdirSync(USER_DATA, { recursive: true });
    mkdirSync(path.join(USER_DATA, "logs"), { recursive: true });
    rmSync(path.join(USER_DATA, "documents.yaml"), { force: true });

    // The injected AppServiceContainer seam, per the provider-shell pattern:
    // only the surfaces the exercised open/navigate paths consume, with the
    // real filesystem underneath (the fixture files are real files).
    const watcherSeam = {
      on: () => {},
      watchOnly: () => {},
      shutdown: async () => {},
    };
    const appSeam = {
      log: new LogProvider(),
      config: {
        get: () => ({
          app: { openFiles: [], openWorkspaces: [FIXTURE_ROOT] },
          system: { avoidNewTabs: false },
        }),
        addPath: (_path: string) => false,
      },
      fsal: {
        getWatchdog: () => watcherSeam,
        testAccess: async () => true,
      },
      workspaceService: workspaceServiceDouble(),
      recentDocs: {
        add: (_path: string) => {},
        markEdited: (_path: string) => {},
      },
    };

    provider = new DocumentManager(appSeam as unknown as AppServiceContainer);
    await provider.boot();

    const windows = provider.windowKeys();
    assert.equal(windows.length, 1, "a fresh boot must restore exactly one window");
    windowId = windows[0];
    const leafs = provider.leafIds(windowId);
    assert.equal(leafs.length, 1, "a fresh boot must restore exactly one pane");
    leafId = leafs[0];

    provider.on(DP_EVENTS.ACTIVE_FILE, (...args: unknown[]) => {
      activeFileEvents.push(args[0] as DocumentsUpdateContext);
    });
  });

  after(async function () {
    await provider.shutdown();
  });

  it("open-file with targetRange/sourceLocation stamps history and echoes the range", async function () {
    // Open the origin document plainly first: the pane's current history
    // entry now belongs to Halphen_Surfaces.md.
    const openedOrigin = await invokeMain("documents-provider", {
      command: "open-file",
      payload: { windowId, leafId, path: HALPHEN, newTab: true },
    });
    assert.equal(openedOrigin, true, "the origin fixture document must open");

    // The reference jump, exactly as followReferenceNavigationIntent sends
    // it: the REAL authored range of the definition id token plus the
    // captured origin location.
    const theoremsSource = readFileSync(THEOREMS, "utf-8");
    const idStart = theoremsSource.indexOf("#thm:torelli");
    assert.ok(idStart > 0, "the fixture must define thm:torelli");
    const targetRange = { from: idStart, to: idStart + "#thm:torelli".length };
    const originLocation: DocumentLocation = {
      documentPath: HALPHEN,
      selection: { anchor: { line: 4, column: 2 }, head: { line: 4, column: 2 } },
      top: { position: { line: 34, column: 0 }, margin: -4 },
      folds: [{ from: 3, to: 9 }],
      textLength: 2400,
    };

    const opened = await invokeMain("documents-provider", {
      command: "open-file",
      payload: {
        windowId,
        leafId,
        path: THEOREMS,
        newTab: true,
        targetRange,
        sourceLocation: originLocation,
      },
    });
    assert.equal(opened, true, "the jump target document must open");

    // The join's outward half: the ACTIVE_FILE broadcast for the opened
    // target carries the echoed targetRange (the renderer selects it).
    const activation = activeFileEvents[activeFileEvents.length - 1];
    assert.equal(activation.filePath, THEOREMS, "the pane must activate the jump target");
    assert.deepEqual(
      activation.targetRange,
      targetRange,
      "the ACTIVE_FILE context must echo the definition targetRange",
    );
  });

  it("navigate-back returns the widened entry; forward restores the stamped destination", async function () {
    const originLocation: DocumentLocation = {
      documentPath: HALPHEN,
      selection: { anchor: { line: 4, column: 2 }, head: { line: 4, column: 2 } },
      top: { position: { line: 34, column: 0 }, margin: -4 },
      folds: [{ from: 3, to: 9 }],
      textLength: 2400,
    };
    // The renderer sends its CURRENT location with the request so the
    // provider can stamp the Theorems entry before moving (Forward must
    // restore it later).
    const theoremsLocation: DocumentLocation = {
      documentPath: THEOREMS,
      selection: { anchor: { line: 0, column: 7 }, head: { line: 1, column: 9 } },
      top: { position: { line: 5, column: 5 }, margin: -4 },
      folds: [],
      textLength: 2400,
    };

    await invokeMain("documents-provider", {
      command: "navigate-back",
      payload: { windowId, leafId, location: theoremsLocation },
    });

    const backEvent = activeFileEvents[activeFileEvents.length - 1];
    assert.equal(backEvent.filePath, HALPHEN, "Back must return to the jump origin document");
    assert.deepEqual(
      backEvent.location,
      originLocation,
      "Back must carry the EXACT DocumentLocation the open-file jump stamped onto the origin entry",
    );

    await invokeMain("documents-provider", {
      command: "navigate-forward",
      payload: { windowId, leafId, location: originLocation },
    });
    const forwardEvent = activeFileEvents[activeFileEvents.length - 1];
    assert.equal(
      forwardEvent.filePath,
      THEOREMS,
      "Forward must return to the jump target document",
    );
    assert.deepEqual(
      forwardEvent.location,
      theoremsLocation,
      "Forward must carry the DocumentLocation stamped by the Back request",
    );
  });

  const theoremsAt = (line: number): DocumentLocation => ({
    documentPath: THEOREMS,
    selection: { anchor: { line, column: 0 }, head: { line, column: 0 } },
    top: { position: { line, column: 0 }, margin: -4 },
    folds: [],
    textLength: 2400,
  });
  const go = async (command: "navigate-back" | "navigate-forward", line: number): Promise<void> => {
    await invokeMain("documents-provider", {
      command,
      payload: { windowId, leafId, location: theoremsAt(line) },
    });
  };

  it("returns to the place in the same document that a jump left", async function () {
    await invokeMain("documents-provider", {
      command: "leave-place",
      payload: { windowId, leafId, location: theoremsAt(3), jump: true },
    });
    await go("navigate-back", 40);
    const { filePath, location } = activeFileEvents[activeFileEvents.length - 1];
    assert.equal(filePath, THEOREMS);
    assert.deepEqual(location, theoremsAt(3));

    await go("navigate-forward", 3);
    assert.deepEqual(activeFileEvents[activeFileEvents.length - 1].location, theoremsAt(40));
  });

  it("changes nothing without a later place", async function () {
    const before = activeFileEvents.length;
    await go("navigate-forward", 40);
    assert.equal(activeFileEvents.length, before, "the pane hears of no activation");
  });

  it("sends the line of a heading with the document that opens", async function () {
    await invokeMain("documents-provider", {
      command: "open-file",
      payload: { windowId, leafId, path: HALPHEN, newTab: true, targetLine: 12 },
    });
    const { filePath, targetLine } = activeFileEvents[activeFileEvents.length - 1];
    assert.equal(filePath, HALPHEN);
    assert.equal(targetLine, 12);
  });
});
