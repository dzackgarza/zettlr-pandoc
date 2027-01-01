/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the stored lint results
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A result of the document lint is that of a text and of the
 *                  inputs that its run read. It survives a restart, and a
 *                  change of an input makes outdated the results that
 *                  recorded it, and no other. The service runs in the
 *                  process of the spec, with the installed Flowmark.
 *
 * END HEADER
 */

import { deepEqual, equal, notEqual, ok, rejects } from "assert/strict";
import { existsSync } from "fs";
import { mkdir, readFile, rm, utimes, writeFile } from "fs/promises";
import path from "path";
import { derivedStateFile } from "source/app/util/derived-state-database";
import type { DocumentLintRecord } from "source/workspace-service/document-lint/ipc-contract";
import { allowWrites, refuseWrites } from "./database-lock";
import {
  createLintHome,
  type LintHome,
  type LintService,
  openLintService,
  removeLintHome,
} from "./document-lint-service";

const TEXT = "Residue ???\n";

function referenceRules(record: DocumentLintRecord): string[] {
  return record.diagnostics
    .map((diagnostic) => diagnostic.rule)
    .filter((rule) => rule.startsWith("reference/"));
}

/** The labels and the links that the lint of `text` calls missing. */
function missingTargets(text: string, { diagnostics }: DocumentLintRecord): string[] {
  return diagnostics
    .filter(({ rule }) =>
      ["reference/missing-workspace-definition", "link/missing-wikilink-target"].includes(rule),
    )
    .map(({ from, to }) => text.slice(from, to));
}

