/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the requests of the document lint
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What an editor, the Problems view, the Fix all command and
 *                  an agent get from the document lint while the workspace is
 *                  linted: a request ends when its own work ends, and a run
 *                  that no one needs any more ends too.
 *
 * END HEADER
 */

import type { ExternalDiagnostic } from "@common/diagnostics/external-linter";
import type { WorkspaceLintPartialResult } from "@common/language-server/diagnostics";
import { pathOfFileUri } from "@common/language-server/file-uri";
import { problemRow } from "@common/modules/language-client/problem-row";
import type { ProblemRow } from "@dts/common/problems";
import { deepEqual, equal, ok, rejects } from "assert/strict";
import { writeFile } from "fs/promises";
import path from "path";
import {
  createLintHome,
  type LintHome,
  type LintService,
  openLintService,
  openUnindexedLintService,
  removeLintHome,
} from "./document-lint-service";

const TEXT = "Residue ???\n";
const CLEAN = "A clean sentence.\n";
/** A retired macro name, whose fix is the present one. */
const FIXABLE = "Let $\\cA$ be a set.\n";

const RESIDUE = "document/authorial-residue";

function hasRule(shown: ExternalDiagnostic[] | undefined, rule: string): boolean {
  ok(shown !== undefined, "the editor has an answer about its text");
  return shown.some(({ source }) => source === `Flowmark (${rule})`);
}

/** What the Problems view has of the workspace. */
class Problems {
  readonly rows = new Map<string, ProblemRow>();
  readonly results: WorkspaceLintPartialResult[] = [];
  private readonly closing = new AbortController();
  private readonly end: Promise<never>;

  constructor(service: LintService) {
    this.end = service.problems((result) => {
      this.results.push(result);
      for (const report of result.items) {
        const row = problemRow(report);
        if (row === undefined) {
          this.rows.delete(pathOfFileUri(report.uri));
        } else {
          this.rows.set(row.path, row);
        }
      }
    }, this.closing.signal);
    this.end.catch(() => {});
  }

  async until(holds: () => boolean): Promise<void> {
    while (!holds()) {
      await Promise.race([this.end, new Promise((resolve) => setTimeout(resolve, 20))]);
    }
  }

  async close(): Promise<void> {
    this.closing.abort(new Error("The view closed"));
    await rejects(this.end, /The view closed/);
  }
}

