import { strict as assert } from "assert";
import { ChildProcess, spawn, spawnSync } from "child_process";
import { randomBytes } from "crypto";
import { subscribe, unsubscribe } from "diagnostics_channel";
import { once } from "events";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "fs/promises";
import { tmpdir, userInfo } from "os";
import path from "path";
import { setTimeout as sleep } from "timers/promises";
import { TikzFigures } from "../src/figure-owner";
import type { TikzRenderResult } from "../src/tikz-render";
import {
  latexBaseFontSizePt,
  readTikzTemplateGraph,
  resolveTikzDataDir,
  resolveTikzTemplatePath,
  tikzTemplateCommands,
  tikzTemplateCompletions,
  tikzTemplateGraphHash,
} from "../src/tikz-render";
import { renderOnce } from "./render-once";

const TIKZ_ASSET_DIR = path.join(__dirname, "fixtures", "tikz-data");
const TIKZ_TEMPLATE = path.join(TIKZ_ASSET_DIR, "templates/standalone-tikz.tex");

const NO_DOC_PATH = "";

async function templateHash(template: string): Promise<string> {
  return tikzTemplateGraphHash(template, await readTikzTemplateGraph(template));
}

function pathOfTheRun(): string {
  const value = process.env.PATH;
  if (value === undefined) {
    throw new Error("The run has no PATH");
  }
  return value;
}

const TIME_LIMIT_MS = 30000;

const TIKZCD_OK = "\\begin{tikzcd}\nA \\arrow[r] & B\n\\end{tikzcd}";
const TIKZCD_BROKEN = "\\begin{tikzcd}\nA \\arrow[r] & B \\thisMacroDoesNotExist\n\\end{tikzcd}";

