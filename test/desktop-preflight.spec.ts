import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { TIKZ_FIGURE_JOB, TIKZ_RENDER_PROTOCOL } from "@dzack/tikz-render/tikz-render";
import { REQUIRED_COMMANDS } from "../source/app/util/preflight";

describe("Desktop preflight", function () {
  it("restores authoring paths in a fresh home and preserves other preferences", async function () {
    this.timeout(30_000);
    const home = await mkdtemp(path.join(tmpdir(), "authoring-"));
    try {
      const env = {
        ...process.env,
        HOME: home,
        XDG_CONFIG_HOME: path.join(home, "config"),
        XDG_DATA_HOME: path.join(home, "data"),
        PATH: `${home}:${process.env.PATH}`,
      };
      const pandoc = path.join(home, ".pandoc");
      const file = path.join(env.XDG_CONFIG_HOME, "Zettlr-Pandoc", "config.json");
      const plugin = path.join(env.XDG_DATA_HOME, "nvim", "lazy", "quicktex");
      const provision = () => spawnSync("just", ["provision-authoring"], { env, encoding: "utf8" });
      const resources = {
        "snippets/quicktex_dict.vim": "",
        "snippets/snippets.code-snippets": "{}",
        "completions/prose.txt": "",
        "bib/references.bib": "",
        "csl/american-mathematical-society-label.csl": "",
        "templates/pandoc_preview_template.html": "",
        "templates/research_draft.tex": "",
        "filters/convert_amsthm_envs.lua": "",
      };
      for (const [relative, contents] of Object.entries(resources)) {
        const target = path.join(pandoc, relative);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, contents);
      }
      await writeFile(
        path.join(home, "nvim"),
        `#!/bin/sh\necho '{"prose":{"m":"math"},"math":{},"excludeChars":[]}'\n`,
        { mode: 0o755 },
      );
      const missing = provision();
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /quicktex\.vim/);
      assert.equal(existsSync(file), false);
      await mkdir(path.join(plugin, "plugin"), { recursive: true });
      await writeFile(path.join(plugin, "plugin", "quicktex.vim"), "");
      const first = provision();
      assert.equal(first.status, 0, first.stderr);
      const config = JSON.parse(await readFile(file, "utf8"));
      assert.equal(config.editor.quickTexPluginDirectory, plugin);
      assert.equal(config.editor.quickTexFile, path.join(pandoc, "snippets/quicktex_dict.vim"));
      assert.equal(config.export.cslLibrary, path.join(pandoc, "bib/references.bib"));
      assert.deepEqual(config.export.filters, ["convert_amsthm_envs.lua"]);
      config.export.filters = [];
      config.editor.fontSize = 18;
      config.export.stripTags = true;
      config.agentApi = { enabled: false };
      await writeFile(file, JSON.stringify(config));
      assert.equal(provision().status, 0);
      assert.deepEqual(JSON.parse(await readFile(file, "utf8")), config);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("checks the selected profile under direnv before macro refresh or packaging", async function () {
    this.timeout(30_000);
    const home = await mkdtemp(path.join(tmpdir(), "desktop-preflight-"));
    const profile = path.join(home, "custom profile");
    const dictionary = path.join(home, "dictionary.vim");
    const marker = path.join(home, "unexpected-start");
    const executable = async (name: string, body: string) =>
      writeFile(path.join(home, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    try {
      for (const directory of [profile, ".pandoc/filters", ".pandoc/templates", "plugin"]) {
        await mkdir(path.resolve(home, directory), { recursive: true });
      }
      await writeFile(path.join(home, ".envrc"), "");
      await writeFile(path.join(home, ".pandoc/justfile"), "");
      await writeFile(path.join(home, ".pandoc/templates/standalone-tikz.tex"), "");
      await writeFile(
        path.join(home, ".pandoc/filters/tikzcd.lua"),
        `-- ZETTLR_TIKZ_RENDER_PROTOCOL = ${TIKZ_RENDER_PROTOCOL}\n-- ZETTLR_TIKZ_FIGURE_JOB = ${TIKZ_FIGURE_JOB}\n`,
      );
      await writeFile(
        path.join(profile, "config.json"),
        JSON.stringify({
          editor: { quickTexFile: dictionary, quickTexPluginDirectory: home },
        }),
      );
      await executable("direnv", 'shift 2; export ZETTLR_AGENT_API_TOKEN=test; exec "$@"');
      for (const tool of ["hyprctl", "uv", ...REQUIRED_COMMANDS.map(({ command }) => command)]) {
        await executable(
          tool,
          [
            'if [ "$1" != --version ]; then touch "$HOME/unexpected-start"; exit 1; fi',
            'echo "pandoc 3.0 built with Pandoc v3.0"',
          ].join("\n"),
        );
      }
      const env = {
        ...process.env,
        HOME: home,
        TERM: "xterm",
        ZETTLR_AGENT_API_TOKEN: "",
        PATH: `${home}:${process.env.PATH}`,
      };
      const boot = spawnSync("scripts/desktop/zettlr-pandoc-boot", [`--data-dir=${profile}`], {
        env,
        encoding: "utf8",
        input: "x",
        timeout: 15_000,
      });
      assert.equal(boot.status, 1, boot.stderr);
      assert.match(boot.stdout, /Desktop preflight failed/);
      assert.ok(boot.stdout.includes(dictionary), boot.stdout);
      assert.doesNotMatch(boot.stdout, /ZETTLR_AGENT_API_TOKEN/);
      assert.equal(existsSync(marker), false);

      await writeFile(dictionary, "");
      await writeFile(path.join(home, "plugin/quicktex.vim"), "");
      await executable("nvim", "echo 'broken plugin' >&2; exit 1");
      const check = () =>
        spawnSync(
          "node_modules/.bin/tsx",
          ["scripts/desktop/preflight.ts", `--data-dir=${profile}`],
          { env, encoding: "utf8" },
        );
      const broken = check();
      assert.equal(broken.status, 1);
      assert.match(broken.stderr, /broken plugin/);
      assert.match(broken.stderr, /ZETTLR_AGENT_API_TOKEN/);
      env.ZETTLR_AGENT_API_TOKEN = "test";
      await executable("nvim", `echo '{"prose":{},"math":{},"excludeChars":[]}'`);
      const empty = check();
      assert.equal(empty.status, 1);
      assert.match(empty.stderr, /exported no QuickTeX expansions/);
      await executable("nvim", `echo '{"prose":{"abc":"text"},"math":{},"excludeChars":[]}'`);
      const ready = check();
      assert.equal(ready.status, 0, ready.stderr);
      await writeFile(
        path.join(profile, "config.json"),
        JSON.stringify({
          editor: { quickTexFile: dictionary, quickTexPluginDirectory: home },
          export: { filters: ["personal.lua"] },
        }),
      );
      const absent = check();
      assert.equal(absent.status, 1);
      assert.match(absent.stderr, /Missing export filter personal.lua/);
      await mkdir(path.join(profile, "lua-filter"));
      await writeFile(path.join(profile, "lua-filter", "personal.lua"), "return {}");
      assert.equal(check().status, 0);
      for (const editor of [
        undefined,
        { quickTexFile: "  ", quickTexPluginDirectory: home },
        { quickTexFile: dictionary, quickTexPluginDirectory: "  " },
      ]) {
        await writeFile(path.join(profile, "config.json"), JSON.stringify({ editor }));
        const missing = check();
        assert.equal(missing.status, 1);
        assert.match(
          missing.stderr,
          /quickTexFile is required|requires editor.quickTexPluginDirectory/,
        );
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
