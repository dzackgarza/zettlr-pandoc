import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const MODULE = path.resolve("packages/external-process/src/start-application.ts");

describe("startApplication", function () {
  let dir: string;

  beforeEach(async function () {
    dir = await mkdtemp(path.join(tmpdir(), "start-application-"));
  });

  afterEach(async function () {
    await rm(dir, { recursive: true });
  });

  it("puts the null device in place of an open file of the caller", async function () {
    if (process.platform !== "linux") {
      this.skip();
    }
    const held = path.join(dir, "held");
    const listing = path.join(dir, "listing");
    await writeFile(held, "");
    // Node marks the descriptors that it finds at its start, so this caller
    // passes none on, as the main process of Electron does. What the start
    // puts at the number of an open file of the caller is the proof.
    const caller = spawnSync(
      "sh",
      [
        "-c",
        'exec 9<"$1"; shift; exec "$@"',
        "sh",
        held,
        process.execPath,
        "--import",
        "tsx",
        "--input-type=module",
        "--eval",
        `import { startApplication } from ${JSON.stringify(MODULE)};
         startApplication({
           command: "sh",
           args: ["-c", '{ readlink /proc/$$/fd/9 || echo none; } > "$1"', "sh", ${JSON.stringify(listing)}],
           detached: true,
         });`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(caller.status, 0, caller.stderr);
    while (!existsSync(listing) || (await readFile(listing, "utf8")) === "") {
      await delay(20);
    }
    assert.equal(await readFile(listing, "utf8"), "/dev/null\n");
  });
});
