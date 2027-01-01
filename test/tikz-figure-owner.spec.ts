import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { TikzFigures } from "@dzack/tikz-render/figure-owner";
import type { TikzRenderConfig } from "@dzack/tikz-render/tikz-render";
import { strict as assert } from "assert";
import { once } from "events";
import { existsSync } from "fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { PROCESS_PRIORITY, ProcessQueue } from "source/workspace-service/process-queue";
import { setTimeout as sleep } from "timers/promises";

/**
 * The external processes only are stood in for: this pandoc writes the record
 * of the filter for the file that the figure names, and draws its text. A
 * figure whose file says "hold" waits until the file `release` exists.
 * As the TeX with the template it logs "load", the first digits of the hash of
 * the template and its process, says that the template is loaded when the file
 * `hold-load` does not exist, and ends with its input. A figure that gets the
 * folder of such a TeX logs "take" and the template for "start".
 */
const PANDOC = `#!${process.execPath}
if (process.argv[2] === "--version") process.exit(0);
const fs = require("node:fs");
const folder = process.env.TIKZ_TEX_FOLDER;
const template = process.env.TIKZ_RENDER_CONTEXT_HASH.slice(0, 7);
if (process.env.TIKZ_TEX_SERVE === "1") {
  fs.appendFileSync(process.env.LOG, ["load", template, process.pid].join(" ") + "\\n");
  while (fs.existsSync(process.env.INPUTS + "/hold-load")) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  }
  fs.writeFileSync(folder + "/template", template);
  fs.writeSync(2, "[tikzcd-template-loaded]\\n");
  fs.readFileSync(0);
  process.exit(0);
}
const name = /figure-[a-z]+/.exec(fs.readFileSync(0, "utf8"))[0];
const input = process.env.INPUTS + "/" + name;
const log = (word) => fs.appendFileSync(process.env.LOG, word + " " + name + "\\n");
log(folder === "" ? "start" : "take " + fs.readFileSync(folder + "/template", "utf8"));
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
    const queue = new ProcessQueue({ author: 1, workspace: 1 });
    return new TikzFigures({
      config: async () => config,
      enqueue: (run, options) => queue.enqueue(run, options),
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

  async function lines(): Promise<string[]> {
    const log = path.join(root, "log");
    if (!existsSync(log)) return [];
    return (await readFile(log, "utf8")).split("\n").filter((line) => line !== "");
  }

  /** The figure jobs, without the templates that they use. */
  async function runs(): Promise<string[]> {
    return (await lines())
      .filter((line) => !line.startsWith("load"))
      .map((line) => line.replace(/^take \w+/, "start"));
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
    for (const tool of ["pandoc", "lualatex", "pdf2svg"]) {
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
      figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown }),
      figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace }),
      figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown }),
    ]);
    assert.ok(seen.result.ok && seen.result.svg.includes("drawn"));
    assert.deepEqual(linted.result, { ok: true });
    assert.deepEqual(again, seen);
    assert.deepEqual(await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown }), seen);
    assert.equal(
      await readFile(seen.result.svgPath, "utf8"),
      `<?xml version="1.0" encoding="UTF-8"?>\n${seen.result.svg}\n`,
    );
    assert.deepEqual(await runs(), ["start figure-a", "end figure-a"]);

    const later = owner();
    try {
      assert.deepEqual(await later.figure(figure("a"), { priority: PROCESS_PRIORITY.shown }), seen);
      assert.equal((await runs()).length, 2, "the next owner reads the stored figure");
    } finally {
      await later.close();
    }
  });

  it("does not compile a figure that nobody waits for any longer", async function () {
    await input("a", "hold");
    await input("b", "drawn");
    const first = figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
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

  it("keeps the answer of a running compile whose view went away", async function () {
    await input("a", "hold");
    const left = new AbortController();
    const seen = figures.figure(figure("a"), {
      priority: PROCESS_PRIORITY.shown,
      signal: left.signal,
    });
    await started("a");
    const reason = new Error("Scrolled away");
    left.abort(reason);
    await assert.rejects(seen, reason);
    const back = figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    await writeFile(path.join(root, "release"), "");
    assert.ok((await back).result.ok);
    assert.deepEqual(await runs(), ["start figure-a", "end figure-a"]);
  });

  it("stops the compile that runs for a document that closed", async function () {
    await input("a", "hold");
    const left = new AbortController();
    const linted = figures.check(figure("a"), {
      priority: PROCESS_PRIORITY.workspace,
      signal: left.signal,
    });
    await started("a");
    figures.documentGone(path.join(root, "main.md"));
    const reason = new Error("The document left the workspace.");
    left.abort(reason);
    await assert.rejects(linted, reason);
    await input("b", "drawn");
    // The one place of the workspace is free again, and "a" was never released.
    assert.ok(
      (await figures.check(figure("b"), { priority: PROCESS_PRIORITY.workspace })).result.ok,
    );
    assert.deepEqual(await runs(), ["start figure-a", "start figure-b", "end figure-b"]);
  });

  it("stops the compile of a text that the author replaced, unless somebody else wants it", async function () {
    await input("a", "hold");
    const left = new AbortController();
    const older = figures.figure(figure("a"), {
      priority: PROCESS_PRIORITY.shown,
      signal: left.signal,
    });
    await started("a");
    const reason = new Error("The author typed");
    left.abort(reason);
    await assert.rejects(older, reason);
    await figures.replaced(figure("a"));
    await input("b", "hold");
    const linted = figures.check(figure("b"), { priority: PROCESS_PRIORITY.edited });
    // The one place is free again, and "a" was never released.
    await started("b");
    await figures.replaced(figure("b"));
    await writeFile(path.join(root, "release"), "");
    assert.ok((await linted).result.ok);
    assert.deepEqual(await runs(), ["start figure-a", "start figure-b", "end figure-b"]);
  });

  it("compiles again when a crash of the machine left a stored figure incomplete", async function () {
    await input("a", "drawn");
    const before = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    assert.ok(before.result.ok);
    await figures.close();
    const stored = path.join(config.cacheDir, `render-${before.key}.json`);
    const whole = await readFile(stored, "utf8");
    for (const part of ["", whole.slice(0, whole.length / 2)]) {
      await writeFile(stored, part);
      await writeFile(before.result.svgPath, "");
      const later = owner();
      try {
        const again = await later.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
        assert.deepEqual(again, before);
        assert.equal(await readFile(stored, "utf8"), whole);
        assert.ok((await readFile(before.result.svgPath, "utf8")).includes("drawn"));
      } finally {
        await later.close();
      }
    }
    assert.equal((await runs()).length, 6);
  });

  it("goes on with a compile whose document is still open in another view", async function () {
    await input("a", "hold");
    const seen = figures.figure(
      { ...figure("a"), docPath: path.join(root, "other.md") },
      { priority: PROCESS_PRIORITY.shown },
    );
    const linted = figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace });
    await started("a");
    figures.documentGone(path.join(root, "main.md"));
    await writeFile(path.join(root, "release"), "");
    assert.ok((await seen).result.ok && (await linted).result.ok);
    assert.deepEqual(await runs(), ["start figure-a", "end figure-a"]);
  });

  describe("the template", function () {
    const shown = { priority: PROCESS_PRIORITY.shown };

    async function loads(): Promise<Array<{ template: string; pid: number }>> {
      return (await lines())
        .map((line) => line.split(" "))
        .filter(([word]) => word === "load")
        .map(([, template, pid]) => ({ template, pid: Number(pid) }));
    }

    async function loaded(count: number): Promise<{ template: string; pid: number }> {
      for (;;) {
        const all = await loads();
        if (all.length >= count) {
          return all[count - 1];
        }
        await sleep(10);
      }
    }

    async function gone(pid: number): Promise<void> {
      for (;;) {
        try {
          process.kill(pid, 0);
        } catch {
          return;
        }
        await sleep(10);
      }
    }

    it("is read one time for all figures that wait, and ends with the last one", async function () {
      for (const name of ["a", "b", "c"]) await input(name, "drawn");
      const drawn = await Promise.all([
        figures.figure(figure("a"), shown),
        figures.check(figure("b"), { priority: PROCESS_PRIORITY.edited }),
        figures.check(figure("c"), { priority: PROCESS_PRIORITY.workspace }),
      ]);
      assert.ok(drawn.every(({ result }) => result.ok));
      const { template, pid } = await loaded(1);
      await gone(pid);
      assert.deepEqual((await lines()).filter((line) => !line.startsWith("end")).sort(), [
        `load ${template} ${pid}`,
        ...["a", "b", "c"].map((x) => `take ${template} figure-${x}`),
      ]);
    });

    it("stays loaded for each text of the figure that the author edits", async function () {
      await input("a", "drawn");
      await input("b", "drawn");
      await figures.editing(figure("a"));
      const { template } = await loaded(1);
      assert.ok((await figures.figure(figure("a"), shown)).result.ok);
      await figures.editing(figure("b"));
      assert.ok((await figures.figure(figure("b"), shown)).result.ok);
      assert.deepEqual((await lines()).slice(1), [
        `take ${template} figure-a`,
        "end figure-a",
        `take ${template} figure-b`,
        "end figure-b",
      ]);
    });

    it("is read again after its TeX was lost, and for a rebuild", async function () {
      await input("a", "drawn");
      await input("b", "drawn");
      await figures.editing(figure("a"));
      const first = await loaded(1);
      assert.ok((await figures.figure(figure("a"), shown)).result.ok);
      process.kill(first.pid);
      await gone(first.pid);
      while ((await loads()).length < 2) {
        await figures.editing(figure("b"));
        await sleep(10);
      }
      assert.ok((await figures.figure(figure("b"), shown)).result.ok);
      assert.ok((await lines()).includes(`take ${first.template} figure-b`));
      const rebuilt = { ...figure("b"), cachePolicy: "refresh" as const };
      assert.ok((await figures.figure(rebuilt, shown)).result.ok);
      assert.deepEqual((await lines()).slice(-2), ["start figure-b", "end figure-b"]);
    });

    it("is kept for the newer text when the author types on", async function () {
      await input("a", "drawn");
      await input("b", "drawn");
      await writeFile(path.join(root, "hold-load"), "");
      await figures.editing(figure("a"));
      const { template } = await loaded(1);
      const left = new AbortController();
      const older = figures.figure(figure("a"), { ...shown, signal: left.signal });
      const reason = new Error("The author typed");
      setTimeout(() => left.abort(reason), 50);
      await assert.rejects(older, reason);
      await figures.replaced(figure("a"));
      await figures.editing(figure("b"));
      const newer = figures.figure(figure("b"), shown);
      await rm(path.join(root, "hold-load"));
      assert.ok((await newer).result.ok);
      const all = await lines();
      assert.ok(all.includes(`take ${template} figure-b`), all.join("\n"));
      assert.ok(!all.some((line) => line.endsWith("figure-a")), all.join("\n"));
    });

    it("is read again when a file of it changed", async function () {
      await input("a", "drawn");
      await figures.editing(figure("a"));
      const old = await loaded(1);
      await writeFile(config.templatePath, "\\documentclass[12pt]{standalone}\n");
      const next = await loaded(2);
      assert.notEqual(next.template, old.template);
      await gone(old.pid);
      assert.ok((await figures.figure(figure("a"), shown)).result.ok);
      assert.ok((await lines()).includes(`take ${next.template} figure-a`));
    });

    it("ends when the author leaves the figure", async function () {
      await figures.editing(figure("a"));
      const first = await loaded(1);
      figures.editingEnded(path.join(root, "main.md"));
      await gone(first.pid);
      await figures.editing(figure("a"));
      const second = await loaded(2);
      figures.documentGone(path.join(root, "main.md"));
      await gone(second.pid);
      await figures.editing(figure("a"));
      const third = await loaded(3);
      await figures.close();
      await gone(third.pid);
    });
  });

  it("compiles a figure that somebody sees while the lint has all of its places", async function () {
    await input("a", "hold");
    for (const name of ["b", "c", "d"]) await input(name, "drawn");
    const running = figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace });
    await started("a");
    const last = figures.check(figure("b"), { priority: PROCESS_PRIORITY.workspace });
    const waiting = figures.check(figure("c"), { priority: PROCESS_PRIORITY.workspace });
    await Promise.all([
      figures.figure(figure("d"), { priority: PROCESS_PRIORITY.shown }),
      // A view asks for a figure that the lint already waits for.
      figures.figure(figure("c"), { priority: PROCESS_PRIORITY.shown }),
    ]);
    const starts = async () => (await runs()).filter((line) => line.startsWith("start"));
    assert.deepEqual((await starts()).sort(), [
      "start figure-a",
      "start figure-c",
      "start figure-d",
    ]);
    await writeFile(path.join(root, "release"), "");
    await Promise.all([running, waiting, last]);
    assert.equal((await starts()).length, 4);
  });

  it("compiles the figure on the screen before the other figures of the open documents", async function () {
    await input("a", "hold");
    for (const name of ["b", "c", "d"]) await input(name, "drawn");
    const running = figures.check(figure("a"), { priority: PROCESS_PRIORITY.edited });
    await started("a");
    const ofLint = ["b", "c"].map((name) =>
      figures.check(figure(name), { priority: PROCESS_PRIORITY.edited }),
    );
    const onScreen = figures.figure(figure("d"), { priority: PROCESS_PRIORITY.shown });
    await writeFile(path.join(root, "release"), "");
    await Promise.all([running, onScreen, ...ofLint]);
    const starts = (await runs()).filter((line) => line.startsWith("start"));
    assert.deepEqual(starts.slice(0, 2), ["start figure-a", "start figure-d"]);
  });

  it("answers from memory until an input file changes, also for a figure that fails", async function () {
    await input("a", "broken");
    const broken = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    assert.ok(!broken.result.ok && broken.result.kind === "compile-error");
    assert.equal(broken.result.errors[0].message, "bad label");
    assert.deepEqual(
      (await figures.check(figure("a"), { priority: PROCESS_PRIORITY.workspace })).result,
      broken.result,
    );
    assert.equal((await runs()).length, 2);

    let changed = once(changes, "change");
    await input("a", "repaired");
    await changed;
    assert.deepEqual(invalidated, [[broken.key]]);
    const repaired = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    assert.ok(repaired.result.ok && repaired.result.svg.includes("repaired"));

    // An editor replaces the file by a rename.
    changed = once(changes, "change");
    await writeFile(path.join(root, "draft"), "replaced");
    await rename(path.join(root, "draft"), path.join(root, "figure-a"));
    await changed;
    const replaced = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    assert.ok(replaced.result.ok && replaced.result.svg.includes("replaced"));
    assert.notEqual(replaced.result.svgPath, repaired.result.svgPath);
    assert.equal((await runs()).length, 6);
  });

  it("drops every figure when a file of the template changes", async function () {
    await input("a", "drawn");
    const before = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    const hash = await figures.contextHash();
    const changed = once(changes, "change");
    await mkdir(path.join(root, "data", "styles"));
    await writeFile(path.join(root, "data", "styles", "own.sty"), "\\newcommand{\\own}{1}\n");
    await writeFile(config.templatePath, "\\documentclass{standalone}\n\\usepackage{own}\n");
    await changed;
    assert.deepEqual(invalidated, [[before.key]]);
    assert.notEqual(await figures.contextHash(), hash);
    const after = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    assert.notEqual(after.key, before.key);
    assert.equal((await runs()).length, 4);
  });

  it("compiles again for a rebuild, one time, and tells the other views", async function () {
    await input("a", "drawn");
    const before = await figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown });
    const rebuild = { ...figure("a"), cachePolicy: "refresh" as const };
    const [one, two] = await Promise.all([
      figures.figure(rebuild, { priority: PROCESS_PRIORITY.shown }),
      figures.figure(figure("a"), { priority: PROCESS_PRIORITY.shown }),
    ]);
    assert.deepEqual(one, before);
    assert.deepEqual(two, before);
    assert.deepEqual(invalidated, [[before.key]]);
    assert.equal((await runs()).length, 4);
  });
});
