/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Background lint of a document that gives no result
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The time limit of a Flowmark run is 1 ms, so each run ends
 *                  as a timeout. A reader gets the cause, and the same text
 *                  with the same inputs does not run a second time in the
 *                  background, also after a restart. A new text, a retry
 *                  and another time limit start a new run.
 *
 *                  A document whose file cannot be read is named with the
 *                  cause, and the other documents have their lint.
 *
 * END HEADER
 */

import { deepEqual, equal, ok } from "assert/strict";
import { chmod, writeFile } from "fs/promises";
import path from "path";
import {
  createLintHome,
  type LintHome,
  type LintService,
  openLintService,
  removeLintHome,
} from "./document-lint-service";

const TEXT = "Residue ???\n";
/** No Flowmark process ends in this time. */
const NO_RUN_ENDS_MS = 1;
/** A second run would have ended well inside this time. */
const SECOND_RUN_MS = 2_000;

describe("a document that Flowmark cannot lint", function () {
  this.timeout(120_000);

  let at: LintHome;
  let notePath: string;
  let service: LintService;

  beforeEach(async function () {
    at = await createLintHome();
    at.config.editor.lint.flowmark.timeoutMs = NO_RUN_ENDS_MS;
    notePath = path.join(at.workspace, "note.md");
    await writeFile(notePath, TEXT);
    service = await openLintService(at, [notePath]);
  });

  afterEach(async function () {
    await service.close();
    await removeLintHome(at);
  });

  it("has the cause for a reader, and one run for one text", async function () {
    const failed = await service.until(notePath, ({ failure }) => failure !== undefined);
    equal(failed.current, false);
    equal(failed.record, undefined, "a run that failed is no result of the document");
    equal(failed.failure?.kind, "flowmark-timeout");
    ok(service.errors.some(({ message }) => message.includes(`could not lint ${notePath}`)));

    await service.index(notePath);
    await new Promise((resolve) => setTimeout(resolve, SECOND_RUN_MS));
    equal((await service.known(notePath)).failure?.failedAt, failed.failure?.failedAt);
    equal(service.tasks.length, 1);
    ok(service.tasks[0].settled && service.tasks[0].failure !== undefined);
  });

  it("runs again for a new text", async function () {
    const failed = await service.until(notePath, ({ failure }) => failure !== undefined);
    await service.write("note.md", `${TEXT}\nA second paragraph.\n`);
    await service.until(
      notePath,
      ({ failure }) => failure !== undefined && failure.failedAt !== failed.failure?.failedAt,
    );
  });

  it("does not run again after a restart, and keeps its last result", async function () {
    const TIME_FOR_A_RUN_MS = 60_000;
    const linted = await service.write("linted.md", TEXT);
    await service.until(linted, ({ failure }) => failure !== undefined);
    await service.close();
    at.config.editor.lint.flowmark.timeoutMs = TIME_FOR_A_RUN_MS;
    service = await openLintService(at, [notePath, linted]);
    const record = await service.current(linted);
    await service.close();

    at.config.editor.lint.flowmark.timeoutMs = NO_RUN_ENDS_MS;
    service = await openLintService(at, [notePath, linted]);
    await service.write("linted.md", `${TEXT}\nA second paragraph.\n`);
    const failed = await service.until(linted, ({ failure }) => failure !== undefined);
    deepEqual(failed.record, record);
    await service.close();

    service = await openLintService(at, [notePath, linted]);
    deepEqual(await service.known(linted), failed);
    await new Promise((resolve) => setTimeout(resolve, SECOND_RUN_MS));
    deepEqual(await service.known(linted), failed);
    deepEqual(service.tasks, []);
  });

  it("runs again after a change of the time limit", async function () {
    await service.until(notePath, ({ failure }) => failure !== undefined);
    const config = structuredClone(at.config);
    config.editor.lint.flowmark.timeoutMs = 60_000;
    service.config.replace(config, "editor.lint.flowmark.timeoutMs");
    await service.current(notePath);
  });

  it("runs again after a retry, and an editor hears of it", async function () {
    await service.until(notePath, ({ failure }) => failure !== undefined);
    const [failed] = (await service.edit(notePath, TEXT)) ?? [];
    ok(failed.message.startsWith("Flowmark could not lint this document"));
    at.config.editor.lint.flowmark.timeoutMs = 60_000;
    await service.invoke({ command: "retry" });
    const linted = await service.current(notePath);
    ok(linted.diagnostics.some(({ rule }) => rule === "document/authorial-residue"));
    equal((await service.known(notePath)).failure, undefined);
    while (service.refreshes.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    deepEqual(service.refreshes, [notePath]);
    ok(
      (await service.shown(notePath))?.some(
        ({ source }) => source === "Flowmark (document/authorial-residue)",
      ),
    );
  });
});

describe("a document whose file cannot be read", function () {
  this.timeout(120_000);

  it("is named with the cause until the file can be read, and the others have their lint", async function () {
    if (process.getuid?.() === 0) {
      this.skip(); // The administrator reads each file.
    }
    const at = await createLintHome();
    const notePath = path.join(at.workspace, "note.md");
    const otherPath = path.join(at.workspace, "other.md");
    await writeFile(notePath, TEXT);
    await writeFile(otherPath, TEXT);
    await chmod(otherPath, 0o000);
    const service = await openLintService(at, [notePath, otherPath]);
    try {
      await service.current(notePath);
      const unread = await service.known(otherPath);
      equal(unread.failure?.kind, "unreadable");
      ok(unread.failure?.message.includes("EACCES"));

      // The watcher does not report a change of permissions.
      await chmod(otherPath, 0o600);
      await service.current(otherPath);
    } finally {
      await service.close();
      await removeLintHome(at);
    }
  });
});
