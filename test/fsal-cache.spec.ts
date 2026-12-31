import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import LogProvider from "source/app/service-providers/log";
import { derivedStateFile } from "source/app/util/derived-state-database";
import type { OtherFileDescriptor } from "source/types/common/fsal";
import FSALCache from "source/workspace-service/workspace-index/descriptor-cache";
import { allowWrites, refuseWrites } from "./database-lock";

function descriptor(filePath: string, modtime = 1): OtherFileDescriptor {
  return {
    path: filePath,
    name: path.basename(filePath),
    dir: path.dirname(filePath),
    ext: path.extname(filePath),
    size: 1,
    modtime,
    creationtime: 1,
    type: "other",
  };
}

describe("the stored file descriptors", function () {
  const image = descriptor("/notes/image.png");
  const paper = descriptor("/notes/paper.pdf");
  let profile: string;

  beforeEach(async function () {
    profile = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-"));
  });

  afterEach(async function () {
    await rm(profile, { recursive: true });
  });

  /** One run of the application with the profile. */
  function run(use: (cache: FSALCache) => void): void {
    const cache = new FSALCache(new LogProvider(), profile);
    use(cache);
    cache.shutdown();
  }

  it("come back after a restart, with the last value of each file", function () {
    run((cache) => {
      cache.set(image.path, image);
      cache.set(image.path, descriptor(image.path, 2));
    });
    run((cache) => {
      assert.deepEqual(cache.get(image.path), descriptor(image.path, 2));
    });
  });

  it("leave with the first run that does not use them", function () {
    run((cache) => {
      cache.set(image.path, image);
      cache.set(paper.path, paper);
    });
    run((cache) => {
      cache.get(image.path);
    });
    run((cache) => {
      assert.deepEqual(cache.get(image.path), image);
      assert.equal(cache.get(paper.path), undefined);
    });
  });

  it("are gone after a removal and after the cache is cleared", function () {
    run((cache) => {
      cache.set(image.path, image);
      cache.set(paper.path, paper);
      cache.del(image.path);
      assert.equal(cache.has(image.path), false);
      assert.equal(cache.has(paper.path), true);
      cache.clearCache();
      assert.equal(cache.has(paper.path), false);
    });
    run((cache) => {
      assert.equal(cache.has(image.path), false);
      assert.equal(cache.has(paper.path), false);
    });
  });

  it("stay in memory while the database takes no write", function () {
    run((cache) => {
      cache.set(image.path, image);
      refuseWrites(derivedStateFile(profile));
      cache.set(paper.path, paper);
      assert.deepEqual(cache.get(paper.path), paper);
      allowWrites(derivedStateFile(profile));
    });
    run((cache) => {
      assert.deepEqual(cache.get(image.path), image);
    });
  });

  it("replace the files in which earlier versions kept them", async function () {
    await mkdir(path.join(profile, "fsal", "cache"), { recursive: true });
    await writeFile(path.join(profile, "fsal", "cache", "12"), "[]");
    run((cache) => {
      cache.set(image.path, image);
    });
    assert.equal(existsSync(path.join(profile, "fsal")), false);
  });
});