describe("TikZ TeX typography metadata", function () {
  it("reads the documentclass point size and defaults ordinary standalone documents to 10pt", function () {
    assert.strictEqual(latexBaseFontSizePt("\\documentclass{standalone}\n"), 10);
    assert.strictEqual(
      latexBaseFontSizePt("\\documentclass[tikz,border=2pt,11pt]{standalone}\n"),
      11,
    );
    assert.strictEqual(latexBaseFontSizePt("\\documentclass[12pt]{article}\n"), 12);
  });

  it("indexes macros from the owned template and its local package/input graph", async function () {
    const root = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-macros-"));
    try {
      const templates = path.join(root, "templates");
      const styles = path.join(root, "styles");
      await mkdir(path.join(styles, "macros"), { recursive: true });
      await mkdir(templates, { recursive: true });
      const template = path.join(templates, "standalone-tikz.tex");
      await writeFile(
        template,
        "\\documentclass{standalone}\n\\usepackage{owned}\n\\begin{document}\n<>\n\\end{document}\n",
      );
      await writeFile(
        path.join(styles, "owned.sty"),
        "\\newcommand{\\TemplateOnly}[1]{#1}\n\\input{macros/more}\n\\usepackage{graphicx}\n",
      );
      const nestedMacros = path.join(styles, "macros", "more.tex");
      await writeFile(
        nestedMacros,
        "\\providecommand\\NestedMacro{nested}\n\\def\\DefinedMacro#1{#1}\n",
      );

      const commands = await tikzTemplateCommands(template);
      assert.ok(commands.includes("\\TemplateOnly"));
      assert.ok(commands.includes("\\NestedMacro"));
      assert.ok(commands.includes("\\DefinedMacro"));
      assert.ok(
        !commands.includes("\\includegraphics"),
        "system-package commands belong to the standard LaTeX catalogue, not local template scanning",
      );

      const completions = await tikzTemplateCompletions(template);
      assert.deepEqual(
        completions.find((entry) => entry.label === "\\TemplateOnly"),
        {
          label: "\\TemplateOnly",
          argumentCount: 1,
          declaration: "\\newcommand{\\TemplateOnly}[1]{#1}",
          sourceFile: path.join(styles, "owned.sty"),
        },
      );
      assert.equal(completions.find((entry) => entry.label === "\\DefinedMacro")?.argumentCount, 1);

      const before = await templateHash(template);
      await writeFile(
        nestedMacros,
        "\\providecommand\\NestedMacro{changed-definition}\n\\def\\DefinedMacro#1{#1}\n",
      );
      const after = await templateHash(template);
      assert.notStrictEqual(
        after,
        before,
        "editing a transitive macro file changes the render-context fingerprint",
      );
      assert.strictEqual(
        await templateHash(template),
        after,
        "the dependency fingerprint is deterministic for an unchanged graph",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("follows a TikZ library and a Lua module to the files that TeX reads", async function () {
    const root = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-library-"));
    try {
      const templates = path.join(root, "templates");
      const library = path.join(root, "styles", "macros", "tikz");
      await mkdir(path.join(library, "lua"), { recursive: true });
      await mkdir(templates, { recursive: true });
      const template = path.join(templates, "standalone-tikz.tex");
      await writeFile(template, "\\usetikzlibrary{calc, owned}\n\\begin{document}\n<>\n");
      const files: Array<[string, string]> = [
        ["tikzlibraryowned.code.tex", "\\input{shapes}\n"],
        ["shapes.tex", '\\directlua{owned = require("owned-layout")}\n'],
        ["lua/owned-layout.lua", "return {}\n"],
      ];
      for (const [name, text] of files) {
        await writeFile(path.join(library, name), text);
      }
      for (const [name, text] of files) {
        const before = await templateHash(template);
        await writeFile(path.join(library, name), `${text}\n`);
        assert.notStrictEqual(await templateHash(template), before, `${name} is in the graph`);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("offers the macros that TeX reads, with the arguments that TeX reads", async function () {
    const root = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-macros-"));
    try {
      const templates = path.join(root, "templates");
      const styles = path.join(root, "styles");
      await mkdir(templates, { recursive: true });
      await mkdir(styles, { recursive: true });
      const template = path.join(templates, "standalone-tikz.tex");
      await writeFile(
        template,
        "\\documentclass{standalone}\n\\usepackage{owned}\n\\begin{document}\n<>\n\\end{document}\n",
      );
      await writeFile(
        path.join(styles, "owned.sty"),
        [
          "%\\input{retired}",
          "%\\renewcommand{\\labelitemiii}{$\\diamondsuit$}",
          "\\DeclarePairedDelimiter\\qty{(}{)}",
          "\\newcommand{\\dqty}[1]{\\left( \\left( {#1} \\right) \\right)}",
          "",
        ].join("\n"),
      );
      await writeFile(path.join(styles, "retired.tex"), "\\newcommand{\\Retired}{x}\n");

      const completions = await tikzTemplateCompletions(template);
      assert.deepEqual(
        completions.map((entry) => [entry.label, entry.argumentCount]),
        [
          ["\\dqty", 1],
          ["\\qty", 1],
        ],
      );
      assert.deepEqual(await tikzTemplateCommands(template), ["\\dqty", "\\qty"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

function toolPresent(tool: string): boolean {
  return spawnSync("which", [tool]).status === 0;
}

const toolchainPresent = ["lualatex", "pdf2svg"].every(toolPresent);

function hostToolPath(tool: string): string {
  const found = spawnSync("which", [tool], { encoding: "utf8" });
  assert.strictEqual(found.status, 0, `${tool} is on the PATH of the test process`);
  return found.stdout.trim();
}

function uncachedTikzcd(body: string): string {
  return `\\begin{tikzcd}\n% ${randomBytes(8).toString("hex")}\n${body}\n\\end{tikzcd}`;
}

type ChannelMessage = Parameters<Parameters<typeof subscribe>[1]>[0];

async function startedProcesses(work: () => Promise<void>): Promise<string[][]> {
  const started: ChildProcess[] = [];
  const record = (message: ChannelMessage): void => {
    assert.ok(typeof message === "object" && message !== null && "process" in message);
    assert.ok(message.process instanceof ChildProcess);
    started.push(message.process);
  };
  subscribe("child_process", record);
  try {
    await work();
  } finally {
    unsubscribe("child_process", record);
  }
  return started.map((child) => child.spawnargs);
}

interface OwnTemporaryDirectory {
  entries: () => string[];
  leave: () => Promise<void>;
}

async function enterOwnTemporaryDirectory(): Promise<OwnTemporaryDirectory> {
  const outer = process.env.TMPDIR;
  if (outer === undefined) {
    throw new Error("The run has no TMPDIR");
  }
  const own = await mkdtemp(path.join(outer, "zettlr-tikz-scratch-"));
  process.env.TMPDIR = own;
  return {
    entries: () => readdirSync(own),
    leave: async () => {
      process.env.TMPDIR = outer;
      await rm(own, { recursive: true, force: true });
    },
  };
}

interface MarkedProcess {
  pid: number;
  command: string;
  line: string;
}

function processesWithMarker(marker: string): MarkedProcess[] {
  const listed = spawnSync("ps", ["eww", "-u", String(userInfo().uid), "-o", "pid=,stat=,args="], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  assert.strictEqual(listed.status, 0, "ps lists the processes of this user");
  return listed.stdout
    .split("\n")
    .filter((line) => line.includes(marker))
    .map((line) => ({ line, fields: line.trim().split(/\s+/) }))
    .filter(({ fields: [, state] }) => !state.startsWith("Z"))
    .map(({ line, fields: [pid, , command] }) => ({
      pid: Number(pid),
      command: path.basename(command),
      line,
    }));
}

/** The pandoc processes that hold a loaded template, and those of the figures. */
function filterProcessPids(marker: string): { templates: number[]; figures: number[] } {
  const pids: { templates: number[]; figures: number[] } = { templates: [], figures: [] };
  for (const { line, pid } of processesWithMarker(marker)) {
    if (/pandoc lua .*tikzcd\.lua/.test(line)) {
      (line.includes("TIKZ_TEX_SERVE=1") ? pids.templates : pids.figures).push(pid);
    }
  }
  return pids;
}

function commandsWithMarker(marker: string): string[] {
  return processesWithMarker(marker).map((found) => found.command);
}

async function survivingCommands(marker: string): Promise<string[]> {
  const deadline = Date.now() + 3000;
  let alive = commandsWithMarker(marker);
  while (alive.length > 0 && Date.now() < deadline) {
    await sleep(20);
    alive = commandsWithMarker(marker);
  }
  return alive;
}

async function resultWithin(
  pending: Promise<TikzRenderResult>,
  limitMs: number,
): Promise<TikzRenderResult | undefined> {
  return await Promise.race([
    pending,
    sleep(limitMs, undefined, { ref: false }).then(() => undefined),
  ]);
}

function outcomeOf(result: TikzRenderResult | undefined): string {
  if (result === undefined) {
    return "no result";
  }
  return result.ok ? "ok" : result.kind;
}

function endlessTikzpicture(): string {
  return `\\begin{tikzpicture}\n% ${randomBytes(8).toString("hex")}\n\\loop\\iftrue\\repeat\n\\end{tikzpicture}`;
}

describe("TikZ render service (issue #14)", function () {
  let cacheDir: string;

  before(async function () {
    cacheDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-render-"));
  });

  after(async function () {
    await rm(cacheDir, { recursive: true, force: true });
  });

  it("reports missing lualatex/pdf2svg as a typed result, never silence", async function () {
    this.timeout(60000);
    const emptyBin = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-nobin-"));
    try {
      const result = await renderOnce(
        { source: TIKZCD_OK, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: { ...process.env, PATH: emptyBin },
        },
      );
      assert.strictEqual(result.ok, false);
      assert.ok(
        !result.ok && result.kind === "missing-tools",
        `expected missing-tools, got ${JSON.stringify(result).slice(0, 200)}`,
      );
      if (!result.ok && result.kind === "missing-tools") {
        assert.ok(result.missing.includes("lualatex"), "lualatex must be named missing");
        assert.ok(result.missing.includes("pdf2svg"), "pdf2svg must be named missing");
      }
    } finally {
      await rm(emptyBin, { recursive: true, force: true });
    }
  });

  it("distinguishes a toolchain probe that failed from a tool that is absent", async function () {
    this.timeout(60000);
    const binDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-noexec-"));
    try {
      await writeFile(path.join(binDir, "pandoc"), "#!/bin/sh\nexit 0\n", { mode: 0o644 });
      const result = await renderOnce(
        { source: TIKZCD_OK, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: { ...process.env, PATH: binDir },
        },
      );
      assert.ok(
        !result.ok,
        "a render whose toolchain could not be checked did not produce a figure",
      );
      assert.strictEqual(
        result.kind,
        "toolchain-probe-failed",
        `a probe that failed is its own outcome, not absence, got ${JSON.stringify(result).slice(0, 200)}`,
      );
      if (result.kind === "toolchain-probe-failed") {
        assert.strictEqual(result.tool, "pandoc", "the tool whose probe failed is named");
        assert.match(
          result.cause,
          /^pandoc is on the PATH but not executable$/,
          "the cause that distinguishes this failure from absence is carried",
        );
      }
    } finally {
      await rm(binDir, { recursive: true, force: true });
    }
  });

  it("renders a tikzcd snippet to namespaced inline SVG plus a lightbox file, or reports the toolchain", async function () {
    this.timeout(120000);
    const result: TikzRenderResult = await renderOnce(
      { source: TIKZCD_OK, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );

    if (!toolchainPresent) {
      assert.ok(
        !result.ok && result.kind === "missing-tools",
        "without the toolchain the typed missing-tools result is required",
      );
      return;
    }

    assert.ok(
      result.ok,
      `expected a successful render, got ${JSON.stringify(result).slice(0, 400)}`,
    );
    if (result.ok) {
      assert.ok(result.html.includes("<svg"), "the result embeds inline SVG");
      const idMatch = result.html.match(/id="([0-9a-f]{8})-/);
      if (idMatch === null) {
        assert.fail("SVG element ids carry the content-hash namespace prefix");
      }
      assert.ok(
        result.html.includes(`xlink:href="#${idMatch[1]}-`),
        "use references are namespaced with the same prefix",
      );
      assert.ok(existsSync(result.svgPath), "a lightbox-servable SVG file exists");
      assert.ok(
        readFileSync(result.svgPath, "utf8").includes("<svg"),
        "the lightbox file is an SVG document",
      );
      assert.ok(
        result.svgPath.startsWith(cacheDir),
        "the SVG file lives in the app-owned cache dir",
      );
    }
  });

  it("renders a fenced tikzcd body through the owned template rather than treating it as a standalone TeX document", async function () {
    this.timeout(120000);
    const body = `A \\arrow[r, "f-${randomBytes(4).toString("hex")}"] & B`;
    const result = await renderOnce(
      { source: body, kind: "fence", language: "tikzcd", docPath: NO_DOC_PATH },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );

    if (!toolchainPresent) {
      assert.ok(!result.ok && result.kind === "missing-tools");
      return;
    }

    assert.ok(
      result.ok,
      `fenced tikzcd must compile as a template-owned snippet: ${JSON.stringify(result).slice(0, 400)}`,
    );
    if (result.ok) {
      assert.match(result.svg, /<svg/);
      assert.strictEqual(
        result.texFontSizePt,
        latexBaseFontSizePt(readFileSync(TIKZ_TEMPLATE, "utf8")),
      );
    }
  });

  it("answers a repeat render of a figure without an \\input from the stored result and starts no process", async function () {
    this.timeout(120000);
    const request = {
      source: uncachedTikzcd("A \\arrow[r] & B"),
      kind: "raw",
      language: "tikzcd",
      docPath: NO_DOC_PATH,
    } as const;
    const config = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      timeoutMs: TIME_LIMIT_MS,
      templatePath: TIKZ_TEMPLATE,
      cacheDir,
      env: process.env,
    };
    const first = await renderOnce(request, config);
    if (!toolchainPresent) {
      assert.ok(!first.ok && first.kind === "missing-tools");
      return;
    }
    assert.ok(first.ok, `the first render succeeds, got ${JSON.stringify(first).slice(0, 400)}`);
    const repeats: TikzRenderResult[] = [];
    const started = await startedProcesses(async () => {
      repeats.push(await renderOnce(request, config));
    });
    assert.deepStrictEqual(started, [], "the repeat render starts no process");
    assert.deepStrictEqual(
      repeats,
      [first],
      "the repeat render gives the result of the first render",
    );
  });

  it("answers a repeat render of an \\input figure from the stored result until the named input file changes", async function () {
    this.timeout(180000);
    const workDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-input-"));
    const inputFile = path.join(workDir, "diagram.tikz");
    const request = {
      source: "\\input{diagram.tikz}",
      kind: "raw",
      language: "tikz",
      docPath: path.join(workDir, "test.md"),
    } as const;
    const config = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      timeoutMs: TIME_LIMIT_MS,
      templatePath: TIKZ_TEMPLATE,
      cacheDir,
      env: process.env,
    };
    try {
      await writeFile(
        inputFile,
        "\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n",
      );
      const first = await renderOnce(request, config);
      if (!toolchainPresent) {
        assert.ok(!first.ok && first.kind === "missing-tools");
        return;
      }
      assert.ok(first.ok, `the first render succeeds, got ${JSON.stringify(first).slice(0, 400)}`);
      const repeats: TikzRenderResult[] = [];
      const started = await startedProcesses(async () => {
        repeats.push(await renderOnce(request, config));
      });
      assert.deepStrictEqual(started, [], "the repeat render starts no process");
      assert.deepStrictEqual(repeats, [first], "the repeat render gives the first result");
      await writeFile(
        inputFile,
        "\\begin{tikzpicture}\n\\draw (0,0) -- (4,1) -- (2,3);\n\\end{tikzpicture}\n",
      );
      const changed = await renderOnce(request, config);
      assert.ok(
        changed.ok,
        `the render of the changed file succeeds, got ${JSON.stringify(changed).slice(0, 400)}`,
      );
      assert.notStrictEqual(changed.svg, first.svg, "the figure shows the changed input file");
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("answers a repeat render of an \\input figure of the central figures directory from the stored result until a lookup of the filter changes", async function () {
    this.timeout(240000);
    const centralFiguresDir = await mkdtemp(path.join(tmpdir(), "zettlr-central-figures-"));
    const workDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-input-"));
    const centralFile = path.join(centralFiguresDir, "tikz", "subfolder", "shared-diagram.tikz");
    const picture = (draw: string): string =>
      `\\begin{tikzpicture}\n\\draw ${draw};\n\\end{tikzpicture}\n`;
    const request = {
      source: "\\input{shared-diagram.tikz}",
      kind: "raw",
      language: "tikz",
      docPath: path.join(workDir, "test.md"),
    } as const;
    const config = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      timeoutMs: TIME_LIMIT_MS,
      templatePath: TIKZ_TEMPLATE,
      cacheDir,
      env: { ...process.env, FIGURES_SOURCE_DIR: centralFiguresDir },
    };
    try {
      await mkdir(path.dirname(centralFile), { recursive: true });
      await mkdir(path.join(centralFiguresDir, "tikz", "another-subfolder"));
      await mkdir(path.join(centralFiguresDir, "tikz", "zz-subfolder"));
      await writeFile(centralFile, picture("(0,0) -- (1,1)"));
      const first = await renderOnce(request, config);
      if (!toolchainPresent) {
        assert.ok(!first.ok && first.kind === "missing-tools");
        return;
      }
      assert.ok(first.ok, `the first render succeeds, got ${JSON.stringify(first).slice(0, 400)}`);
      const repeats: TikzRenderResult[] = [];
      const started = await startedProcesses(async () => {
        repeats.push(await renderOnce(request, config));
      });
      assert.deepStrictEqual(started, [], "the repeat render starts no process");
      assert.deepStrictEqual(repeats, [first], "the repeat render gives the first result");

      await writeFile(centralFile, picture("(0,0) -- (4,1) -- (2,3)"));
      const changed = await renderOnce(request, config);
      assert.ok(
        changed.ok,
        `the render of the changed file succeeds, got ${JSON.stringify(changed).slice(0, 400)}`,
      );
      assert.notStrictEqual(changed.svg, first.svg, "the figure shows the changed central file");

      await writeFile(path.join(workDir, "shared-diagram.tikz"), picture("(0,0) circle (2)"));
      const beside = await renderOnce(request, config);
      assert.ok(
        beside.ok,
        `the render of the file beside the document succeeds, got ${JSON.stringify(beside).slice(0, 400)}`,
      );
      assert.notStrictEqual(
        beside.svg,
        changed.svg,
        "the figure shows the new file beside the document, which the filter finds first",
      );
    } finally {
      await rm(centralFiguresDir, { recursive: true, force: true });
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("answers a repeat render of a figure whose input file holds an \\input from the stored result until the inner file changes", async function () {
    this.timeout(180000);
    const workDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-input-"));
    const request = {
      source: "\\input{outer.tikz}",
      kind: "raw",
      language: "tikz",
      docPath: path.join(workDir, "test.md"),
    } as const;
    const config = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      timeoutMs: TIME_LIMIT_MS,
      templatePath: TIKZ_TEMPLATE,
      cacheDir,
      env: process.env,
    };
    try {
      await writeFile(
        path.join(workDir, "outer.tikz"),
        "\\begin{tikzpicture}\n\\input{inner.tex}\n\\end{tikzpicture}\n",
      );
      await writeFile(path.join(workDir, "inner.tex"), "\\draw (0,0) -- (1,1);\n");
      const first = await renderOnce(request, config);
      if (!toolchainPresent) {
        assert.ok(!first.ok && first.kind === "missing-tools");
        return;
      }
      assert.ok(first.ok, `the first render succeeds, got ${JSON.stringify(first).slice(0, 400)}`);
      const repeats: TikzRenderResult[] = [];
      const started = await startedProcesses(async () => {
        repeats.push(await renderOnce(request, config));
      });
      assert.deepStrictEqual(started, [], "the repeat render starts no process");
      assert.deepStrictEqual(repeats, [first], "the repeat render gives the first result");

      await writeFile(path.join(workDir, "inner.tex"), "\\draw (0,0) -- (4,1) -- (2,3);\n");
      const changed = await renderOnce(request, config);
      assert.ok(
        changed.ok,
        `the render of the changed file succeeds, got ${JSON.stringify(changed).slice(0, 400)}`,
      );
      assert.notStrictEqual(changed.svg, first.svg, "the figure shows the changed inner file");
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("finds a tool that the author installs while the session runs", async function () {
    this.timeout(120000);
    if (!toolchainPresent) this.skip();
    const binDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-install-"));
    try {
      for (const tool of ["pandoc", "lualatex"]) {
        await symlink(hostToolPath(tool), path.join(binDir, tool));
      }
      const figuresDir = path.join(binDir, "figures");
      await mkdir(path.join(figuresDir, "tikz", "shapes"), { recursive: true });
      await writeFile(
        path.join(figuresDir, "tikz", "shapes", "diagram.tikz"),
        "\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n",
      );
      const request = {
        source: "\\input{diagram.tikz}",
        kind: "raw" as const,
        language: "tikz" as const,
        docPath: path.join(binDir, "test.md"),
      };
      const config = {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        figuresSourceDir: figuresDir,
        env: { ...process.env, PATH: binDir },
      };
      const compiled = await renderOnce(request, { ...config, env: process.env });
      assert.ok(
        compiled.ok,
        `the figure compiles with each tool: ${JSON.stringify(compiled).slice(0, 400)}`,
      );
      await mkdir(path.join(figuresDir, "tikz", "later"));

      const before = await renderOnce(request, config);
      assert.deepEqual(before, { ok: false, kind: "missing-tools", missing: ["pdf2svg"] });

      await symlink(hostToolPath("pdf2svg"), path.join(binDir, "pdf2svg"));
      const after = await renderOnce(request, config);
      assert.ok(
        after.ok,
        `the render uses the installed tool: ${JSON.stringify(after).slice(0, 400)}`,
      );
    } finally {
      await rm(binDir, { recursive: true, force: true });
    }
  });

  it("invalidates identical figure source when a transitive template macro definition changes", async function () {
    this.timeout(180000);
    const root = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-context-"));
    try {
      const templates = path.join(root, "templates");
      const styles = path.join(root, "styles");
      await mkdir(templates, { recursive: true });
      await mkdir(styles, { recursive: true });
      const template = path.join(templates, "standalone-tikz.tex");
      const packagePath = path.join(styles, "owned.sty");
      await writeFile(
        template,
        "\\documentclass[tikz,border=2pt]{standalone}\n\\usepackage{owned}\n\\begin{document}\n<>\n\\end{document}\n",
      );
      await writeFile(packagePath, "\\ProvidesPackage{owned}\n\\newcommand{\\CacheMacro}{A}\n");

      const source = `\\begin{tikzpicture}\n% ${randomBytes(8).toString("hex")}\n\\node {\\CacheMacro};\n\\end{tikzpicture}`;
      const request = {
        source,
        kind: "raw" as const,
        language: "tikz" as const,
        docPath: NO_DOC_PATH,
      };
      const beforeFiles = new Set(
        readdirSync(cacheDir).filter((name) => /^dzgtikz-.*\.svg$/.test(name)),
      );
      const first = await renderOnce(request, {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: template,
        cacheDir,
        env: process.env,
      });
      if (!toolchainPresent) {
        assert.ok(!first.ok && first.kind === "missing-tools");
        return;
      }
      assert.ok(
        first.ok,
        `initial macro-backed render must succeed: ${JSON.stringify(first).slice(0, 400)}`,
      );
      const firstContext = await templateHash(template);

      await writeFile(packagePath, "\\ProvidesPackage{owned}\n\\newcommand{\\CacheMacro}{BBBB}\n");
      const secondContext = await templateHash(template);
      assert.notStrictEqual(
        secondContext,
        firstContext,
        "the package edit changes the app-side render context",
      );

      const second = await renderOnce(request, {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: template,
        cacheDir,
        env: process.env,
      });
      assert.ok(
        second.ok,
        `same source must recompile under the changed macro graph: ${JSON.stringify(second).slice(0, 400)}`,
      );
      if (first.ok && second.ok) {
        assert.notStrictEqual(
          second.svg,
          first.svg,
          "the changed macro definition reaches the output of TeX",
        );
        assert.notStrictEqual(
          second.svgPath,
          first.svgPath,
          "Viewer.js receives a changed artifact path for changed output",
        );
      }

      const generated = readdirSync(cacheDir).filter(
        (name) => /^dzgtikz-.*\.svg$/.test(name) && !beforeFiles.has(name),
      );
      assert.strictEqual(
        generated.length,
        2,
        "the unchanged figure source occupies a new persistent cache entry after the macro dependency changes",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("force-render bypasses the filter cache and rewrites the generated SVG", async function () {
    this.timeout(180000);
    const source = uncachedTikzcd('A \\arrow[r, "force"] & B');
    const before = new Set(readdirSync(cacheDir).filter((name) => /^dzgtikz-.*\.svg$/.test(name)));
    const first = await renderOnce(
      { source, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    if (!toolchainPresent) {
      assert.ok(!first.ok && first.kind === "missing-tools");
      return;
    }
    assert.ok(first.ok, `initial render must succeed, got ${JSON.stringify(first).slice(0, 400)}`);

    const generated = readdirSync(cacheDir).filter(
      (name) => /^dzgtikz-.*\.svg$/.test(name) && !before.has(name),
    );
    assert.strictEqual(
      generated.length,
      1,
      "this uncached source produces exactly one new filter-cache SVG",
    );
    const cachedSvg = path.join(cacheDir, generated[0]);
    const initialMtime = statSync(cachedSvg).mtimeMs;

    await new Promise((resolve) => setTimeout(resolve, 25));
    const cached = await renderOnce(
      { source, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    assert.ok(cached.ok, "ordinary repeat render succeeds from cache");
    assert.strictEqual(
      statSync(cachedSvg).mtimeMs,
      initialMtime,
      "ordinary repeat render leaves the filter cache file untouched",
    );

    await new Promise((resolve) => setTimeout(resolve, 25));
    const forced = await renderOnce(
      { source, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH, cachePolicy: "refresh" },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    assert.ok(forced.ok, "forced rerender succeeds");
    assert.ok(
      statSync(cachedSvg).mtimeMs > initialMtime,
      "forced rerender rewrites the filter-cache SVG instead of serving the previous artifact",
    );
  });

  it("keeps the last-good cached SVG when a forced refresh fails during conversion", async function () {
    this.timeout(180000);
    const source = uncachedTikzcd('A \\arrow[r, "preserve"] & B');
    const before = new Set(readdirSync(cacheDir).filter((name) => /^dzgtikz-.*\.svg$/.test(name)));
    const first = await renderOnce(
      { source, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    if (!toolchainPresent) {
      assert.ok(!first.ok && first.kind === "missing-tools");
      return;
    }
    assert.ok(first.ok, `initial render must succeed, got ${JSON.stringify(first).slice(0, 400)}`);

    const generated = readdirSync(cacheDir).filter(
      (name) => /^dzgtikz-.*\.svg$/.test(name) && !before.has(name),
    );
    assert.strictEqual(
      generated.length,
      1,
      "this uncached source produces exactly one new filter-cache SVG",
    );
    const cachedSvg = path.join(cacheDir, generated[0]);
    const goodBytes = readFileSync(cachedSvg);

    const failingBin = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-bad-pdf2svg-"));
    try {
      const shim = path.join(failingBin, "pdf2svg");
      await writeFile(shim, '#!/bin/sh\nif [ "$1" = "--version" ]; then exit 0; fi\nexit 1\n', {
        mode: 0o755,
      });
      const failed = await renderOnce(
        { source, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH, cachePolicy: "refresh" },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: { ...process.env, PATH: `${failingBin}:${pathOfTheRun()}` },
        },
      );
      assert.ok(!failed.ok, "a forced refresh whose converter fails cannot report success");
      assert.deepStrictEqual(
        readFileSync(cachedSvg),
        goodBytes,
        "the converter failure leaves the previous cache/lightbox SVG byte-identical",
      );
    } finally {
      await rm(failingBin, { recursive: true, force: true });
    }
  });

  it("maps a figure-compile failure back to the tikz source line", async function () {
    this.timeout(120000);
    const result = await renderOnce(
      { source: TIKZCD_BROKEN, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    if (!toolchainPresent) {
      assert.ok(!result.ok && result.kind === "missing-tools");
      return;
    }
    assert.ok(!result.ok, "a broken figure must not report success");
    if (!result.ok) {
      assert.strictEqual(
        result.kind,
        "compile-error",
        `expected compile-error, got ${JSON.stringify(result).slice(0, 400)}`,
      );
      if (result.kind === "compile-error") {
        assert.ok(result.errors.length > 0, "the bang-error diagnostic is surfaced");
        const error = result.errors[0];
        assert.ok(
          error.message.toLowerCase().includes("undefined control sequence"),
          `the LaTeX message is carried: ${error.message}`,
        );
        assert.ok(
          error.sourceLine.includes("\\thisMacroDoesNotExist"),
          `the verbatim source line is carried: ${error.sourceLine}`,
        );
        assert.strictEqual(
          error.line,
          2,
          "the line is mapped into the figure body, not the generated .tex",
        );
        assert.match(
          result.log,
          /This is pdfTeX|This is LuaHBTeX|This is XeTeX/u,
          "the actual compiler transcript is carried, not only the mapped marker",
        );
        assert.match(
          result.log,
          /Undefined control sequence/u,
          "the compiler transcript preserves the TeX error text",
        );
      }
    }
  });

  it("draws a figure with the commands of its document, and keeps the lines of its errors", async function () {
    this.timeout(120000);
    const render = async (source: string, definitions: string) =>
      await renderOnce(
        { source, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH, definitions },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: process.env,
        },
      );
    const definitions = "\\newcommand{\\ringof}[1]{R_{#1}}\n\\newcommand{\\basering}{\\ringof{0}}";
    const drawn = await render(
      "\\begin{tikzcd}\n\\basering \\arrow[r] & B\n\\end{tikzcd}",
      definitions,
    );
    const broken = await render(TIKZCD_BROKEN, definitions);
    if (!toolchainPresent) {
      assert.ok(!drawn.ok && drawn.kind === "missing-tools");
      return;
    }
    assert.ok(drawn.ok, JSON.stringify(drawn).slice(0, 600));
    assert.ok(!broken.ok && broken.kind === "compile-error");
    assert.equal(broken.errors[0].line, 2);
  });

  it("preserves the compiler error for concurrent renders of the same figure", async function () {
    this.timeout(120000);
    if (!toolchainPresent) this.skip();
    const source = uncachedTikzcd("\\concurrentUndefinedCommand");
    const request = {
      source,
      kind: "raw" as const,
      language: "tikzcd" as const,
      docPath: NO_DOC_PATH,
    };
    const options = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      timeoutMs: TIME_LIMIT_MS,
      templatePath: TIKZ_TEMPLATE,
      cacheDir,
      env: process.env,
    };
    const figures = new TikzFigures({
      config: async () => options,
      enqueue: (run, { signal }) => ({ result: run({ signal }), setPriority: () => {} }),
      invalidated: () => {},
      report: (error) => assert.fail(error),
    });
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => figures.figure(request, { priority: 0 })),
    ).finally(() => figures.close());
    const results = answers.map(({ result }) => result);
    for (const result of results) {
      assert.equal(result.ok, false);
      assert.equal(result.kind, "compile-error");
      if (!result.ok && result.kind === "compile-error") {
        assert.match(result.log, /Undefined control sequence/u);
        assert.ok(
          result.errors.some((error) => error.sourceLine.includes("\\concurrentUndefinedCommand")),
        );
      }
    }
  });

  it("resolves the figure \\input against the document the request names", async function () {
    this.timeout(240000);
    const firstDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-doc-"));
    const secondDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-doc-"));
    const stamp = randomBytes(4).toString("hex");
    await writeFile(path.join(firstDir, "figbody.tikz"), `A \\arrow[r, "f${stamp}"] & B`);
    await writeFile(
      path.join(secondDir, "figbody.tikz"),
      `X \\arrow[r, "g${stamp}"] & Y \\arrow[r, "h${stamp}"] & Z`,
    );
    const source = uncachedTikzcd("\\input{figbody.tikz}");

    const fromFirst = await renderOnce(
      { source, kind: "raw", language: "tikzcd", docPath: path.join(firstDir, "figures.md") },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    const fromSecond = await renderOnce(
      { source, kind: "raw", language: "tikzcd", docPath: path.join(secondDir, "notes.md") },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    await rm(firstDir, { recursive: true, force: true });
    await rm(secondDir, { recursive: true, force: true });

    if (!toolchainPresent) {
      assert.ok(!fromFirst.ok && fromFirst.kind === "missing-tools");
      assert.ok(!fromSecond.ok && fromSecond.kind === "missing-tools");
      return;
    }

    assert.ok(
      fromFirst.ok,
      `the first document's include resolves, got ${JSON.stringify(fromFirst).slice(0, 400)}`,
    );
    assert.ok(
      fromSecond.ok,
      `the second document's include resolves, got ${JSON.stringify(fromSecond).slice(0, 400)}`,
    );
    if (fromFirst.ok && fromSecond.ok) {
      const firstPrefix = fromFirst.html.match(/id="([0-9a-f]{8})-/)?.[1];
      const secondPrefix = fromSecond.html.match(/id="([0-9a-f]{8})-/)?.[1];
      assert.ok(
        firstPrefix !== undefined && secondPrefix !== undefined,
        "both renders carry content-hash namespaced ids",
      );
      assert.notStrictEqual(
        firstPrefix,
        secondPrefix,
        "each document contributed its own figure body, so the two renders are different figures",
      );
    }
  });

  it("renders a standalone \\input with a .tikz extension", async function () {
    this.timeout(180000);
    const workDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-input-"));
    const stamp = randomBytes(4).toString("hex");
    await writeFile(
      path.join(workDir, "diagram.tikz"),
      `\\begin{tikzpicture}\n\\draw (0,0) -- (1,1) node[midway] {${stamp}};\n\\end{tikzpicture}\n`,
    );
    const docPath = path.join(workDir, "test.md");
    try {
      const res = await renderOnce(
        { source: "\\input{diagram.tikz}", kind: "raw", language: "tikz", docPath },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: process.env,
        },
      );
      if (!toolchainPresent) {
        assert.ok(!res.ok && res.kind === "missing-tools");
        return;
      }
      assert.ok(
        res.ok,
        `standalone \\input{.tikz} renders, got ${JSON.stringify(res).slice(0, 400)}`,
      );
      assert.ok(res.svg.includes("<svg"), "result contains SVG markup");
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("fails loud and immediately when a referenced \\input file is missing", async function () {
    this.timeout(10000);
    const result = await renderOnce(
      {
        source: "\\input{nonexistent-missing-file.tikz}",
        kind: "raw",
        language: "tikz",
        docPath: NO_DOC_PATH,
      },
      {
        tikzAssetDir: TIKZ_ASSET_DIR,
        timeoutMs: TIME_LIMIT_MS,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: process.env,
      },
    );
    if (!toolchainPresent) {
      assert.ok(!result.ok && result.kind === "missing-tools");
      return;
    }
    assert.strictEqual(result.ok, false, "missing input file must fail");
    if (!result.ok) {
      assert.strictEqual(
        result.kind,
        "compile-error",
        `expected compile-error, got ${JSON.stringify(result)}`,
      );
      if (result.kind === "compile-error") {
        assert.ok(result.errors.length > 0, "surfaces the missing input file diagnostic");
        assert.ok(
          result.errors[0].message.includes("Input file not found"),
          `message cites missing file: ${result.errors[0].message}`,
        );
        assert.strictEqual(result.errors[0].line, 1);
      }
    }
  });

  it("resolves a standalone \\input against the central figures directory", async function () {
    this.timeout(180000);
    const centralFiguresDir = await mkdtemp(path.join(tmpdir(), "zettlr-central-figures-"));
    const stamp = randomBytes(4).toString("hex");
    const subDir = path.join(centralFiguresDir, "tikz", "subfolder");
    await mkdir(subDir, { recursive: true });
    await writeFile(
      path.join(subDir, "shared-diagram.tikz"),
      `\\begin{tikzpicture}\n\\draw (0,0) -- (2,2) node[midway] {${stamp}};\n\\end{tikzpicture}\n`,
    );
    try {
      const res = await renderOnce(
        {
          source: "\\input{tikz/shared-diagram.tikz}",
          kind: "raw",
          language: "tikz",
          docPath: NO_DOC_PATH,
        },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: { ...process.env, FIGURES_SOURCE_DIR: centralFiguresDir },
        },
      );
      if (!toolchainPresent) {
        assert.ok(!res.ok && res.kind === "missing-tools");
        return;
      }
      assert.ok(
        res.ok,
        `central figures \\input renders, got ${JSON.stringify(res).slice(0, 400)}`,
      );
      assert.ok(res.svg.includes("<svg"), "result contains SVG markup");
    } finally {
      await rm(centralFiguresDir, { recursive: true, force: true });
    }
  });

  it("keeps identical source in different document roots in distinct filter-cache entries", async function () {
    this.timeout(180000);
    const firstDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-cache-root-"));
    const secondDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-cache-root-"));
    const source = uncachedTikzcd('A \\arrow[r, "same-source"] & B');
    const before = new Set(readdirSync(cacheDir).filter((name) => /^dzgtikz-.*\.svg$/.test(name)));
    try {
      const first = await renderOnce(
        { source, kind: "raw", language: "tikzcd", docPath: path.join(firstDir, "notes.md") },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: process.env,
        },
      );
      const second = await renderOnce(
        { source, kind: "raw", language: "tikzcd", docPath: path.join(secondDir, "notes.md") },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: process.env,
        },
      );
      if (!toolchainPresent) {
        assert.ok(!first.ok && first.kind === "missing-tools");
        assert.ok(!second.ok && second.kind === "missing-tools");
        return;
      }
      assert.ok(first.ok && second.ok, "both document-root renders succeed");
      const generated = readdirSync(cacheDir).filter(
        (name) => /^dzgtikz-.*\.svg$/.test(name) && !before.has(name),
      );
      assert.strictEqual(
        generated.length,
        2,
        "docPath contributes to the filter cache because unresolved relative TeX assets resolve from that root",
      );
    } finally {
      await rm(firstDir, { recursive: true, force: true });
      await rm(secondDir, { recursive: true, force: true });
    }
  });

  it("reports a render killed by a signal as its own outcome naming the signal, not as a pandoc diagnostic", async function () {
    this.timeout(240000);
    if (!toolchainPresent) {
      const result = await renderOnce(
        { source: TIKZCD_OK, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: process.env,
        },
      );
      assert.ok(
        !result.ok && result.kind === "missing-tools",
        "without the toolchain the typed missing-tools result is required",
      );
      return;
    }

    const temporary = await enterOwnTemporaryDirectory();
    try {
      // Other workers of the suite run the same filter: only the processes of
      // this render carry the marker.
      const marker = `ZETTLR_TIKZ_SIGNAL_PROOF=${randomBytes(8).toString("hex")}`;
      const [markerName, markerValue] = marker.split("=");
      const pending = renderOnce(
        {
          source: uncachedTikzcd("A \\arrow[r] & B"),
          kind: "raw",
          language: "tikzcd",
          docPath: NO_DOC_PATH,
        },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          timeoutMs: TIME_LIMIT_MS,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          env: { ...process.env, [markerName]: markerValue },
        },
      );

      // The process of the figure, not the one of its template.
      let started: number | undefined;
      for (let round = 0; round < 2000 && started === undefined; round++) {
        [started] = filterProcessPids(marker).figures;
        if (started === undefined) {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }
      assert.ok(
        started !== undefined,
        "the render must actually spawn a pandoc process for this proof to mean anything",
      );
      process.kill(started, "SIGTERM");

      const result = await pending;

      assert.deepStrictEqual(
        temporary.entries(),
        [],
        "the scratch files of the stopped render are gone",
      );

      assert.ok(!result.ok, "a killed render never produced a figure");
      if (!result.ok) {
        assert.strictEqual(
          result.kind,
          "render-terminated",
          `a signal kill is its own outcome, got ${JSON.stringify(result).slice(0, 400)}`,
        );
        if (result.kind === "render-terminated") {
          assert.strictEqual(
            result.signal,
            "SIGTERM",
            "the signal that ended the render is carried, not discarded",
          );
        }
      }
    } finally {
      await temporary.leave();
    }
  });
  it("uses an explicitly configured TikZ data directory", async function () {
    const configuredDir = path.join(cacheDir, "configured-pandoc");
    await mkdir(path.join(configuredDir, "filters"), { recursive: true });
    await writeFile(
      path.join(configuredDir, "filters/tikzcd.lua"),
      "local ZETTLR_TIKZ_RENDER_PROTOCOL = 4\nlocal ZETTLR_TIKZ_FIGURE_JOB = 2\nreturn {}\n",
    );

    assert.strictEqual(
      await resolveTikzDataDir(configuredDir, path.join(cacheDir, "home")),
      configuredDir,
      "an explicit filter tree needs no duplicate standalone template and no other Lua file",
    );
  });

  it("accepts both the legacy comment and executable protocol declarations with CRLF and spacing", async function () {
    const configuredDir = path.join(cacheDir, "compatible-protocol-pandoc");
    await mkdir(path.join(configuredDir, "filters"), { recursive: true });
    const filter = path.join(configuredDir, "filters", "tikzcd.lua");
    for (const declaration of [
      "-- ZETTLR_TIKZ_RENDER_PROTOCOL=4",
      "local ZETTLR_TIKZ_RENDER_PROTOCOL = 4",
      "local ZETTLR_TIKZ_RENDER_PROTOCOL\t=\t4  ",
    ]) {
      const job = declaration.replace("RENDER_PROTOCOL", "FIGURE_JOB").replace("4", "2");
      await writeFile(filter, `-- filter\r\n${declaration}\r\n${job}\r\nreturn {}\r\n`);
      assert.equal(
        await resolveTikzDataDir(configuredDir, path.join(cacheDir, "home")),
        configuredDir,
      );
      await writeFile(filter, declaration.replace(/4(\s*)$/, "5$1") + "\r\n");
      await assert.rejects(
        resolveTikzDataDir(configuredDir, path.join(cacheDir, "home")),
        /protocol 5.*requires 4/,
      );
      await writeFile(filter, `${declaration}\r\nreturn {}\r\n`);
      await assert.rejects(
        resolveTikzDataDir(configuredDir, path.join(cacheDir, "home")),
        /figure job unknown.*requires 2/,
        "a filter from before the figure job is refused",
      );
    }
  });

  it("defaults to the live ~/.pandoc tree when it carries the TikZ assets", async function () {
    const homeDir = path.join(cacheDir, "home");
    const userPandocDir = path.join(homeDir, ".pandoc");
    await mkdir(path.join(userPandocDir, "filters"), { recursive: true });
    await mkdir(path.join(userPandocDir, "templates"), { recursive: true });
    await writeFile(
      path.join(userPandocDir, "filters/tikzcd.lua"),
      "local ZETTLR_TIKZ_RENDER_PROTOCOL = 4\nlocal ZETTLR_TIKZ_FIGURE_JOB = 2\nreturn {}\n",
    );
    await writeFile(
      path.join(userPandocDir, "templates/standalone-tikz.tex"),
      "% live user template\n",
    );

    assert.strictEqual(
      await resolveTikzDataDir("", homeDir),
      userPandocDir,
      "the maintained user checkout wins without copying it into the application",
    );
  });

  it("requires the user-owned ~/.pandoc standalone template for live preview", async function () {
    const homeDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-template-home-"));
    try {
      await assert.rejects(
        resolveTikzTemplatePath(homeDir),
        /\.pandoc.*standalone-tikz\.tex/,
        "the preview does not silently substitute a bundled preamble when the owned template is absent",
      );

      const template = path.join(homeDir, ".pandoc", "templates", "standalone-tikz.tex");
      await mkdir(path.dirname(template), { recursive: true });
      await writeFile(template, "% owned template\n<>\n");
      assert.strictEqual(await resolveTikzTemplatePath(homeDir), template);
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it("fails loudly instead of substituting a bundled TikZ filter when the shared data tree is absent", async function () {
    await assert.rejects(
      resolveTikzDataDir("", path.join(cacheDir, "home-without-pandoc")),
      /shared Pandoc data tree.*filters\/tikzcd\.lua/,
      "missing shared Pandoc machinery is a startup/configuration defect, not a cue to fork filter behavior",
    );
  });
});

describe("TikZ render process lifetime (issue #208)", function () {
  const MARKER_NAME = "ZETTLR_TIKZ_RENDER_PROOF";
  let marker: string;
  let markerValue: string;
  let cacheDir: string;
  let temporary: OwnTemporaryDirectory;

  beforeEach(async function () {
    markerValue = randomBytes(8).toString("hex");
    marker = `${MARKER_NAME}=${markerValue}`;
    cacheDir = await mkdtemp(path.join(tmpdir(), "zettlr-tikz-lifetime-"));
    temporary = await enterOwnTemporaryDirectory();
  });

  afterEach(async function () {
    const left = processesWithMarker(marker).map((found) => String(found.pid));
    if (left.length > 0) {
      spawnSync("kill", ["-KILL", ...left]);
    }
    await temporary.leave();
    await rm(cacheDir, { recursive: true, force: true });
  });

  it("stops each process of a render that passes its time limit and removes its scratch files", async function () {
    this.timeout(120000);
    const config = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      templatePath: TIKZ_TEMPLATE,
      cacheDir,
      timeoutMs: 5000,
      env: { ...process.env, [MARKER_NAME]: markerValue },
    };
    const request = {
      source: endlessTikzpicture(),
      kind: "raw",
      language: "tikz",
      docPath: NO_DOC_PATH,
    } as const;
    if (!toolchainPresent) {
      const result = await renderOnce(request, config);
      assert.ok(
        !result.ok && result.kind === "missing-tools",
        "without the toolchain the typed missing-tools result is required",
      );
      return;
    }

    const pending = renderOnce(request, config);
    const deadline = Date.now() + 40000;
    const started = new Set<string>();
    let result: TikzRenderResult | undefined;
    while (result === undefined && Date.now() < deadline) {
      for (const command of commandsWithMarker(marker)) {
        started.add(command);
      }
      result = await resultWithin(pending, 50);
    }

    assert.ok(
      started.has("lualatex"),
      `the render must reach TeX for this proof to mean anything, saw ${[...started].join(", ")}`,
    );
    assert.deepStrictEqual(
      {
        outcome: outcomeOf(result),
        limit:
          result?.ok === false && result.kind === "render-timeout" ? result.timeoutMs : undefined,
        processes: commandsWithMarker(marker),
        temporaryEntries: temporary.entries(),
      },
      { outcome: "render-timeout", limit: 5000, processes: [], temporaryEntries: [] },
    );
  });

  it("stops TeX and removes the scratch files when a signal ends the pandoc process of a render", async function () {
    this.timeout(120000);
    const config = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      templatePath: TIKZ_TEMPLATE,
      cacheDir,
      timeoutMs: 600000,
      env: { ...process.env, [MARKER_NAME]: markerValue },
    };
    const request = {
      source: endlessTikzpicture(),
      kind: "raw",
      language: "tikz",
      docPath: NO_DOC_PATH,
    } as const;
    if (!toolchainPresent) {
      const result = await renderOnce(request, config);
      assert.ok(
        !result.ok && result.kind === "missing-tools",
        "without the toolchain the typed missing-tools result is required",
      );
      return;
    }

    const pending = renderOnce(request, config);
    const deadline = Date.now() + 60000;
    // The TeX with the template, the one that makes the figure, and the one that watches it.
    const lualatex = () => commandsWithMarker(marker).filter((command) => command === "lualatex");
    while (lualatex().length < 3 && Date.now() < deadline) {
      await sleep(50);
    }
    assert.strictEqual(lualatex().length, 3, "the render must reach the figure");
    const { templates, figures } = filterProcessPids(marker);
    assert.deepStrictEqual([templates.length, figures.length], [1, 1]);
    process.kill(figures[0], "SIGTERM");

    const result = await resultWithin(pending, 20000);
    assert.deepStrictEqual(
      {
        outcome: outcomeOf(result),
        signal:
          result?.ok === false && result.kind === "render-terminated" ? result.signal : undefined,
        processes: commandsWithMarker(marker),
        temporaryEntries: temporary.entries(),
      },
      { outcome: "render-terminated", signal: "SIGTERM", processes: [], temporaryEntries: [] },
    );
  });

  it("gives a figure whose template was read before its text the same answer", async function () {
    this.timeout(120000);
    if (!toolchainPresent) {
      this.skip();
    }
    const config = {
      tikzAssetDir: TIKZ_ASSET_DIR,
      timeoutMs: TIME_LIMIT_MS,
      templatePath: TIKZ_TEMPLATE,
      env: { ...process.env, [MARKER_NAME]: markerValue },
    };
    const request = (source: string, definitions?: string) =>
      ({ source, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH, definitions }) as const;
    const requests = [
      request(TIKZCD_OK),
      request(
        "\\begin{tikzcd}\nA \\arrow[r] & \\Target\n\\end{tikzcd}",
        "\\newcommand{\\Target}{B}",
      ),
      request(TIKZCD_BROKEN),
    ];
    const figures = new TikzFigures({
      config: async () => ({ ...config, cacheDir: path.join(cacheDir, "edited") }),
      enqueue: (run, { signal }) => ({ result: run({ signal }), setPriority: () => {} }),
      invalidated: () => {},
      report: (error) => assert.fail(error),
    });
    const templates = new Set<number>();
    try {
      for (const edited of requests) {
        await figures.editing(edited);
        while (!commandsWithMarker(marker).includes("lualatex")) {
          await sleep(20);
        }
        const { result } = await figures.figure(edited, { priority: 0 });
        for (const pid of filterProcessPids(marker).templates) {
          templates.add(pid);
        }
        const cold = await renderOnce(edited, { ...config, cacheDir: path.join(cacheDir, "cold") });
        if (result.ok && cold.ok) {
          assert.strictEqual(result.svg, cold.svg);
        } else {
          assert.ok(!result.ok && result.kind === "compile-error");
          assert.ok(!cold.ok && cold.kind === "compile-error");
          assert.deepStrictEqual(result.errors, cold.errors);
        }
      }
      assert.strictEqual(templates.size, 1, "one TeX made all of them");
    } finally {
      await figures.close();
    }
    assert.deepStrictEqual(commandsWithMarker(marker), []);
  });

  it("leaves no process and no scratch file of a render that is active when the app exits", async function () {
    this.timeout(120000);
    if (!toolchainPresent) {
      const result = await renderOnce(
        { source: TIKZCD_OK, kind: "raw", language: "tikzcd", docPath: NO_DOC_PATH },
        {
          tikzAssetDir: TIKZ_ASSET_DIR,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          timeoutMs: 5000,
          env: process.env,
        },
      );
      assert.ok(
        !result.ok && result.kind === "missing-tools",
        "without the toolchain the typed missing-tools result is required",
      );
      return;
    }

    const app = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "--eval",
        [
          `import { renderOnce } from ${JSON.stringify(path.resolve(__dirname, "render-once.ts"))};`,
          "const [request, config] = process.argv.slice(-2).map((value) => JSON.parse(value));",
          "void renderOnce(request, { ...config, env: process.env });",
          'process.stdin.once("end", () => {',
          "  process.exit(0);",
          "});",
          "process.stdin.resume();",
        ].join("\n"),
        JSON.stringify({
          source: endlessTikzpicture(),
          kind: "raw",
          language: "tikz",
          docPath: NO_DOC_PATH,
        }),
        JSON.stringify({
          tikzAssetDir: TIKZ_ASSET_DIR,
          templatePath: TIKZ_TEMPLATE,
          cacheDir,
          timeoutMs: 600000,
        }),
      ],
      {
        env: { ...process.env, [MARKER_NAME]: markerValue, TSX_DISABLE_CACHE: "1" },
        stdio: ["pipe", "inherit", "inherit"],
      },
    );
    const exited = once(app, "exit");

    let reachedTeX = false;
    while (!reachedTeX && app.exitCode === null && app.signalCode === null) {
      reachedTeX = commandsWithMarker(marker).includes("lualatex");
      await sleep(50);
    }
    assert.ok(reachedTeX, "the render must reach TeX for this proof to mean anything");

    app.stdin.end();
    const [exitCode] = await exited;

    assert.deepStrictEqual(
      {
        exitCode,
        processes: await survivingCommands(marker),
        temporaryEntries: temporary.entries(),
      },
      { exitCode: 0, processes: [], temporaryEntries: [] },
    );
  });
});
