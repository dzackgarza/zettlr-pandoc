import { strict as assert } from "node:assert";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type InputLookup, renderTikz } from "@dzack/tikz-render/tikz-render";

describe("TikZ preview dependencies", () => {
  it("passes the filter record to the preview on errors, success and cache hits", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "tikz-records-"));
    try {
      const file = path.join(dir, "diagram.tikz");
      const calls = path.join(dir, "calls");
      const assets = path.resolve(__dirname, "../packages/tikz-render/test/fixtures/tikz-data");
      const config = {
        tikzAssetDir: assets,
        templatePath: path.join(assets, "templates/standalone-tikz.tex"),
        cacheDir: dir,
        timeoutMs: 5000,
        env: { ...process.env, PATH: dir, INPUT: file, CALLS: calls },
      };
      // Stand in for the external process only. The service owns parsing,
      // persisting, validating and delivering the filter's JSONL record.
      const filter = `#!${process.execPath}
if (process.argv[2] === "--version") process.exit(0);
const fs = require("node:fs");
const text = fs.readFileSync(process.env.INPUT, "utf8");
fs.appendFileSync(process.env.CALLS, text + "\\n");
const sha1 = require("node:crypto").createHash("sha1").update(text).digest("hex");
fs.writeFileSync(process.env.TIKZ_INPUT_LOOKUPS_FILE,
  JSON.stringify({lookup: "read", path: process.env.INPUT, sha1}) + "\\n");
if (text === "broken") console.error("[tikzcd-figure-error] 1|bad label|broken");
else console.log("<svg><text>" + text + "</text></svg>");
`;
      for (const tool of ["pandoc", "pdflatex", "pdf2svg"]) {
        await writeFile(path.join(dir, tool), filter, { mode: 0o755 });
      }
      const records: Array<readonly InputLookup[]> = [];
      const render = () =>
        renderTikz(
          {
            docPath: path.join(dir, "main.md"),
            source: "\\input{diagram.tikz}",
            kind: "raw",
            language: "tikz",
          },
          config,
          "preview",
          (lookups) => records.push(lookups),
        );
      await writeFile(file, "broken");
      const failure = await render();
      assert.ok(!failure.ok && failure.kind === "compile-error");
      assert.equal(records[0][0].path, file);
      await writeFile(file, "fixed");
      const good = await render();
      assert.ok(good.ok && good.svg.includes("fixed"));
      assert.notDeepEqual(records[0], records[1]);
      assert.deepEqual(await render(), good);
      assert.deepEqual(records[2], records[1]);
      await writeFile(file, "updated");
      const updated = await render();
      assert.ok(updated.ok && updated.svg.includes("updated"));
      assert.equal(await readFile(calls, "utf8"), "broken\nfixed\nupdated\n");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
