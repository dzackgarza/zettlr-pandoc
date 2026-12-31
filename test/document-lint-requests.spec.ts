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

import { deepEqual, equal, notEqual, ok, rejects } from "assert/strict";
import { writeFile } from "fs/promises";
import path from "path";
import type { WorkspaceProblemChanges } from "source/workspace-service/document-lint/ipc-contract";
import {
  createLintHome,
  type LintHome,
  type LintService,
  openLintService,
  removeLintHome,
} from "./document-lint-service";

const TEXT = "Residue ???\n";
const CLEAN = "A clean sentence.\n";
/** A retired macro name, whose fix is the present one. */
const FIXABLE = "Let $\\cA$ be a set.\n";

describe("the requests of the document lint", function () {
  this.timeout(120_000);

  let at: LintHome;
  let notePath: string;
  let service: LintService;

  async function documents(count: number, text: string): Promise<string[]> {
    const paths = Array.from({ length: count }, (_, i) => path.join(at.workspace, `doc${i}.md`));
    await Promise.all(paths.map(async (documentPath) => await writeFile(documentPath, text)));
    return paths;
  }

  async function problems(
    cursor: string | null,
    signal?: AbortSignal,
  ): Promise<WorkspaceProblemChanges> {
    return await service.invoke({ command: "workspace-problems", payload: { cursor } }, signal);
  }

  beforeEach(async function () {
    at = await createLintHome();
    notePath = path.join(at.workspace, "note.md");
    await writeFile(notePath, TEXT);
    await writeFile(path.join(at.home, ".pandoc", "styles", "shortcuts.json"), '{"cA":"mca"}');
  });

  afterEach(async function () {
    service.queue.start();
    await service.close();
    await removeLintHome(at);
  });

  it("ends the background run of a text that was edited, and lints the new text", async function () {
    service = await openLintService(at, []);
    service.queue.pause();
    await service.index(notePath);
    while (service.queue.size === 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const edited = service.edit(notePath, CLEAN);
    await service.until(notePath, () => service.tasks[0].settled);
    equal(service.tasks[0].failure, undefined);
    service.queue.start();
    ok((await edited).every(({ rule }) => rule !== "document/authorial-residue"));
    const { record } = await service.until(notePath, ({ current }) => current);
    ok(record !== undefined);
    ok(record.diagnostics.every(({ rule }) => rule !== "document/authorial-residue"));
    equal(service.tasks.length, 1, "the run of the editor is that of the workspace");
  });

  it("ends the run of an editor that cancels, with its place in the queue", async function () {
    service = await openLintService(at, []);
    service.queue.pause();
    const edit = new AbortController();
    const outdated = service.edit(notePath, TEXT, edit.signal);
    while (service.queue.size === 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    edit.abort(new Error("The text changed"));
    await rejects(outdated, /The text changed/);
    const latest = service.edit(notePath, CLEAN);
    service.queue.start();
    ok((await latest).every(({ rule }) => rule !== "document/authorial-residue"));
    deepEqual(service.errors, []);
  });

  it("gives the lint of an unsaved text of a file, and that of the file after the editor closed", async function () {
    service = await openLintService(at, [notePath]);
    await service.current(notePath);
    await service.edit(notePath, CLEAN);
    const unsaved = await service.current(notePath);
    deepEqual(unsaved.diagnostics, []);
    await service.invoke({ command: "document-closed", payload: { path: notePath } });
    const { record } = await service.until(
      notePath,
      (lookup) => lookup.current && lookup.record?.revision !== unsaved.revision,
    );
    ok(record !== undefined);
    ok(record.diagnostics.some(({ rule }) => rule === "document/authorial-residue"));
  });

  it("lints a document without a file and keeps nothing of it", async function () {
    service = await openLintService(at, []);
    const found = await service.edit("", TEXT);
    ok(found.some(({ rule }) => rule === "document/authorial-residue"));
    deepEqual((await problems(null)).rows, []);
  });

  it("tells the editor of a document that a change elsewhere made its lint outdated", async function () {
    const citing = "The argument uses @thm:main.\n";
    await writeFile(notePath, citing);
    service = await openLintService(at, [notePath]);
    const missing = await service.edit(notePath, citing);
    ok(missing.some(({ rule }) => rule === "reference/missing-workspace-definition"));
    await service.write("main.md", "::: {.theorem #thm:main}\nIt holds.\n:::\n");
    while (service.refreshes.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    deepEqual(service.refreshes, [[notePath]]);
    const defined = await service.edit(notePath, citing);
    ok(defined.every(({ rule }) => rule !== "reference/missing-workspace-definition"));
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

  it("answers the Problems view with each change once, and holds the request until the next", async function () {
    service = await openLintService(at, [notePath]);
    await service.current(notePath);
    const first = await problems(null);
    equal(first.reset, true);
    equal(first.queueStopped, null);
    deepEqual(
      first.rows.map((row) => [row.path, row.document?.state, row.cause]),
      [[notePath, "current", null]],
    );

    const held = problems(first.cursor);
    const waited = await Promise.race([
      held.then(() => "answered"),
      new Promise((resolve) => setTimeout(resolve, 500, "waits")),
    ]);
    equal(waited, "waits");
    const otherPath = await service.write("other.md", TEXT);
    let answer = await held;
    const seen = new Map<string, string | undefined>();
    for (;;) {
      equal(answer.reset, false);
      for (const row of answer.rows) {
        notEqual(row.path, notePath, "a document without a change is not sent again");
        seen.set(row.path, row.document?.state);
      }
      if (seen.get(otherPath) === "current") {
        break;
      }
      answer = await problems(answer.cursor);
    }
    service.unlisted(otherPath);
    deepEqual((await problems(answer.cursor)).removed, [otherPath]);

    const cancel = new AbortController();
    const cancelled = problems((await problems(null)).cursor, cancel.signal);
    cancel.abort(new Error("The view closed"));
    await rejects(cancelled, /The view closed/);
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

  it("gives the vocabulary that the lint accepts", async function () {
    service = await openLintService(at, []);
    const vocabulary = await service.invoke({ command: "tex-command-vocabulary" });
    ok(JSON.stringify(vocabulary).includes("ZZ"));
  });
});
