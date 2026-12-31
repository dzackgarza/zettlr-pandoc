import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { TikzFigures } from "@dzack/tikz-render/figure-owner";
import type { TikzRenderConfig } from "@dzack/tikz-render/tikz-render";
import { strict as assert } from "assert";
import { once } from "events";
import { existsSync } from "fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import PQueue from "p-queue";
import path from "path";
import { enqueueProcess, PROCESS_PRIORITY } from "source/workspace-service/process-queue";
import { setTimeout as sleep } from "timers/promises";

/**
 * The external processes only are stood in for: this pandoc writes the record
 * of the filter for the file that the figure names, and draws its text. A
 * figure whose file says "hold" waits until the file `release` exists.
 */
const PANDOC = `#!${process.execPath}
if (process.argv[2] === "--version") process.exit(0);
const fs = require("node:fs");
const name = /figure-[a-z]+/.exec(fs.readFileSync(0, "utf8"))[0];
const input = process.env.INPUTS + "/" + name;
const log = (word) => fs.appendFileSync(process.env.LOG, word + " " + name + "\\n");
log("start");
const text = fs.readFileSync(input, "utf8");
const sha1 = require("node:crypto").createHash("sha1").update(text).digest("hex");
fs.writeFileSync(process.env.TIKZ_INPUT_LOOKUPS_FILE,
  JSON.stringify({lookup: "read", path: input, sha1}) + "\\n");
const finish = () => {
  if (text === "hold" && !fs.existsSync(process.env.INPUTS + "/release")) {
    setTimeout(finish, 10);
    return;
  }
  log("end");
  if (text === "broken") console.error("[tikzcd-figure-error] 1|bad label|broken");
  else console.log("<p><svg><text>" + text + "</text></svg></p>");
};
finish();
`;

