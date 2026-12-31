/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        What a window holds of the workspaces
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A window holds the children of the folders that it shows
 *                  and nothing else of the workspaces. A notification names
 *                  the folders that changed, and the window shows
 *                  their new children.
 *
 * END HEADER
 */

// Must be the first local import: it installs window.ipc before the stores
// read it at their module top level.
import "./document-collaboration-ipc-double";
import { strict as assert } from "assert";
import { createPinia, setActivePinia } from "pinia";
import { useFolderTree } from "source/pinia/folder-tree";
import {
  useDescriptor,
  useFolderChildren,
  usePathMatches,
  useWorkspaceStore,
} from "source/pinia/workspace-store";
import type { AnyDescriptor, OtherFileDescriptor } from "source/types/common/fsal";
import type { PathQuery } from "source/workspace-service/workspace-index/ipc-contract";
import { type EffectScope, effectScope, ref } from "vue";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";
import { provideWindowConfig } from "./window-config-double";

const ROOT = "/workspace";
const CURVES = `${ROOT}/curves`;
const SURFACES = `${ROOT}/surfaces`;

interface IndexRequest {
  command: string;
  payload?: unknown;
}

function figure(dir: string, name: string): OtherFileDescriptor {
  return {
    path: `${dir}/${name}`,
    dir,
    name,
    ext: ".png",
    type: "other",
    size: 1,
    modtime: 0,
    creationtime: 0,
  };
}

