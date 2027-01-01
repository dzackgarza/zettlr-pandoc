/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the LaTeX files that no list shows
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     With the file types of the configuration template the file
 *                  manager lists no LaTeX file. A rename of a label reaches
 *                  the references there all the same.
 *
 * END HEADER
 */

import { strict as assert } from "assert";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { setTimeout as sleep } from "timers/promises";
import { type BootedWorkspace, bootFilteredFsal, untilWatching } from "./fsal-seam";

const FILES: Record<string, string> = {
  "note.md": "::: {.theorem #thm:main}\nIt holds.\n:::\n\nBy @thm:main.\n",
  "paper/main.tex": "By \\cref{thm:main}.\n",
  "paper/drafts/old.tex": "By \\cref{thm:main}.\n",
  ".build/output.tex": "By \\cref{thm:main}.\n",
};

describe("A LaTeX file that the file types hide from the lists", function () {
  let root: string;
  let booted: BootedWorkspace;

  /** What a rename of the label inserts in each file that it changes. */
  async function renamed(): Promise<Record<string, string[]>> {
    const preview = await booted.rename.preview("thm:main", "thm:first");
    assert.ok(preview.status === "ok", JSON.stringify(preview));
    const edit = await booted.service.invoke("workspace-references", {
      command: "take-rename",
      payload: { id: preview.id },
    });
    assert.ok(edit !== null);
    const inserts: Record<string, string[]> = {};
    for (const { documentPath, insert } of edit.edits) {
      const name = path.relative(root, documentPath);
      inserts[name] = [...(inserts[name] ?? []), insert];
    }
    return inserts;
  }

  /** Waits until these are the files that use the label. */
  async function until(expected: string[]): Promise<void> {
    const deadline = Date.now() + 20_000;
    let found: string[] = [];
    while (Date.now() < deadline) {
      const uses = booted.references.occurrencesOf("thm:main");
      found = [...new Set(uses.map((use) => path.relative(root, use.documentPath)))].sort();
      if (found.join() === expected.join()) {
        return;
      }
      await sleep(100);
    }
    assert.deepEqual(found, expected);
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-unlisted-latex-"));
    for (const [name, text] of Object.entries(FILES)) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), text);
    }
    booted = await bootFilteredFsal(root, (config) => {
      config.set("fileManager.ignoreRules", ["drafts/"]);
    });
    await booted.index.whenIndexed();
  });

  afterEach(async function () {
    await booted.shutdown();
    await rm(root, { recursive: true });
  });

  it("has its references renamed, unless an ignore rule or a dot folder hides it", async function () {
    assert.deepEqual(await renamed(), {
      "note.md": ["#thm:first", "@thm:first"],
      "paper/main.tex": ["thm:first"],
    });
    const { paths } = await booted.list(root);
    assert.ok(!paths.some((listed) => listed.endsWith(".tex")), paths.join("\n"));
  });

  it("is judged again when the ignore rules change", async function () {
    booted.config.set("fileManager.ignoreRules", []);
    await until(["note.md", "paper/drafts/old.tex", "paper/main.tex"]);
    booted.config.set("fileManager.ignoreRules", ["paper/"]);
    await until(["note.md"]);
  });

  it("is followed as it appears, changes and goes", async function () {
    await untilWatching(booted, root);
    const added = path.join(root, "paper/second.tex");
    await writeFile(added, "By \\Cref{thm:main}.\n");
    await until(["note.md", "paper/main.tex", "paper/second.tex"]);
    await writeFile(path.join(root, "paper/main.tex"), "Nothing here now.\n");
    await until(["note.md", "paper/second.tex"]);
    await rm(added);
    await until(["note.md"]);
  });
});