describe("the requests of the document lint", function () {
  this.timeout(120_000);

  let at: LintHome;
  let notePath: string;
  let service: LintService;

  const places = () => [service.queue.author, service.queue.workspace];
  const waiting = () => places().reduce((sum, queue) => sum + queue.size, 0);
  const pause = () => {
    for (const queue of places()) queue.pause();
  };
  const resume = () => {
    for (const queue of places()) queue.start();
  };

  async function documents(count: number, text: string): Promise<string[]> {
    const paths = Array.from({ length: count }, (_, i) => path.join(at.workspace, `doc${i}.md`));
    await Promise.all(paths.map(async (documentPath) => await writeFile(documentPath, text)));
    return paths;
  }

  beforeEach(async function () {
    at = await createLintHome();
    notePath = path.join(at.workspace, "note.md");
    await writeFile(notePath, TEXT);
    await writeFile(path.join(at.home, ".pandoc", "styles", "shortcuts.json"), '{"cA":"mca"}');
  });

  afterEach(async function () {
    resume();
    await service.close();
    await removeLintHome(at);
  });

  it("ends the background run of a text that was edited, and lints the new text", async function () {
    service = await openLintService(at, []);
    pause();
    await service.index(notePath);
    while (waiting() === 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const edited = service.edit(notePath, CLEAN);
    await service.until(notePath, () => service.tasks[0].settled);
    equal(service.tasks[0].failure, undefined);
    resume();
    ok(!hasRule(await edited, RESIDUE));
    const { record } = await service.until(notePath, ({ current }) => current);
    ok(record !== undefined);
    ok(record.diagnostics.every(({ rule }) => rule !== RESIDUE));
    equal(service.tasks.length, 1, "the run of the editor is that of the workspace");
  });

  it("ends the run of a text that the editor changed, with its place in the queue", async function () {
    service = await openLintService(at, []);
    pause();
    const outdated = service.edit(notePath, TEXT);
    while (waiting() === 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const latest = service.edit(notePath, CLEAN);
    equal(await outdated, undefined);
    resume();
    ok(!hasRule(await latest, RESIDUE));
    deepEqual(service.errors, []);
  });

  it("ends the run of an editor that closes", async function () {
    service = await openLintService(at, []);
    pause();
    const shown = service.edit(notePath, TEXT);
    while (waiting() === 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    service.closeEditor(notePath);
    equal(await shown, undefined);
    resume();
    await Promise.all(places().map(async (queue) => await queue.onIdle()));
    equal((await service.known(notePath)).record, undefined, "no run finished");
    deepEqual(service.errors, []);
  });

  it("gives the lint of an unsaved text of a file, and that of the file after the editor closed", async function () {
    service = await openLintService(at, [notePath]);
    await service.current(notePath);
    await service.edit(notePath, CLEAN);
    const unsaved = await service.current(notePath);
    deepEqual(unsaved.diagnostics, []);
    service.closeEditor(notePath);
    const { record } = await service.until(
      notePath,
      (lookup) => lookup.current && lookup.record?.revision !== unsaved.revision,
    );
    ok(record !== undefined);
    ok(record.diagnostics.some(({ rule }) => rule === RESIDUE));
  });

  it("lints a document without a file and keeps nothing of it", async function () {
    service = await openLintService(at, []);
    const { diagnostics } = await service.ask("", TEXT);
    ok(diagnostics.some(({ rule }) => rule === RESIDUE));
    const problems = new Problems(service);
    await problems.until(() => problems.results.length > 0);
    deepEqual([...problems.rows], []);
    await problems.close();
  });

  it("gives the editor of a document its lint again when a change elsewhere made it outdated", async function () {
    const citing = "The argument uses @thm:main.\n";
    const missing = "reference/missing-workspace-definition";
    await writeFile(notePath, citing);
    service = await openLintService(at, [notePath]);
    ok(hasRule(await service.edit(notePath, citing), missing));
    await service.write("main.md", "::: {.theorem #thm:main}\nIt holds.\n:::\n");
    while (service.refreshes.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    deepEqual(service.refreshes, [notePath]);
    ok(!hasRule(await service.shown(notePath), missing));
  });

  it("finds a reference in TeX whose label is nowhere, and none whose label TeX gives", async function () {
    const citing = "It follows from \\cref{thm:raw,thm:nowhere} and @thm:raw.\n";
    await writeFile(notePath, citing);
    service = await openLintService(at, []);
    await service.write("raw.md", "\\begin{theorem}\\label{thm:raw}\nIt holds.\n\\end{theorem}\n");
    await service.edit(notePath, citing);
    const shown = await service.shown(notePath);
    ok(shown !== undefined);
    const missing = shown.filter(
      ({ source }) => source === "Flowmark (reference/missing-workspace-definition)",
    );
    deepEqual(
      missing.map(({ from, to }) => citing.slice(from, to)),
      ["thm:nowhere", "@thm:raw"],
    );
  });

  it("settles a plan of fixes while the workspace still waits", async function () {
    const others = await documents(60, FIXABLE);
    await writeFile(notePath, FIXABLE);
    service = await openLintService(at, []);
    for (const documentPath of others) {
      await service.index(documentPath);
    }
    await service.index(notePath);
    const plan = await service.invoke({
      command: "plan-fixes",
      payload: { paths: [notePath], open: [] },
    });
    equal(plan.documentsChecked, 1);
    deepEqual(plan.unlinted, []);
    const lookups = await service.invoke({
      command: "results",
      payload: others.map((documentPath) => ({ path: documentPath })),
    });
    ok(
      lookups.some(({ current }) => !current),
      "documents of the workspace still wait",
    );
    const batch = service.tasks.find(({ title }) => title === "Linting workspace documents");
    equal(batch?.settled, false);
  });

  it("plans the fixes of the text of an open editor, and knows the fix of a present result", async function () {
    service = await openLintService(at, [notePath]);
    const plan = await service.invoke({
      command: "plan-fixes",
      payload: { paths: null, open: [{ path: notePath, text: FIXABLE }] },
    });
    equal(plan.documents.length, 1);
    const [{ sourceHash, edits }] = plan.documents;
    await service.write("note.md", FIXABLE);
    await service.current(notePath);
    const [{ from, to, insert }] = edits;
    const request = { documentPath: notePath, sourceHash, from, to, replacement: insert };
    const has = async (payload: typeof request): Promise<boolean> =>
      await service.invoke({ command: "has-current-fix", payload });
    equal(await has(request), true);
    equal(await has({ ...request, replacement: "other" }), false);
    await service.write("note.md", CLEAN);
    equal(await has(request), false);
  });

  it("reports to the Problems view each document once, and then each change", async function () {
    service = await openLintService(at, [notePath]);
    await service.current(notePath);
    const problems = new Problems(service);
    await problems.until(() => problems.rows.size > 0);
    equal(problems.results[0].queueStopped, null);
    const row = problems.rows.get(notePath);
    equal(row?.cause, null);
    equal(row?.document?.state, "current");
    const [finding, ...others] = row?.document?.diagnostics ?? [];
    deepEqual(
      [finding.rule, finding.line, finding.column, finding.from, others],
      [RESIDUE, 1, 9, 8, []],
    );
    equal(row?.document?.counts[finding.severity], 1);

    await new Promise((resolve) => setTimeout(resolve, 500));
    equal(problems.results.length, 1, "nothing changed");
    const otherPath = await service.write("other.md", TEXT);
    await problems.until(() => problems.rows.get(otherPath)?.document?.state === "current");
    service.unlisted(otherPath);
    await problems.until(() => !problems.rows.has(otherPath));
    ok(
      problems.results
        .slice(1)
        .every(({ items }) => items.every(({ uri }) => pathOfFileUri(uri) === otherPath)),
      "a document without a change is not sent again",
    );
    await problems.close();
  });

  it("reports a figure that does not compile", async function () {
    service = await openLintService(at, []);
    const { diagnostics } = await service.ask(
      notePath,
      "\\begin{tikzcd}\nA \\arrow[r] & B \\thisMacroDoesNotExist\n\\end{tikzcd}\n",
    );
    const compile = diagnostics.find(({ rule }) => rule === "tikz/compile-error");
    equal(compile?.severity, "error");
  });

  it("compiles the figures of a shown text while the index reads the workspace", async function () {
    service = await openUnindexedLintService(at);
    const { lint } = service;
    const answer = service.ask(
      notePath,
      "\\begin{tikzcd}\nA \\arrow[r] & B \\thisMacroDoesNotExist\n\\end{tikzcd}\n",
    );
    while (service.checkedFigures === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    lint.workspaceIndexed();
    const { diagnostics } = await answer;
    ok(diagnostics.some(({ rule }) => rule === "tikz/compile-error"));
    equal(service.checkedFigures, 1);
  });
});
