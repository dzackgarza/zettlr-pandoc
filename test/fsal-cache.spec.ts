import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import FSALCache from "source/app/service-providers/fsal/fsal-cache";
import LogProvider from "source/app/service-providers/log";

describe("FSAL cache clearing", function () {
  let profile: string;
  let directory: string;
  let cache: FSALCache;

  beforeEach(async function () {
    profile = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-"));
    directory = path.join(profile, "fsal", "cache");
    cache = new FSALCache(new LogProvider(), directory);
  });

  afterEach(async function () {
    await rm(profile, { recursive: true });
  });

  it("succeeds on first start before any cache files exist", async function () {
    await cache.clearCache();
    assert.deepEqual(await readdir(profile), []);
  });

  it("removes existing shards", async function () {
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, "aa"), "[]");
    await cache.clearCache();
    assert.deepEqual(await readdir(directory), []);
  });

  it("reports a file blocking the cache directory", async function () {
    await writeFile(path.join(profile, "fsal"), "");
    await assert.rejects(cache.clearCache(), { code: "ENOTDIR" });
  });
});