describe("stored lint results", function () {
  this.timeout(120_000);

  let at: LintHome;
  let notePath: string;
  let services: LintService[];

  async function open(documentPaths = [notePath]): Promise<LintService> {
    const service = await openLintService(at, documentPaths);
    services.push(service);
    return service;
  }

  beforeEach(async function () {
    services = [];
    at = await createLintHome();
    notePath = path.join(at.workspace, "note.md");
    await writeFile(notePath, TEXT);
  });

  afterEach(async function () {
    allowWrites(derivedStateFile(at.userData));
    await Promise.all(services.map(async (service) => await service.close()));
    await removeLintHome(at);
  });

  const styles = (...names: string[]): string => path.join(at.home, ".pandoc", ...names);

  /** Whether the result that was made before is still the present one, after the watch had its time. */
  async function keepsItsResult(service: LintService, before: DocumentLintRecord): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const lookup = await service.known(notePath);
    equal(lookup.current, true);
    equal(lookup.record?.lintedAt, before.lintedAt);
  }

  async function newResult(
    service: LintService,
    documentPath: string,
    before: DocumentLintRecord,
  ): Promise<DocumentLintRecord> {
    const { record } = await service.until(
      documentPath,
      (lookup) => lookup.current && lookup.record?.lintedAt !== before.lintedAt,
    );
    ok(record !== undefined);
    return record;
  }

  it("serves a result after a restart, without a run", async function () {
    const first = await open();
    const linted = await first.current(notePath);
    ok(linted.diagnostics.some(({ rule }) => rule === "document/authorial-residue"));
    await first.close();

    const second = await open();
    deepEqual(await second.known(notePath), { current: true, record: linted });
    equal((await second.ask(notePath, TEXT)).lintedAt, linted.lintedAt);
    deepEqual(second.tasks, []);
  });

  it("takes the results of the file of an earlier version once, and lints them again", async function () {
    const legacyFile = path.join(at.userData, "document-lint-cache.json");
    const earlier: DocumentLintRecord = {
      revision: "of another text",
      lintedAt: "2026-01-01T00:00:00.000Z",
      diagnostics: [],
      complete: true,
    };
    await writeFile(legacyFile, JSON.stringify({ entries: { [notePath]: earlier } }));
    const service = await open();
    deepEqual(await service.known(notePath), { current: false, record: earlier });
    equal(existsSync(legacyFile), false);
    notEqual((await service.current(notePath)).lintedAt, earlier.lintedAt);
  });

  it("makes a database that cannot be read again", async function () {
    await writeFile(derivedStateFile(at.userData), "no database ".repeat(100));
    const first = await open();
    const linted = await first.current(notePath);
    await first.close();
    deepEqual((await (await open()).known(notePath)).record, linted);
  });

  it("gives the cause of a refused write to each reader and to the shutdown, and writes after a retry", async function () {
    const service = await open([]);
    refuseWrites(derivedStateFile(at.userData));
    await service.index(notePath);
    const refused = /Could not write the lint results to .*derived-state\.sqlite: /;
    await rejects(service.current(notePath), refused);
    await rejects(service.ask(notePath, TEXT), refused);
    await rejects(service.edit(notePath, TEXT), refused);
    await rejects(
      service.problems(() => {}, new AbortController().signal),
      refused,
    );

    allowWrites(derivedStateFile(at.userData));
    await service.invoke({ command: "retry" });
    const { record, current } = await service.known(notePath);
    equal(current, true);
    await service.close();
    deepEqual((await (await open()).known(notePath)).record, record);
  });

  it("stops with the cause when the last results could not be written", async function () {
    const service = await open([]);
    refuseWrites(derivedStateFile(at.userData));
    await service.index(notePath);
    await rejects(service.current(notePath));
    await rejects(service.close(), /Could not write the lint results/);
  });

  it("lints a document again that was edited on the disk", async function () {
    const service = await open();
    const linted = await service.current(notePath);
    await service.write("note.md", "A clean sentence.\n");
    const stale = await service.known(notePath);
    equal(stale.current, false);
    equal(stale.record?.lintedAt, linted.lintedAt);
    const fresh = await newResult(service, notePath, linted);
    ok(fresh.diagnostics.every(({ rule }) => rule !== "document/authorial-residue"));
  });

  it("keeps a result when the macro sources are written again with the same bytes", async function () {
    const first = await open();
    const linted = await first.current(notePath);
    const later = new Date(Date.now() + 60_000);
    const rewrite = async (): Promise<void> => {
      for (const file of [
        styles("styles", "macros", "base.tex"),
        styles("templates", "css", "mathjax-macros.json"),
      ]) {
        await writeFile(file, await readFile(file));
        await utimes(file, later, later);
      }
    };
    await rewrite();
    await keepsItsResult(first, linted);
    await first.close();
    await rewrite();
    await keepsItsResult(await open(), linted);
  });

  it("lints again after a change of each file that the authoring rules come from", async function () {
    await mkdir(styles("filters"));
    const service = await open();
    let linted = await service.current(notePath);
    for (const [file, content] of [
      [styles("filters", "authoring.py"), "# installed\n"],
      [styles("filters", "authoring.json"), '{"theorems":[]}'],
      [styles("filters", "citation-forms.json"), '[{"key":"AW71"}]'],
      [styles("filters", "citation-forms.json"), '[{"key":"AW72"}]'],
      [styles("styles", "macros", "base.tex"), "\\newcommand{\\QQ}{\\mathbb{Q}}\n"],
      [path.join(at.workspace, ".flowmark.toml"), ""],
    ]) {
      await writeFile(file, content);
      try {
        linted = await newResult(service, notePath, linted);
      } catch (error) {
        throw new Error(`No new lint after the change of ${file}`, { cause: error });
      }
    }
  });

  it("lints again after a change of the library only the document that it concerns", async function () {
    const library = path.join(at.root, "library.bib");
    const entry = (key: string): string =>
      `@book{${key}, author = {Nikulin}, title = {${key}}, year = 1980}\n`;
    const missing = (record: DocumentLintRecord): unknown[] =>
      record.diagnostics
        .filter(({ rule }) => rule === "citation/missing-bibliography-entry")
        .map(({ data }) => data?.key);
    await writeFile(library, entry("nikulin1980"));
    at.config.export.cslLibrary = library;
    const citingPath = path.join(at.workspace, "citing.md");
    const wantingPath = path.join(at.workspace, "wanting.md");
    await writeFile(notePath, "See @fig:roots.\n");
    await writeFile(citingPath, "See @nikulin1980.\n");
    await writeFile(wantingPath, "See @nikulin1980 and @huybrechts2016.\n");
    const paths = [notePath, citingPath, wantingPath];
    const first = await open(paths);
    const note = await first.current(notePath);
    const citing = await first.current(citingPath);
    const wanting = await first.current(wantingPath);
    deepEqual(missing(citing), []);
    deepEqual(missing(wanting), ["huybrechts2016"]);

    await writeFile(library, entry("nikulin1980") + entry("huybrechts2016"));
    const complete = await newResult(first, wantingPath, wanting);
    deepEqual(missing(complete), []);
    equal((await first.known(citingPath)).record?.lintedAt, citing.lintedAt);
    equal((await first.known(notePath)).record?.lintedAt, note.lintedAt);
    await first.close();

    await writeFile(library, entry("huybrechts2016"));
    const second = await open(paths);
    deepEqual(missing(await newResult(second, citingPath, citing)), ["nikulin1980"]);
    deepEqual(missing(await newResult(second, wantingPath, complete)), ["nikulin1980"]);
    deepEqual(await second.known(notePath), { current: true, record: note });
  });

  it("finds a changed macro source after a restart", async function () {
    const first = await open();
    const linted = await first.current(notePath);
    await first.close();
    await writeFile(styles("styles", "macros", "more.tex"), "\\newcommand{\\QQ}{\\mathbb{Q}}\n");
    const second = await open();
    equal((await second.known(notePath)).current, false);
    await newResult(second, notePath, linted);
  });

  it("gives other fixes when the map of retired aliases changes, also with the same modification time", async function () {
    const aliasPath = styles("styles", "shortcuts.json");
    const timestamp = new Date("2026-01-01T00:00:00Z");
    const writeAliases = async (aliases: unknown): Promise<void> => {
      await writeFile(aliasPath, JSON.stringify(aliases));
      await utimes(aliasPath, timestamp, timestamp);
    };
    const finding = (record: DocumentLintRecord) => {
      const found = record.diagnostics.find(
        ({ rule, data }) => rule === "tex/unknown-command" && data?.command === "\\cA",
      );
      ok(found !== undefined);
      return found;
    };
    await writeFile(notePath, "Let $\\cA$ be a set.\n");
    await writeAliases({ cA: "mca" });
    const first = await open();
    const single = await first.current(notePath);
    equal(finding(single).fix?.replacement, "\\mca");
    await first.close();

    await writeAliases({ cA: ["mca", "mcb"] });
    const second = await open();
    const ambiguous = await newResult(second, notePath, single);
    equal(finding(ambiguous).fix, undefined);
    deepEqual(
      finding(ambiguous).suggestions?.map(({ replacement }) => replacement),
      ["\\mca", "\\mcb"],
    );

    await writeAliases({ cA: ["mca", "mcc"] });
    deepEqual(
      finding(await newResult(second, notePath, ambiguous)).suggestions?.map(
        ({ replacement }) => replacement,
      ),
      ["\\mca", "\\mcc"],
    );
  });

  it("has no result while the required map of aliases is missing or unreadable", async function () {
    const aliasPath = styles("styles", "shortcuts.json");
    const service = await open();
    await service.current(notePath);
    await rm(aliasPath);
    const missing = await service.until(notePath, ({ failure }) => failure !== undefined);
    ok(missing.failure?.message.includes("macro aliases") === true, missing.failure?.message);
    await mkdir(aliasPath);
    const unreadable = await service.ask(notePath, TEXT);
    equal(unreadable.complete, false);
    ok(unreadable.diagnostics.some(({ message }) => message.includes("macro aliases")));
  });

  it("lints a document again when a file of one of its figures changes, and no other document", async function () {
    const drawing = path.join(at.workspace, "square.tikz");
    const drawn = "\\begin{tikzcd}\nA \\arrow[r] & B\n\\end{tikzcd}\n";
    const broken = drawn.replace("B", "B \\thisMacroDoesNotExist");
    const talkPath = path.join(at.workspace, "talk.md");
    const compileErrors = (record: DocumentLintRecord): string[] =>
      record.diagnostics
        .filter(({ rule }) => rule === "tikz/compile-error")
        .map(({ message }) => message);
    await writeFile(drawing, drawn);
    await writeFile(talkPath, "A square.\n\n\\input{square.tikz}\n");
    await writeFile(notePath, "\\begin{tikzcd}\nC \\arrow[r] & D\n\\end{tikzcd}\n\nResidue ???\n");

    const first = await open([notePath, talkPath]);
    const note = await first.current(notePath);
    const talk = await first.current(talkPath);
    deepEqual(compileErrors(talk), []);

    await writeFile(drawing, broken);
    const failing = await newResult(first, talkPath, talk);
    equal(compileErrors(failing).length, 1);
    await writeFile(drawing, drawn);
    const repaired = await newResult(first, talkPath, failing);
    deepEqual(compileErrors(repaired), []);
    await keepsItsResult(first, note);
    await first.close();

    // Nothing asks for a figure after the restart, and a change still counts.
    const second = await open([notePath, talkPath]);
    equal((await second.current(talkPath)).lintedAt, repaired.lintedAt);
    await writeFile(drawing, broken);
    const again = await newResult(second, talkPath, repaired);
    equal(compileErrors(again).length, 1);
    await second.close();

    await writeFile(drawing, drawn);
    const third = await open([notePath, talkPath]);
    deepEqual(compileErrors(await newResult(third, talkPath, again)), []);
    await keepsItsResult(third, note);
  });

  it("lints only the document again that refers to a new label", async function () {
    const citingPath = path.join(at.workspace, "citing.md");
    await writeFile(citingPath, "The argument uses @thm:main.\n");
    const service = await open([notePath, citingPath]);
    const unconcerned = await service.current(notePath);
    const undefinedLabel = await service.current(citingPath);
    deepEqual(referenceRules(undefinedLabel), ["reference/missing-workspace-definition"]);

    await service.write(
      "defining.md",
      "::: {.theorem #thm:main}\nEvery such lattice is unimodular.\n:::\n",
    );
    deepEqual(referenceRules(await newResult(service, citingPath, undefinedLabel)), []);
    equal((await service.current(notePath)).lintedAt, unconcerned.lintedAt);
  });

  it("calls no label and no link missing while files of the workspace are still being read", async function () {
    const citingPath = path.join(at.workspace, "citing.md");
    const citing = "By @thm:late and @thm:nowhere, as in [[late]] and [[nowhere]].\n";
    const missing = (record: DocumentLintRecord): string[] => missingTargets(citing, record);
    await writeFile(citingPath, citing);
    const service = await open([notePath]);
    service.reading = true; // The author opened another folder.
    await service.index(citingPath);
    const unfinished = await service.current(citingPath);
    deepEqual(missing(unfinished), []);

    await service.write("late.md", "::: {.theorem #thm:late}\nIt holds.\n:::\n");
    service.reading = false;
    service.lint.workspaceIndexed();
    await service.until(
      citingPath,
      ({ current, record }) => current && record !== undefined && missing(record).length > 0,
    );
    deepEqual(missing(await service.current(citingPath)), ["@thm:nowhere", "nowhere"]);
  });

  it("reports a reference to a block of another document whose ID has an unknown prefix", async function () {
    const citingPath = path.join(at.workspace, "citing.md");
    await writeFile(citingPath, "The argument uses @q:main.\n");
    const service = await open([citingPath]);
    const unknown = await service.current(citingPath);
    deepEqual(referenceRules(unknown), []);

    const definingPath = await service.write(
      "defining.md",
      "::: {.question #q:main}\nIs every such lattice unimodular?\n:::\n",
    );
    const mismatch = ["reference/class-family-mismatch"];
    deepEqual(referenceRules(await service.current(definingPath)), mismatch);
    const reported = await newResult(service, citingPath, unknown);
    deepEqual(referenceRules(reported), mismatch);
    ok(!reported.diagnostics.some(({ rule }) => rule.startsWith("citation/")));
  });

  it("reports a label that two documents define in each of them, until one is removed", async function () {
    const definition = "::: {.theorem #thm:main}\nEvery such lattice is unimodular.\n:::\n";
    await writeFile(notePath, definition);
    const service = await open();
    const alone = await service.current(notePath);
    deepEqual(referenceRules(alone), []);

    const secondPath = await service.write("second.md", definition);
    const twice = await newResult(service, notePath, alone);
    for (const record of [twice, await service.current(secondPath)]) {
      deepEqual(referenceRules(record), ["reference/duplicate-workspace-definition"]);
    }

    service.unlisted(secondPath);
    deepEqual(referenceRules(await newResult(service, notePath, twice)), []);
    deepEqual(await service.known(secondPath), { current: false });
  });

  it("forgets the result of a document that left the workspace while the application was closed", async function () {
    const first = await open();
    await first.current(notePath);
    await first.close();
    await (await open([])).close();
    equal((await (await open()).known(notePath)).record, undefined);
  });
});
