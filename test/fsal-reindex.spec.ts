/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FSAL tests of the index of the workspaces
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The FSAL lists the paths of a workspace, then reads each
 *                  one. Files that are removed between the list and the read
 *                  are gone, not a failure: the index reads the other files,
 *                  and its task leaves the status bar. These tests run the
 *                  real FSAL and the real task provider over a directory on
 *                  disk (#210).
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, rename, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type BootedWorkspace, bootFsal } from "./fsal-seam";

// Enough files that the index is still reading when the spec removes them.
const FILE_COUNT = 200;

describe("The index of the workspaces", function () {
  let root: string;
  let notes: string[];
  let booted: BootedWorkspace;

  before(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-reindex-"));
    notes = Array.from({ length: FILE_COUNT }, (_, index) =>
      path.join(root, `lattice-${index}.md`),
    );
    for (const [index, note] of notes.entries()) {
      await writeFile(note, `# Lattice ${index}\n\nAn even lattice of rank ${index}.\n`);
    }
    booted = await bootFsal(root);
  });

  after(async function () {
    await booted.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("reads the other files when files go away during the index, and ends its task", async function () {
    // The task says how many paths it reads once the list is complete.
    while (
      !booted.tasks.some(
        (task) => task.state === "running" && task.info?.startsWith("Indexing ") === true,
      )
    ) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const kept = notes[0];
    const removed = notes.slice(1);
    await Promise.all(removed.map((note) => unlink(note)));

    await booted.indexed();
    const last = booted.tasks.at(-1);
    assert.deepEqual(
      last?.state === "ended" ? last.failure : "running",
      null,
      "a removed file does not stop the index, and its task ends",
    );
    const descriptor = await booted.descriptorOf(kept);
    assert.equal(descriptor.type === "file" ? descriptor.firstHeading : null, "Lattice 0");
    // The watcher reports a removal after it, and each file leaves the list then.
    while ((await booted.indexed()).some(({ path: listedPath }) => removed.includes(listedPath))) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  });

  it("lists a moved folder at its new path when the move is answered", async function () {
    const from = path.join(root, "lattices");
    const to = path.join(root, "algebra");
    await mkdir(from);
    await writeFile(path.join(from, "root.md"), "# Root lattices\n");
    await rename(from, to);
    await booted.service.invoke("workspace-index", {
      command: "path-moved",
      payload: { from, to },
    });
    const listed = (await booted.indexed()).map((descriptor) => descriptor.path);
    assert.deepEqual(
      [from, path.join(from, "root.md"), to, path.join(to, "root.md")].map((listedPath) =>
        listed.includes(listedPath),
      ),
      [false, false, true, true],
    );
  });

  it("lists a folder that the author opens, and drops it when the author closes it", async function () {
    const other = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-reindex-other-"));
    const zariski = path.join(other, "zariski.md");
    await writeFile(zariski, "# Zariski\n");
    const before = (await booted.indexed()).map((descriptor) => descriptor.path);
    const nextIndex = async (change: () => void): Promise<string[]> => {
      const indexed = new Promise<void>((resolve) => {
        const stopListening = booted.service.on("workspace-indexed", () => {
          stopListening();
          resolve();
        });
      });
      change();
      await indexed;
      return (await booted.indexed()).map((descriptor) => descriptor.path);
    };
    try {
      const opened = await nextIndex(() => booted.config.addPath(other));
      assert.deepEqual(opened.toSorted(), [...before, other, zariski].toSorted());

      const closed = await nextIndex(() => booted.config.removePath(other));
      assert.deepEqual(closed.toSorted(), before.toSorted());
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it("reads the other files when it cannot read one of them (#257)", async function () {
    const other = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-reindex-other-"));
    const refused = path.join(other, "refused.md");
    const read = path.join(other, "zariski.md");
    await writeFile(refused, "# Refused\n");
    await writeFile(read, "# Zariski\n");
    const { index, config, service } = booted;
    const getDescriptorFor = index.getDescriptorFor.bind(index);
    index.getDescriptorFor = async (absPath, avoidDiskAccess) => {
      if (absPath === refused) {
        throw new Error("The extraction refuses the file");
      }
      return await getDescriptorFor(absPath, avoidDiskAccess);
    };
    try {
      const indexed = new Promise<void>((resolve) => {
        const stopListening = service.on("workspace-indexed", () => {
          stopListening();
          resolve();
        });
      });
      config.addPath(other);
      await indexed;
      const paths = (await booted.indexed()).map((descriptor) => descriptor.path);
      assert.deepEqual(
        [refused, read].map((note) => paths.includes(note)),
        [false, true],
      );
    } finally {
      index.getDescriptorFor = getDescriptorFor;
      await rm(other, { recursive: true, force: true });
    }
  });
});
