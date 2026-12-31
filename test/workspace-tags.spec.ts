/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace tags tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests about the tags of the workspaces, against the
 *                  real index of real files.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { type BootedWorkspace, bootFsal, untilWatching } from "./fsal-seam";

describe("The tags of the workspaces", function () {
  let root: string;
  let booted: BootedWorkspace;

  const at = (name: string): string => path.join(root, name);

  before(async function () {
    root = await mkdtemp(path.join(tmpdir(), "workspace-tags-"));
    await writeFile(at("a.md"), "---\nkeywords: [common, rare]\n---\n");
    await writeFile(at("b.md"), "A #common one and a #Rare one.\n");
    await writeFile(at("c.md"), "A #common one.\n");
    await writeFile(at("d.md"), "A #common one.\n");
    await writeFile(at("e.md"), "None.\n");
    booted = await bootFsal(root);
  });

  after(async function () {
    await booted.shutdown();
    await rm(root, { recursive: true });
  });

  it("counts the documents of each tag", async function () {
    const tags = await booted.service.invoke("workspace-tags", { command: "tags" });
    assert.deepEqual(tags, [
      { name: "common", count: 4, idf: Math.log(6 / 4) },
      { name: "rare", count: 2, idf: Math.log(6 / 2) },
    ]);
  });

  it("puts the documents with the rarest shared tags first", async function () {
    const related = await booted.service.invoke("workspace-tags", {
      command: "related-documents",
      payload: { filePath: at("a.md") },
    });
    assert.deepEqual(related[0], { path: at("b.md"), tags: ["common", "rare"] });
    assert.deepEqual(
      new Set(related.slice(1).map((document) => document.path)),
      new Set([at("c.md"), at("d.md")]),
    );
  });

  it("follows a document whose tags change, and tells of no other change", async function () {
    this.timeout(30_000);
    await untilWatching(booted, root);
    const documentsWith = async (name: string): Promise<string[]> =>
      await booted.service.invoke("workspace-tags", { command: "documents", payload: { name } });

    let told = Promise.withResolvers<void>();
    let count = 0;
    const stop = booted.service.on("workspace-tags-changed", () => {
      count += 1;
      told.resolve();
    });
    await writeFile(at("e.md"), "Now a #new one.\n");
    await told.promise;
    assert.deepEqual(await documentsWith("new"), [at("e.md")]);

    const written = Promise.withResolvers<void>();
    const stopEvents = booted.service.on("fsal-events", (events) => {
      if (events.some((event) => "descriptor" in event && event.descriptor.path === at("e.md"))) {
        written.resolve();
      }
    });
    await writeFile(at("e.md"), "Now a #new one, with more text.\n");
    await written.promise;
    assert.equal(count, 1);

    told = Promise.withResolvers<void>();
    await rm(at("e.md"));
    await told.promise;
    assert.deepEqual(await documentsWith("new"), []);
    stop();
    stopEvents();
  });

  it("tells the windows of the colours that the author gives", async function () {
    const told = Promise.withResolvers<unknown>();
    const stop = booted.service.on("colored-tags-updated", told.resolve);
    const colored = [{ name: "common", color: "#1cb27e", desc: "Often" }];
    await booted.service.invoke("workspace-tags", {
      command: "set-colored-tags",
      payload: colored,
    });
    assert.deepEqual(await told.promise, colored);
    assert.deepEqual(
      await booted.service.invoke("workspace-tags", { command: "get-colored-tags" }),
      colored,
    );
    stop();
  });
});