/** Waits until each request that the window sent has its answer. */
async function settled(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function names(children: readonly AnyDescriptor[] | undefined): string[] | undefined {
  return children?.map((child) => child.name);
}

describe("The reads of the workspaces by a window", function () {
  /** The files on disk, by their folder */
  let files: Map<string, OtherFileDescriptor[]>;
  let scope: EffectScope;
  /** Runs before each answer, so a spec can hold one back. */
  let beforeAnswer: (request: IndexRequest) => Promise<void>;

  function answer({ command, payload }: IndexRequest): unknown {
    switch (command) {
      case "read-directory":
        return files.get(payload as string) ?? [];
      case "read-folders":
        return [...files].map(([folder, children]) => ({ folder, children }));
      case "find-descriptor":
        return [...files.values()].flat().find((file) => file.path === payload) ?? null;
      case "find-paths": {
        const descriptors = [...files.values()]
          .flat()
          .filter((file) => file.name.includes((payload as PathQuery).query));
        return { matches: descriptors.map((file) => file.path), descriptors };
      }
      case "get-projects":
        return [];
      default:
        throw new Error(`This spec answers no ${command}`);
    }
  }

  beforeEach(async function () {
    files = new Map([
      [ROOT, [figure(ROOT, "cover.png")]],
      [CURVES, [figure(CURVES, "cusp.png")]],
      [SURFACES, [figure(SURFACES, "cone.png")]],
    ]);
    beforeAnswer = async () => {};
    documentCollaborationIpcDouble.reset();
    provideWindowConfig({ app: { openFiles: [], openWorkspaces: [] } });
    documentCollaborationIpcDouble.setServiceResponder(async (channel, message) => {
      assert.equal(channel, "workspace-index");
      const found = answer(message);
      await beforeAnswer(message);
      return found;
    });
    setActivePinia(createPinia());
    scope = effectScope();
    useWorkspaceStore();
    await settled();
  });

  afterEach(function () {
    scope.stop();
    useWorkspaceStore().$dispose();
  });

  it("holds the children of the folders in use, and follows a folder that changed", async function () {
    const children = scope.run(() => useFolderChildren(() => [CURVES, SURFACES]))!;
    await settled();
    assert.deepEqual([...children.value.keys()], [CURVES, SURFACES]);

    files.get(CURVES)!.push(figure(CURVES, "node.png"));
    files.get(ROOT)!.push(figure(ROOT, "back.png"));
    documentCollaborationIpcDouble.emitServiceEvent("folders-changed", [CURVES, ROOT]);
    await settled();

    assert.deepEqual([...children.value.keys()], [CURVES, SURFACES]);
    assert.deepEqual(names(children.value.get(CURVES)), ["cusp.png", "node.png"]);
    assert.deepEqual(names(children.value.get(SURFACES)), ["cone.png"]);
  });

  it("holds nothing of a folder that is no longer in use", async function () {
    const shown = ref([CURVES]);
    const children = scope.run(() => useFolderChildren(() => shown.value))!;
    await settled();
    shown.value = [];
    assert.equal(children.value.size, 0);

    documentCollaborationIpcDouble.emitServiceEvent("folders-changed", [CURVES]);
    documentCollaborationIpcDouble.emitServiceEvent("workspace-indexed");
    await settled();
    assert.equal(children.value.size, 0);
  });

  it("reads a folder again that changed during its read", async function () {
    const held = Promise.withResolvers<void>();
    beforeAnswer = async () => await held.promise;
    const children = scope.run(() => useFolderChildren(() => [CURVES]))!;
    await settled();

    files.set(CURVES, [figure(CURVES, "tacnode.png")]);
    documentCollaborationIpcDouble.emitServiceEvent("folders-changed", [CURVES]);
    held.resolve();
    await settled();
    assert.deepEqual(names(children.value.get(CURVES)), ["tacnode.png"]);
  });

  it("tells a path that is not on disk from one that it did not read yet", async function () {
    const missing = scope.run(() => useDescriptor(() => `${ROOT}/missing.png`))!;
    assert.equal(missing.value, undefined);
    await settled();
    assert.equal(missing.value, null);
  });

  it("holds the content of a folder at every depth, and follows a folder in it that changed", async function () {
    const tree = scope.run(() => useFolderTree(() => ROOT))!;
    assert.equal(tree.value, undefined);
    await settled();
    assert.deepEqual([...tree.value!.keys()], [ROOT, CURVES, SURFACES]);

    files.set(SURFACES, []);
    documentCollaborationIpcDouble.emitServiceEvent("folders-changed", [SURFACES, "/elsewhere"]);
    await settled();
    assert.deepEqual(names(tree.value!.get(SURFACES)), []);
    assert.deepEqual(names(tree.value!.get(CURVES)), ["cusp.png"]);
  });

  it("keeps the matches of a query until those of the next one arrive", async function () {
    const words = ref<string | undefined>("cusp");
    const matches = scope.run(() =>
      usePathMatches(() =>
        words.value === undefined ? undefined : { query: words.value, filesOnly: false },
      ),
    )!;
    await settled();
    assert.deepEqual(matches.value?.matches, [`${CURVES}/cusp.png`]);

    words.value = "cone";
    assert.deepEqual(matches.value?.matches, [`${CURVES}/cusp.png`]);
    await settled();
    assert.deepEqual(matches.value?.matches, [`${SURFACES}/cone.png`]);

    words.value = undefined;
    assert.equal(matches.value, undefined);
  });

  it("fills in the matches of a query while the workspaces are indexed, and says when the search ended", async function () {
    const cusp = figure(CURVES, "cusp.png");
    const cuspidal = figure(SURFACES, "cuspidal.png");
    let sendFound: (more: OtherFileDescriptor[]) => void = () => {};
    let end: () => void = () => {};
    documentCollaborationIpcDouble.setServiceResponder(async (_channel, _message, sendProgress) => {
      sendFound = (more) =>
        sendProgress({ matches: more.map((file) => file.path), descriptors: more });
      await new Promise<void>((resolve) => {
        end = resolve;
      });
      return { matches: [cuspidal.path, cusp.path], descriptors: [cuspidal, cusp] };
    });

    const found = scope.run(() => usePathMatches(() => ({ query: "cusp", filesOnly: false })))!;
    assert.deepEqual(found.value, { matches: [], descriptors: [], complete: false });
    await settled();
    sendFound([cusp]);
    await settled();
    assert.deepEqual(found.value, { matches: [cusp.path], descriptors: [cusp], complete: false });
    sendFound([cuspidal]);
    await settled();
    assert.deepEqual(found.value?.matches, [cusp.path, cuspidal.path]);
    end();
    await settled();
    assert.equal(found.value?.complete, true);
    assert.deepEqual(found.value?.matches, [cuspidal.path, cusp.path]);
  });
});
