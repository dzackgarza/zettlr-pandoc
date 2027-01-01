/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        What "Go to file" offers for the letters typed so far
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     The box of "Go to file" asks the workspace index for the
 *                  best files at each letter. The order is the one of Quick
 *                  Open in Visual Studio Code (#271).
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type { FileMatches } from "source/workspace-service/workspace-index/ipc-contract";
import { isDeepStrictEqual } from "util";
import { type BootedWorkspace, bootFsal } from "./fsal-seam";

const FILES = {
  "talks/k3-moduli/README.md": "# Moduli of K3 surfaces: the main results\n",
  "talks/k3-moduli/main.md": "# Moduli of K3 surfaces: the main results\n",
  "talks/k3-moduli/notes.md": "# Remarks on the domain of periods\n",
  "talks/curves/main.md": "# Curves\n",
  "maintenance/lists.md": "# A list\n",
  "letters/a.md": "# First letter\n",
  "letters/tabs.md": "# Tabs\n",
  "letters/our plan.md": "# Work\n",
  "letters/our second plan.md": "# More work\n",
  "algebra/verma.md": "---\ntitle: Highest weight modules\n---\n\n# Definitions\n",
};

describe('What "Go to file" offers', function () {
  let root: string;
  let booted: BootedWorkspace;

  async function offered(
    query: string,
    { recent = [] as string[], limit = 100 } = {},
  ): Promise<string[]> {
    const { files } = await booted.service.invoke("workspace-index", {
      command: "find-files",
      payload: { query, recent: recent.map((file) => path.join(root, file)), limit },
    });
    return files.map((file) => file.shownPath);
  }

  before(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-go-to-file-"));
    for (const [file, text] of Object.entries(FILES)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    }
    booted = await bootFsal(root);
    await booted.indexed();
  });

  after(async function () {
    await booted.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("puts the file with the typed name above another with the word in its title or its folder", async function () {
    const files = await offered("main");
    assert.deepEqual(files.slice(0, 2).sort(), ["talks/curves/main.md", "talks/k3-moduli/main.md"]);
    assert.ok(files.includes("talks/k3-moduli/README.md"), "the title still finds a document");
    assert.ok(files.includes("maintenance/lists.md"), "the folder still finds a document");
  });

  it("takes the words of a query apart: one of the name and one of the folder", async function () {
    assert.equal((await offered("main k3"))[0], "talks/k3-moduli/main.md");
    assert.equal((await offered("k3 main"))[0], "talks/k3-moduli/main.md");
  });

  it("finds a document by the title in its front matter", async function () {
    assert.deepEqual(await offered("highest weight"), ["algebra/verma.md"]);
  });

  it("offers the files opened last first, and first of all before a letter is typed", async function () {
    const recent = ["algebra/verma.md", "talks/curves/main.md", "talks/k3-moduli/main.md"];
    const all = await offered("", { recent });
    assert.deepEqual(all.slice(0, 3), recent);
    assert.deepEqual([...all].sort(), Object.keys(FILES).sort());
    assert.equal((await offered("main", { recent }))[0], "talks/curves/main.md");
  });

  it("puts the file whose name is typed in full above each file opened before", async function () {
    const recent = ["letters/tabs.md", "algebra/verma.md", "letters/our second plan.md"];
    for (const query of ["a.md", "a", "A.md"]) {
      assert.deepEqual(
        (await offered(query, { recent })).slice(0, 2),
        ["letters/a.md", "letters/tabs.md"],
        query,
      );
    }
    assert.equal((await offered("our plan", { recent }))[0], "letters/our plan.md");
    assert.equal((await offered("letters a", { recent }))[0], "letters/a.md");
  });

  it("says how many files match when it gives only the best of them", async function () {
    const { files, total } = await booted.service.invoke("workspace-index", {
      command: "find-files",
      payload: { query: "", recent: [], limit: 2 },
    });
    assert.deepEqual([files.length, total], [2, Object.keys(FILES).length]);

    const all = await offered("a", { limit: 100 });
    for (const shown of [1, 2, all.length - 1]) {
      assert.deepEqual(await offered("a", { limit: shown }), all.slice(0, shown));
    }
  });

  it("offers a file that was written after the first question, under its present title", async function () {
    assert.deepEqual(await offered("weyl"), []);
    const file = path.join(root, "algebra", "groups.md");
    await writeFile(file, "# Weyl groups\n");
    await booted.service.invoke("workspace-index", { command: "files-changed", payload: [file] });
    assert.deepEqual(await offered("weyl"), ["algebra/groups.md"]);
  });

  it("offers each file by its name before the text of any file is read (#332)", async function () {
    const other = await mkdtemp(path.join(tmpdir(), "zettlr-go-to-file-names-"));
    for (const [file, text] of Object.entries({
      "periods/main.md": "# The domain of periods\n",
      "periods/macros.tex": "\\newcommand{\\HH}{\\mathbb{H}}\n",
      "periods/picture.png": "",
      "lattice.md": "# Main lattices\n",
    })) {
      await mkdir(path.dirname(path.join(other, file)), { recursive: true });
      await writeFile(path.join(other, file), text);
    }
    const later = path.join(path.dirname(other), `${path.basename(other)}-later`);
    await mkdir(later);
    await writeFile(path.join(later, "torsor.md"), "# Torsors\n");
    const { index, config, service } = booted;
    const getDescriptorFor = index.getDescriptorFor.bind(index);
    let read = (): void => {};
    const mayRead = new Promise<void>((resolve) => {
      read = resolve;
    });
    index.getDescriptorFor = async (absPath, avoidDiskAccess) => {
      if (absPath.startsWith(other + path.sep)) {
        await mayRead;
      }
      return await getDescriptorFor(absPath, avoidDiskAccess);
    };
    interface Found {
      names: string[];
      total: number;
    }
    const inOther = ({ files, total }: FileMatches): Found => ({
      names: files
        .filter((file) => file.path.startsWith(other))
        .map((file) => file.shownPath)
        .sort(),
      total,
    });
    const ask = async (
      query: string,
      onPart: (found: Found, part: FileMatches) => void = () => {},
    ): Promise<Found> =>
      inOther(
        await service.invoke(
          "workspace-index",
          { command: "find-files", payload: { query, recent: [], limit: 100 } },
          undefined,
          (part) => {
            onPart(inOther(part), part);
          },
        ),
      );
    const all = ["lattice.md", "periods/macros.tex", "periods/main.md"];
    try {
      const totalBefore = (await ask("main")).total;
      config.addPath(other);
      while (!index.isReading()) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      let whole: Promise<Found> | undefined;
      await new Promise<void>((resolve) => {
        whole = ask("", ({ names }) => {
          if (names.length === all.length) {
            assert.deepEqual(names, all);
            resolve();
          }
        });
      });
      assert.ok(index.isReading(), "the names come before the texts");

      // The names of a folder that is opened now do not wait for these texts.
      config.addPath(later);
      await new Promise<void>((resolve) => {
        void ask("torsor", ({ names }) => {
          if (names.length > 0) {
            assert.deepEqual(names, ["torsor.md"]);
            resolve();
          }
        });
      });
      assert.ok(index.isReading(), "the names come before the texts");

      // The name of one file and, once it is read, the title of another.
      // A file whose title is read keeps its place, and the part has the title.
      const parts: Found[] = [];
      const sent: FileMatches[] = [];
      const answer = await ask("main", (found, part) => {
        parts.push(found);
        sent.push(part);
        read();
      });
      assert.deepEqual(parts[0], {
        names: ["periods/main.md"],
        total: totalBefore + 1,
      });
      assert.ok(parts.every(({ total }) => total <= totalBefore + 2));
      assert.ok(
        sent.every((part, index) => index === 0 || !isDeepStrictEqual(part, sent[index - 1])),
        "no part repeats",
      );
      assert.deepEqual(answer, {
        names: ["lattice.md", "periods/main.md"],
        total: totalBefore + 2,
      });
      assert.deepEqual((await whole)?.names, [...all, "torsor.md"]);
    } finally {
      read();
      index.getDescriptorFor = getDescriptorFor;
      config.removePath(other);
      config.removePath(later);
      await rm(other, { recursive: true, force: true });
      await rm(later, { recursive: true, force: true });
    }
  });
});
