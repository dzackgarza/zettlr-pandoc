/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        What the workspace index answers about folders and paths
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     The windows ask the index for the children of a folder,
 *                  for a folder at every depth, and for the paths that match
 *                  a query. The index tells them which folders changed.
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type { PathMatches } from "source/workspace-service/workspace-index/ipc-contract";
import { type BootedWorkspace, bootFsal, untilWatching } from "./fsal-seam";

describe("The answers of the workspace index about folders", function () {
  let root: string;
  let booted: BootedWorkspace;
  const at = (...parts: string[]): string => path.join(root, ...parts);

  async function find(query: string, filesOnly: boolean): Promise<PathMatches> {
    const found = await booted.service.invoke("workspace-index", {
      command: "find-paths",
      payload: { query, filesOnly },
    });
    return {
      matches: found.matches.sort(),
      descriptors: found.descriptors.sort((a, b) => a.path.localeCompare(b.path)),
    };
  }

  before(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-index-folders-"));
    await mkdir(at("surfaces", "enriques"), { recursive: true });
    await mkdir(at("curves"));
    await writeFile(at("index.md"), "# Contents\n");
    await writeFile(at("surfaces", "enriques", "halphen.md"), "# Pencils of sextics\n");
    await writeFile(at("curves", "cusps.md"), "# Cusps\n");
    booted = await bootFsal(root);
    await booted.indexed();
  });

  after(async function () {
    await booted.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("holds the children of a folder and of each folder below it", async function () {
    const folders = await booted.service.invoke("workspace-index", {
      command: "read-folders",
      payload: at("surfaces"),
    });
    assert.deepEqual(
      new Map(folders.map(({ folder, children }) => [folder, children.map(({ path: p }) => p)])),
      new Map([
        [at("surfaces"), [at("surfaces", "enriques")]],
        [at("surfaces", "enriques"), [at("surfaces", "enriques", "halphen.md")]],
      ]),
    );
  });

  it("gives the row of a file without the links and the references of its text", async function () {
    const [halphen] = await booted.service.invoke("workspace-index", {
      command: "read-directory",
      payload: at("surfaces", "enriques"),
    });
    assert.equal(halphen.type === "file" ? halphen.firstHeading : undefined, "Pencils of sextics");
    assert.deepEqual(
      ["links", "fileLinks", "references", "parsedWith"].filter((field) => field in halphen),
      [],
    );
  });

  it("finds a file by its heading, and gives each folder on the way to it", async function () {
    const { matches, descriptors } = await find("sextics", false);
    assert.deepEqual(matches, [at("surfaces", "enriques", "halphen.md")]);
    assert.deepEqual(
      descriptors.map((descriptor) => descriptor.path),
      [root, at("surfaces"), at("surfaces", "enriques"), at("surfaces", "enriques", "halphen.md")],
    );
  });

  it("finds a folder by its name with what it holds, and a search of files gives its files", async function () {
    assert.deepEqual((await find("curves", false)).matches, [
      at("curves"),
      at("curves", "cusps.md"),
    ]);
    assert.deepEqual((await find("curves", true)).matches, [at("curves", "cusps.md")]);
    assert.deepEqual((await find("enriques sextics", true)).matches, [
      at("surfaces", "enriques", "halphen.md"),
    ]);
  });

  it("does not find each path by a word of the folders above the workspace", async function () {
    assert.deepEqual((await find("zettlr-index-folders", false)).matches, [root]);
  });

  it("gives the matches that it finds while the workspace is indexed, and all of them at the end", async function () {
    const other = await mkdtemp(path.join(tmpdir(), "zettlr-index-early-"));
    await mkdir(path.join(other, "quartics"));
    const files = ["fermat.md", "kummer.md"].map((name) => path.join(other, "quartics", name));
    for (const file of files) {
      await writeFile(file, "# A surface\n");
    }
    const early = await bootFsal(other);
    try {
      const parts: PathMatches[] = [];
      const found = await early.service.invoke(
        "workspace-index",
        { command: "find-paths", payload: { query: "surface", filesOnly: true } },
        undefined,
        (part) => {
          parts.push(part);
        },
      );
      assert.deepEqual(found.matches.sort(), files);
      assert.deepEqual([...new Set(parts.flatMap((part) => part.matches))].sort(), files);
    } finally {
      await early.shutdown();
      await rm(other, { recursive: true, force: true });
    }
  });

  it("finds each file for the file picker without words", async function () {
    assert.deepEqual(
      (await find("", true)).matches,
      [at("curves", "cusps.md"), at("index.md"), at("surfaces", "enriques", "halphen.md")].sort(),
    );
  });

  it("names the folder of a file that comes, changes or goes, and tells of the listing only when it differs", async function () {
    this.timeout(40_000);
    await untilWatching(booted, root);
    const folders: string[] = [];
    const added: string[] = [];
    const removed: string[] = [];
    booted.service.on("folders-changed", (changed) => folders.push(...changed));
    booted.service.on("listing-changed", (change) => {
      added.push(...change.added);
      removed.push(...change.removed);
    });
    const until = async (holds: () => boolean, what: string): Promise<void> => {
      const deadline = Date.now() + 10_000;
      while (!holds()) {
        assert.ok(Date.now() < deadline, what);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };

    const nodes = at("curves", "nodes.md");
    await writeFile(nodes, "# Nodes\n");
    await until(() => added.includes(nodes), "the listing has the new file");
    assert.ok(folders.includes(at("curves")));

    folders.length = 0;
    added.length = 0;
    await writeFile(nodes, "# Nodes and tacnodes\n");
    await until(() => folders.includes(at("curves")), "the folder of the changed file is named");
    assert.ok(!added.includes(nodes) && !removed.includes(nodes));
    assert.ok(!folders.includes(at("surfaces")));

    folders.length = 0;
    await rm(nodes);
    await until(() => removed.includes(nodes), "the listing lost the file");
    assert.ok(folders.includes(at("curves")));
  });
});
