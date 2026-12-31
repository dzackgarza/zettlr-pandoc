/**
 * Citeproc rendering invariants.
 *
 * A CSL item that exists in the selected database must either produce a real
 * citation/bibliography form or raise a contextual rendering error. Sentinel
 * strings such as [NO_PRINTED_FORM] are never valid renderer output.
 */

// Installs process-wide test doubles; it must load before the modules that read them.
import "./headless-electron-harness.cjs";
import { setTimeout as wait } from "node:timers/promises";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import CiteprocProvider, {
  type CiteprocConfig,
  CiteprocRenderInvariantError,
} from "source/app/service-providers/citeproc";
import { CitationForms } from "source/app/service-providers/citeproc/util/citation-forms";
import LogProvider from "source/app/service-providers/log";
import { DATABASE_LOADER_THREAD } from "./citeproc-loader-thread";
import { userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";

const CHICAGO_STYLE = path.resolve("static", "csl-styles", "chicago-author-date.csl");

const AW71_BIB = `@article{AW71,
  title = {Degenerate {{Fibers}} and {{Stable Reduction}} of {{Curves}}},
  author = {Artin, M. and Winters, G.},
  year = 1971,
  journal = {Topology},
  volume = {10},
  pages = {373--383},
  doi = {10.1016/0040-9383(71)90028-0},
}
`;

function style(
  citationFormat: string,
  citationBody: string,
  bibliographyBody = '<text variable="title"/>',
): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info>
    <title>Invariant test style</title>
    <id>https://example.invalid/styles/invariant-test</id>
    <link href="https://example.invalid/styles/invariant-test" rel="self"/>
    <updated>2026-09-19T00:00:00+00:00</updated>
    <category citation-format="${citationFormat}"/>
  </info>
  <citation><layout prefix="[" suffix="]">${citationBody}</layout></citation>
  <bibliography><layout>${bibliographyBody}</layout></bibliography>
</style>`;
}

function config(stylePath: string): CiteprocConfig {
  return {
    on: () => {},
    get: () => ({ appLang: "en-US", export: { cslLibrary: "", cslStyle: stylePath } }),
  };
}

describe("Citeproc printable-form invariant", function () {
  let directory: string;
  let libraryPath: string;
  let labelStylePath: string;
  let impossibleStylePath: string;
  let impossibleBibliographyStylePath: string;
  const log = new LogProvider();

  before(function () {
    directory = mkdtempSync(path.join(os.tmpdir(), "zettlr-citeproc-invariant-"));
    libraryPath = path.join(directory, "references.bib");
    labelStylePath = path.join(directory, "label.csl");
    impossibleStylePath = path.join(directory, "impossible.csl");
    impossibleBibliographyStylePath = path.join(directory, "impossible-bibliography.csl");
    writeFileSync(libraryPath, AW71_BIB);
    writeFileSync(labelStylePath, style("label", '<text variable="citation-label"/>'));
    writeFileSync(impossibleStylePath, style("author-date", '<text variable="genre"/>'));
    writeFileSync(
      impossibleBibliographyStylePath,
      style("label", '<text variable="citation-label"/>', '<text variable="genre"/>'),
    );
    rmSync(path.join(userData, "citeproc-cache"), { recursive: true, force: true });
  });

  after(function () {
    rmSync(directory, { recursive: true, force: true });
  });

  async function providerFor(stylePath: string, forms?: CitationForms): Promise<CiteprocProvider> {
    const provider = new CiteprocProvider(
      log,
      config(stylePath),
      path.resolve("static", "csl-locales"),
      DATABASE_LOADER_THREAD,
      forms,
    );
    await provider.boot();
    await provider.synchronizeDatabases([libraryPath]);
    return provider;
  }

  it("identifies the selected record and shadowed source under a shared key", async () => {
    const pin = path.join(directory, "publication.bib");
    writeFileSync(pin, AW71_BIB.replace("Degenerate", "Pinned"));
    const provider = await providerFor(labelStylePath);
    try {
      await provider.synchronizeDatabases([pin, libraryPath]);
      const sources = [libraryPath, pin];
      assert.deepEqual(provider.citationSources(sources, "AW71"), {
        work: "AW71",
        selected: libraryPath,
        alternatives: [pin],
      });
      assert.match(String(provider.getItem(sources, "AW71")?.title), /Degenerate/);
      assert.match(String(provider.getItem(pin, "AW71")?.title), /Pinned/);
      const hover = await invokeMain("citeproc-provider", {
        command: "get-citation-preview",
        payload: { database: [pin, libraryPath, pin], citations: ["AW71", "AW71"] },
      });
      assert.deepEqual(hover?.sources, [
        { work: "AW71", selected: pin, alternatives: [libraryPath] },
      ]);
      assert.match(hover?.bibliography[1].join("") ?? "", /Pinned/);
    } finally {
      await provider.shutdown();
    }
  });

  it("uses the Pandoc catalog for lookup, linked preview and a single bibliography entry", async function () {
    const file = path.join(directory, "citation-forms.json");
    writeFileSync(
      file,
      JSON.stringify([
        {
          pattern: "^part[-]([A-Z][0-9])$",
          key: "AW71",
          label: "Part ",
          url: "https://example.org/p/",
        },
      ]),
    );
    const provider = await providerFor(labelStylePath, new CitationForms(file));
    try {
      const keys = ["part-A1", "part-A2"];
      assert.deepEqual(provider.missingCitekeys(libraryPath, [...keys, "part-A12"]), ["part-A12"]);
      assert.equal(provider.getItem(libraryPath, keys[0]), provider.getItem(libraryPath, "AW71"));
      assert.equal(provider.getCitation(libraryPath, [{ id: "part-a1" }]), undefined);
      const items = keys.map((id) => ({ id }));
      const html = provider.getCitation(libraryPath, items);
      assert.ok(html?.includes('[<a href="https://example.org/p/A1">Part A1</a>]'));
      assert.ok(html?.includes('[<a href="https://example.org/p/A2">Part A2</a>]'));
      assert.deepEqual(
        items.map((item) => item.id),
        keys,
      );
      assert.deepEqual(
        provider.makeBibliography(libraryPath, keys),
        provider.makeBibliography(libraryPath, ["AW71"]),
      );
    } finally {
      await provider.shutdown();
    }
  });

  it("reloads the work and link pattern in an already running provider", async () => {
    const file = path.join(directory, "reload-forms.json");
    const form = {
      pattern: "^part[-]([A-Z][0-9])$",
      key: "missing",
      label: "P ",
      url: "https://example.org/",
    };
    writeFileSync(file, JSON.stringify([form]));
    const provider = await providerFor(labelStylePath, new CitationForms(file));
    try {
      assert.deepEqual(provider.missingCitekeys(libraryPath, ["part-A1"]), ["part-A1"]);
      writeFileSync(
        file,
        JSON.stringify([{ ...form, key: "AW71", pattern: "^item[-]([A-Z][0-9])$" }]),
      );
      const deadline = Date.now() + 10000;
      while (provider.missingCitekeys(libraryPath, ["item-A1"]).length && Date.now() < deadline) {
        await wait(50);
      }
      assert.deepEqual(provider.missingCitekeys(libraryPath, ["part-A1", "item-A1"]), ["part-A1"]);
      assert.equal(provider.getItem(libraryPath, "item-A1"), provider.getItem(libraryPath, "AW71"));
    } finally {
      await provider.shutdown();
    }
  });

  it("uses ordinary citation mode for a label style even when Markdown source is narrative", async function () {
    const provider = await providerFor(labelStylePath);
    try {
      const rendered = provider.getCitation(libraryPath, [{ id: "AW71" }], true);
      assert.equal(rendered, "[AW71]");
      assert.doesNotMatch(rendered ?? "", /NO_PRINTED_FORM|no printed form/i);
    } finally {
      await provider.shutdown();
    }
  });

  it("keeps native composite rendering for an author-date style", async function () {
    const provider = await providerFor(CHICAGO_STYLE);
    try {
      const rendered = provider.getCitation(libraryPath, [{ id: "AW71" }], true);
      assert.equal(rendered, "Artin and Winters (1971)");
    } finally {
      await provider.shutdown();
    }
  });

  it("throws contextual failure when a valid item has no printable citation form", async function () {
    const provider = await providerFor(impossibleStylePath);
    try {
      assert.throws(
        () => provider.getCitation(libraryPath, [{ id: "AW71" }], true),
        (error: unknown) => {
          assert.ok(error instanceof CiteprocRenderInvariantError);
          assert.match(error.message, /AW71/);
          assert.match(error.message, /impossible\.csl/);
          assert.doesNotMatch(error.message, /returned.*NO_PRINTED_FORM/);
          return true;
        },
      );
    } finally {
      await provider.shutdown();
    }
  });

  it("throws contextual failure when a bibliography item has no printable form", async function () {
    const provider = await providerFor(impossibleBibliographyStylePath);
    try {
      assert.throws(
        () => provider.makeBibliography(libraryPath, ["AW71"]),
        (error: unknown) => {
          assert.ok(error instanceof CiteprocRenderInvariantError);
          assert.match(error.message, /AW71/);
          assert.match(error.message, /impossible-bibliography\.csl/);
          return true;
        },
      );
    } finally {
      await provider.shutdown();
    }
  });

  it("rejects impossible output over async IPC instead of returning a sentinel", async function () {
    const provider = await providerFor(impossibleStylePath);
    try {
      await assert.rejects(
        invokeMain("citeproc-provider", {
          command: "get-citation",
          payload: { database: libraryPath, citations: [{ id: "AW71" }], composite: true },
        }),
        /CiteprocRenderInvariantError.*AW71/,
      );
    } finally {
      await provider.shutdown();
    }
  });
});