describe("The owner of the TikZ figures", function () {
  let root: string;
  let config: TikzRenderConfig;
  let invalidated: string[][];
  let changes: EventTarget;
  let figures: TikzFigures;

  function owner(): TikzFigures {
    const queue = new PQueue({ concurrency: 1 });
    return new TikzFigures({
      config: async () => config,
      enqueue: (run, options) => enqueueProcess(queue, run, options),
      invalidated: (keys) => {
        invalidated.push(keys);
        changes.dispatchEvent(new Event("change"));
      },
      report: (error) => {
        throw error;
      },
    });
  }

  function figure(name: string): TikzRenderRequest {
    return {
      source: `\\input{figure-${name}}`,
      kind: "raw",
      language: "tikz",
      docPath: path.join(root, "main.md"),
    };
  }

  async function input(name: string, text: string): Promise<void> {
    await writeFile(path.join(root, `figure-${name}`), text);
  }

  async function runs(): Promise<string[]> {
    const log = path.join(root, "log");
    if (!existsSync(log)) return [];
    return (await readFile(log, "utf8")).split("\n").filter((line) => line !== "");
  }

  async function started(name: string): Promise<void> {
    while (!(await runs()).includes(`start figure-${name}`)) {
      await sleep(10);
    }
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "tikz-owner-"));
    const bin = path.join(root, "bin");
    const templates = path.join(root, "data", "templates");
    await mkdir(bin);
    await mkdir(templates, { recursive: true });
    await mkdir(path.join(root, "data", "filters"));
    await writeFile(path.join(root, "data", "filters", "tikzcd.lua"), "return {}\n");
    await writeFile(path.join(templates, "standalone-tikz.tex"), "\\documentclass{standalone}\n");
    for (const tool of ["pandoc", "pdflatex", "pdf2svg"]) {
      await writeFile(path.join(bin, tool), PANDOC, { mode: 0o755 });
    }
    config = {
      tikzAssetDir: path.join(root, "data"),
      templatePath: path.join(templates, "standalone-tikz.tex"),
      cacheDir: path.join(root, "cache"),
      timeoutMs: 20_000,
      env: { ...process.env, PATH: bin, INPUTS: root, LOG: path.join(root, "log") },
    };
    invalidated = [];
    changes = new EventTarget();
    figures = owner();
  });

  afterEach(async function () {
    await figures.close();
    await rm(root, { recursive: true, force: true });
  });

  it("compiles one time for every request of one figure", async function () {
    await input("a", "drawn");
    const [seen, linted, again] = await Promise.all([
      figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible }),
      figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace }),
      figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible }),
    ]);
    assert.ok(seen.result.ok && seen.result.svg.includes("drawn"));
    assert.deepEqual(linted, { ok: true });
    assert.deepEqual(again, seen);
    assert.deepEqual(
      await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible }),
      seen,
    );
    assert.equal(
      await readFile(seen.result.svgPath, "utf8"),
      `<?xml version="1.0" encoding="UTF-8"?>\n${seen.result.svg}\n`,
    );
    assert.deepEqual(await runs(), ["start figure-a", "end figure-a"]);

    const later = owner();
    try {
      assert.deepEqual(
        await later.figure(figure("a"), { priority: PROCESS_PRIORITY.visible }),
        seen,
      );
      assert.equal((await runs()).length, 2, "the next owner reads the stored figure");
    } finally {
      await later.close();
    }
  });

  it("does not compile a figure that nobody waits for any longer", async function () {
    await input("a", "hold");
    await input("b", "drawn");
    const first = figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible });
    await started("a");
    const left = new AbortController();
    const waiting = figures.check(figure("b"), {
      priority: PROCESS_PRIORITY.workspace,
      signal: left.signal,
    });
    const reason = new Error("The document changed");
    left.abort(reason);
    await assert.rejects(waiting, reason);
    await writeFile(path.join(root, "release"), "");
    assert.ok((await first).result.ok);
    await figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace });
    assert.deepEqual(await runs(), ["start figure-a", "end figure-a"]);
  });

  it("stops the compile when its last caller leaves, and not before", async function () {
    await input("a", "hold");
    await input("b", "drawn");
    const [one, two] = [new AbortController(), new AbortController()];
    const first = figures.figure(figure("a"), {
      priority: PROCESS_PRIORITY.visible,
      signal: one.signal,
    });
    await started("a");
    const second = figures.check(figure("a"), {
      priority: PROCESS_PRIORITY.workspace,
      signal: two.signal,
    });
    const reason = new Error("Closed");
    one.abort(reason);
    await assert.rejects(first, reason);
    const next = figures.figure(figure("b"), { priority: PROCESS_PRIORITY.visible });
    await sleep(100);
    assert.deepEqual(await runs(), ["start figure-a"], "the lint still waits for the figure");
    two.abort(reason);
    await assert.rejects(second, reason);
    assert.ok((await next).result.ok);
    assert.deepEqual(await runs(), ["start figure-a", "start figure-b", "end figure-b"]);

    await writeFile(path.join(root, "release"), "");
    assert.ok(
      (await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible })).result.ok,
    );
  });

  it("compiles a figure that somebody sees before the figures of the lint", async function () {
    await input("a", "hold");
    for (const name of ["b", "c", "d"]) await input(name, "drawn");
    const running = figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace });
    await started("a");
    const others = [
      figures.check(figure("b"), { priority: PROCESS_PRIORITY.workspace }),
      figures.check(figure("c"), { priority: PROCESS_PRIORITY.workspace }),
      figures.figure(figure("d"), { priority: PROCESS_PRIORITY.visible }),
      // A view asks for a figure that the lint already waits for.
      figures.figure(figure("c"), { priority: PROCESS_PRIORITY.visible }),
    ];
    await sleep(100);
    await writeFile(path.join(root, "release"), "");
    await Promise.all([running, ...others]);
    const starts = (await runs()).filter((line) => line.startsWith("start"));
    assert.equal(starts.at(-1), "start figure-b", `the lint figure is last: ${starts.join()}`);
    assert.equal(starts.length, 4);
  });

  it("answers from memory until an input file changes, also for a figure that fails", async function () {
    await input("a", "broken");
    const broken = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible });
    assert.ok(!broken.result.ok && broken.result.kind === "compile-error");
    assert.equal(broken.result.errors[0].message, "bad label");
    assert.deepEqual(
      await figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace }),
      broken.result,
    );
    assert.equal((await runs()).length, 2);

    let changed = once(changes, "change");
    await input("a", "repaired");
    await changed;
    assert.deepEqual(invalidated, [[broken.key]]);
    const repaired = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible });
    assert.ok(repaired.result.ok && repaired.result.svg.includes("repaired"));

    // An editor replaces the file by a rename.
    changed = once(changes, "change");
    await writeFile(path.join(root, "draft"), "replaced");
    await rename(path.join(root, "draft"), path.join(root, "figure-a"));
    await changed;
    const replaced = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible });
    assert.ok(replaced.result.ok && replaced.result.svg.includes("replaced"));
    assert.notEqual(replaced.result.svgPath, repaired.result.svgPath);
    assert.equal((await runs()).length, 6);
  });

  it("drops every figure when a file of the template changes", async function () {
    await input("a", "drawn");
    const before = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible });
    const hash = await figures.templateHash();
    const changed = once(changes, "change");
    await mkdir(path.join(root, "data", "styles"));
    await writeFile(path.join(root, "data", "styles", "own.sty"), "\\newcommand{\\own}{1}\n");
    await writeFile(config.templatePath, "\\documentclass{standalone}\n\\usepackage{own}\n");
    await changed;
    assert.deepEqual(invalidated, [[before.key]]);
    assert.notEqual(await figures.templateHash(), hash);
    const after = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible });
    assert.notEqual(after.key, before.key);
    assert.equal((await runs()).length, 4);
  });

  it("compiles again for a rebuild, one time, and tells the other views", async function () {
    await input("a", "drawn");
    const before = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible });
    const rebuild = { ...figure("a"), cachePolicy: "refresh" as const };
    const [one, two] = await Promise.all([
      figures.figure(rebuild, { priority: PROCESS_PRIORITY.visible }),
      figures.figure(figure("a"), { priority: PROCESS_PRIORITY.visible }),
    ]);
    assert.deepEqual(one, before);
    assert.deepEqual(two, before);
    assert.deepEqual(invalidated, [[before.key]]);
    assert.equal((await runs()).length, 4);
  });
});
