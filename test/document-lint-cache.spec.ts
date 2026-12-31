// This side-effect import must run before any main-process module import. It
// installs the headless Electron module shim that those imports consume.
import "./headless-electron-harness.cjs";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { ReferenceIndex } from "@dzack/pandoc-editor/references/reference-index";
import { strict as assert } from "assert";
import { existsSync } from "fs";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import DocumentLintProvider from "source/app/service-providers/document-lint";
import LogProvider from "source/app/service-providers/log";
import { derivedStateFile } from "source/app/util/derived-state-database";
import { isSqliteError } from "source/app/util/sqlite-database";
import { allowWrites, refuseWrites } from "./database-lock";
import { authorTikzFigures } from "./lint-tikz-figures";

const SQLITE_BUSY = 5;

/** The SQLite result code that an error of the provider names as its cause. */
function databaseErrorCode(failure: unknown): number {
  assert.ok(failure instanceof Error, "the provider rejects with an error");
  assert.ok(isSqliteError(failure.cause), "the error names the error of the database");
  return failure.cause.errcode;
}

const TIKZ_SETTINGS = {
  dataDir: path.join(__dirname, "../packages/tikz-render/test/fixtures/tikz-data"),
  figuresDir: "",
};

describe("document lint cache", function () {
  this.timeout(120_000);

  let root: string;
  let home: string;
  let userDataDirectory: string;
  let documentPath: string;
  const providers: DocumentLintProvider[] = [];
  const text = "Residue ???\n";

  function createProvider(references?: ReferenceIndex): DocumentLintProvider {
    const provider = new DocumentLintProvider({
      log: new LogProvider(),
      config: {
        get: () => ({
          export: { cslLibrary: "" },
          zkn: { linkFormat: "link|title" },
          editor: { lint: { flowmark: { timeoutMs: 60_000 } } },
        }),
      },
      buffers: { readMarkdownBufferContent: () => undefined, lastEditorInputAt: () => 0 },
      references,
      tikzFigures: authorTikzFigures(TIKZ_SETTINGS, home, userDataDirectory),
      homeDirectory: home,
      env: {},
      userDataDirectory,
    });
    providers.push(provider);
    return provider;
  }

  async function restarted(provider: DocumentLintProvider): Promise<DocumentLintProvider> {
    await provider.shutdown();
    const next = createProvider();
    await next.boot();
    return next;
  }

  async function currentLookup(provider: DocumentLintProvider, source: string) {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const [lookup] = await provider.lookup([{ path: documentPath, text: source }]);
      if (lookup.current) {
        return lookup;
      }
      assert.ok(
        Date.now() < deadline,
        "the background linter did not bring the document up to date",
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(os.tmpdir(), "zettlr-document-lint-cache-"));
    home = path.join(root, "home");
    userDataDirectory = path.join(root, "user-data");
    documentPath = path.join(root, "workspace", "note.md");
    await mkdir(path.join(home, ".pandoc", "styles", "macros"), { recursive: true });
    await writeFile(path.join(home, ".pandoc", "styles", "shortcuts.json"), "{}");
    await mkdir(path.join(home, ".pandoc", "templates", "css"), { recursive: true });
    await mkdir(userDataDirectory);
    await mkdir(path.dirname(documentPath));
    await writeFile(
      path.join(home, ".pandoc", "styles", "macros", "base.tex"),
      "\\newcommand{\\ZZ}{\\mathbb{Z}}\n",
    );
    await writeFile(
      path.join(home, ".pandoc", "templates", "css", "mathjax-macros.json"),
      JSON.stringify({ ZZ: "\\mathbb{Z}" }),
    );
    await writeFile(
      path.join(home, ".pandoc", "templates", "standalone-tikz.tex"),
      "\\documentclass{standalone}\n\\begin{document}\n$body$\n\\end{document}\n",
    );
    await writeFile(documentPath, text);
  });

  afterEach(async function () {
    for (const provider of providers.splice(0)) {
      await provider.shutdown();
    }
    await rm(root, { recursive: true, force: true });
  });

  it("serves a persisted result after a restart without linting again", async function () {
    const first = createProvider();
    await first.boot();
    const linted = await first.lint(documentPath, text);
    assert.ok(
      linted.diagnostics.some((diagnostic) => diagnostic.rule === "document/authorial-residue"),
    );

    const second = await restarted(first);
    const [lookup] = await second.lookup([{ path: documentPath, text }]);
    assert.equal(lookup.current, true);
    assert.equal(lookup.record?.lintedAt, linted.lintedAt);
    assert.deepEqual(lookup.record?.diagnostics, linted.diagnostics);
    assert.equal((await second.lint(documentPath, text)).lintedAt, linted.lintedAt);
  });

  it("takes the results of the JSON file of an earlier version and removes the file", async function () {
    const first = createProvider();
    await first.boot();
    const linted = await first.lint(documentPath, text);
    await first.shutdown();
    // The profile of the earlier version: its JSON file and no database.
    await rm(userDataDirectory, { recursive: true });
    await mkdir(userDataDirectory);
    const legacyFile = path.join(userDataDirectory, "document-lint-cache.json");
    await writeFile(legacyFile, JSON.stringify({ entries: { [documentPath]: linted } }));

    const second = createProvider();
    await second.boot();
    const [lookup] = await second.lookup([{ path: documentPath, text }]);
    assert.equal(lookup.current, true);
    assert.deepEqual(lookup.record, linted);
    assert.equal(existsSync(legacyFile), false);
  });

  it("makes a database that cannot be read again", async function () {
    await writeFile(derivedStateFile(userDataDirectory), "no database ".repeat(100));
    const first = createProvider();
    await first.boot();
    const linted = await first.lint(documentPath, text);
    const second = await restarted(first);
    const [lookup] = await second.lookup([{ path: documentPath, text }]);
    assert.deepEqual(lookup.record, linted);
  });

  it("reports a background cache write failure to cache readers and shutdown", async function () {
    const provider = createProvider();
    await provider.boot();
    // The database exists from the first read of it.
    await provider.lookup([{ path: documentPath, text }]);
    refuseWrites(derivedStateFile(userDataDirectory));
    await provider.lint(documentPath, text);

    const deadline = Date.now() + 10_000;
    let failure: unknown;
    while (failure === undefined) {
      assert.ok(Date.now() < deadline, "the failed cache write was not reported to readers");
      await new Promise((resolve) => setTimeout(resolve, 100));
      failure = await provider.lookup([{ path: documentPath, text }]).then(
        () => undefined,
        (error: unknown) => error,
      );
    }
    assert.equal(databaseErrorCode(failure), SQLITE_BUSY);

    await assert.rejects(provider.shutdown(), (error: unknown) => {
      assert.equal(databaseErrorCode(error), SQLITE_BUSY);
      return true;
    });
    allowWrites(derivedStateFile(userDataDirectory));
    providers.splice(providers.indexOf(provider), 1);
  });

  it("keeps a persisted result when a restart writes the same macro sources again", async function () {
    const first = createProvider();
    await first.boot();
    const linted = await first.lint(documentPath, text);
    await first.shutdown();

    // The launcher regenerates the macro projection before each start: the
    // same bytes, a new modification time.
    const later = new Date(Date.now() + 60_000);
    for (const file of [
      path.join(home, ".pandoc", "styles", "macros", "base.tex"),
      path.join(home, ".pandoc", "templates", "css", "mathjax-macros.json"),
    ]) {
      await writeFile(file, await readFile(file));
      await utimes(file, later, later);
    }

    const second = createProvider();
    await second.boot();
    const [lookup] = await second.lookup([{ path: documentPath, text }]);
    assert.equal(lookup.current, true);
    assert.equal(lookup.record?.lintedAt, linted.lintedAt);
  });

  it("reports a document edited on disk as outdated and relints it in the background", async function () {
    const provider = createProvider();
    await provider.boot();
    const linted = await provider.lint(documentPath, text);

    const edited = "A clean sentence.\n";
    await writeFile(documentPath, edited);
    const [stale] = await provider.lookup([{ path: documentPath, text: edited }]);
    assert.equal(stale.current, false);
    assert.equal(stale.record?.lintedAt, linted.lintedAt);

    const fresh = await currentLookup(provider, edited);
    assert.notEqual(fresh.record?.lintedAt, linted.lintedAt);
    assert.ok(
      fresh.record?.diagnostics.every(
        (diagnostic) => diagnostic.rule !== "document/authorial-residue",
      ),
    );
  });

  it("invalidates saved results when Pandoc changes the language or citation mapping", async function () {
    const filters = path.join(home, ".pandoc", "filters");
    await mkdir(filters, { recursive: true });
    const provider = createProvider();
    await provider.boot();
    await provider.lint(documentPath, text);
    for (const [name, content] of [
      ["authoring.py", "# installed\n"],
      ["authoring.json", '{"theorems":[]}'],
      ["citation-forms.json", '[{"key":"AW71"}]'],
      ["citation-forms.json", '[{"key":"AW72"}]'],
    ]) {
      const file = path.join(filters, name);
      await writeFile(file, content);
      const [changed] = await provider.lookup([{ path: documentPath, text }]);
      assert.equal(changed.current, false, name);
      await currentLookup(provider, text);
      await writeFile(file, content);
      const [same] = await provider.lookup([{ path: documentPath, text }]);
      assert.equal(same.current, true, name);
    }
  });

  it("reports a result as outdated when a macro source or the Flowmark config changes", async function () {
    const provider = createProvider();
    await provider.boot();
    const linted = await provider.lint(documentPath, text);

    await writeFile(
      path.join(home, ".pandoc", "styles", "macros", "base.tex"),
      "\\newcommand{\\ZZ}{\\mathbb{Z}}\n\\newcommand{\\QQ}{\\mathbb{Q}}\n",
    );
    const [afterMacros] = await provider.lookup([{ path: documentPath, text }]);
    assert.equal(afterMacros.current, false);
    const relinted = await currentLookup(provider, text);
    assert.notEqual(relinted.record?.lintedAt, linted.lintedAt);

    await writeFile(path.join(path.dirname(documentPath), ".flowmark.toml"), "");
    const [afterConfig] = await provider.lookup([{ path: documentPath, text }]);
    assert.equal(afterConfig.current, false);
  });

  it("invalidates a persisted retired-alias fix when only the alias map changes", async function () {
    const aliasPath = path.join(home, ".pandoc", "styles", "shortcuts.json");
    const source = "Let $\\cA$ be a set.\n";
    await writeFile(documentPath, source);
    await writeFile(aliasPath, JSON.stringify({ cA: "mca" }));
    const first = createProvider();
    await first.boot();
    const initial = await first.lint(documentPath, source);
    assert.equal(initial.complete, true);
    const alias = initial.diagnostics.find(
      (diagnostic) =>
        diagnostic.rule === "tex/unknown-command" && diagnostic.data?.command === "\\cA",
    );
    assert.equal(alias?.fix?.replacement, "\\mca");
    await first.shutdown();

    await writeFile(aliasPath, JSON.stringify({ cA: ["mca", "mcb"] }));
    const aliasTimestamp = new Date("2026-01-01T00:00:00Z");
    await utimes(aliasPath, aliasTimestamp, aliasTimestamp);
    const second = createProvider();
    await second.boot();
    const [stale] = await second.lookup([{ path: documentPath, text: source }]);
    assert.equal(stale.current, false);
    assert.equal(stale.record?.inputs, initial.inputs);
    const fresh = await currentLookup(second, source);
    assert.notEqual(fresh.record?.inputs, initial.inputs);
    const ambiguous = fresh.record?.diagnostics.find(
      (diagnostic) =>
        diagnostic.rule === "tex/unknown-command" && diagnostic.data?.command === "\\cA",
    );
    assert.ok(ambiguous !== undefined);
    assert.equal(ambiguous.fix, undefined);
    assert.deepEqual(
      ambiguous.suggestions?.map((suggestion) => suggestion.replacement),
      ["\\mca", "\\mcb"],
    );

    await writeFile(aliasPath, JSON.stringify({ cA: ["mca", "mcc"] }));
    await utimes(aliasPath, aliasTimestamp, aliasTimestamp);
    const [outdated] = await second.lookup([{ path: documentPath, text: source }]);
    assert.equal(outdated.current, false);
    const changed = await currentLookup(second, source);
    const updatedAlias = changed.record?.diagnostics.find(
      (diagnostic) => diagnostic.data?.command === "\\cA",
    );
    assert.deepEqual(
      updatedAlias?.suggestions?.map((suggestion) => suggestion.replacement),
      ["\\mca", "\\mcc"],
    );
  });

  it("fails lint when the required alias map is missing or unreadable", async function () {
    const source = "Let $\\cA$ be a set.\n";
    const aliasPath = path.join(home, ".pandoc", "styles", "shortcuts.json");
    await writeFile(documentPath, source);
    await writeFile(aliasPath, JSON.stringify({ cA: "mca" }));
    const provider = createProvider();
    await provider.boot();
    const initial = await provider.lint(documentPath, source);
    assert.equal(initial.complete, true);
    assert.ok(initial.diagnostics.some((finding) => finding.fix?.replacement === "\\mca"));
    await rm(aliasPath);
    const missing = await provider.lint(documentPath, source);
    assert.equal(missing.complete, false);
    assert.ok(missing.diagnostics.some((finding) => finding.message.includes("macro aliases")));
    await mkdir(aliasPath);
    const unreadable = await provider.lint(documentPath, source);
    assert.equal(unreadable.complete, false);
    assert.ok(unreadable.diagnostics.some((finding) => finding.message.includes("macro aliases")));
  });

  function referenceRules(record: { diagnostics: { rule: string }[] }): string[] {
    return record.diagnostics
      .map((diagnostic) => diagnostic.rule)
      .filter((rule) => rule.startsWith("reference/"));
  }

  it("keeps the result of a document that a new workspace label does not concern and lints again a document that refers to the label", async function () {
    const citingPath = path.join(path.dirname(documentPath), "citing.md");
    const citingText = "The argument uses @thm:main.\n";
    const definingPath = path.join(path.dirname(documentPath), "defining.md");
    const definingText = "::: {.theorem #thm:main}\nEvery such lattice is unimodular.\n:::\n";
    await writeFile(citingPath, citingText);
    const references = new ReferenceIndex();
    references.applySavedSnapshot(extractReferences(documentPath, text));
    references.applySavedSnapshot(extractReferences(citingPath, citingText));
    const provider = createProvider(references);
    await provider.boot();
    const unconcerned = await provider.lint(documentPath, text);
    const undefinedLabel = await provider.lint(citingPath, citingText);
    assert.deepEqual(referenceRules(undefinedLabel), ["reference/missing-workspace-definition"]);

    await writeFile(definingPath, definingText);
    references.applySavedSnapshot(extractReferences(definingPath, definingText));
    const [kept, outdated] = await provider.lookup([
      { path: documentPath, text },
      { path: citingPath, text: citingText },
    ]);
    assert.equal(kept.current, true);
    assert.equal(kept.record?.lintedAt, unconcerned.lintedAt);
    assert.equal(outdated.current, false);

    const definedLabel = await provider.lint(citingPath, citingText);
    assert.notEqual(definedLabel.lintedAt, undefinedLabel.lintedAt);
    assert.deepEqual(referenceRules(definedLabel), []);
  });

  it("reports a label that two workspace documents define in each of them", async function () {
    const secondPath = path.join(path.dirname(documentPath), "second.md");
    const definition = "::: {.theorem #thm:main}\nEvery such lattice is unimodular.\n:::\n";
    await writeFile(documentPath, definition);
    await writeFile(secondPath, definition);
    const references = new ReferenceIndex();
    references.applySavedSnapshot(extractReferences(documentPath, definition));
    const provider = createProvider(references);
    await provider.boot();
    assert.deepEqual(referenceRules(await provider.lint(documentPath, definition)), []);

    references.applySavedSnapshot(extractReferences(secondPath, definition));
    for (const definingPath of [documentPath, secondPath]) {
      assert.deepEqual(
        referenceRules(await provider.lint(definingPath, definition)),
        ["reference/duplicate-workspace-definition"],
        definingPath,
      );
    }
  });
});
