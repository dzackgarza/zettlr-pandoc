/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Assembled-app test of an export whose file the desktop does not open
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     After an export the application opens the exported file
 *                  with the application of the desktop, and a click on the
 *                  finished task opens it again. Here the desktop opens
 *                  nothing: the `xdg-open` of the run stops with an error.
 *                  The export is a success all the same, the command
 *                  answers, and each refused open gives the author one
 *                  message that names the file.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright";
import { dismissMessage, onlyErrorMessage } from "./support/author-messages";
import {
  assertCleanExit,
  attach,
  createFixture,
  delay,
  findEditorPage,
  preserveArtifacts,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-export-open-refused-e2e-latest");
const NOTE = "# Lattices\n\nAn even unimodular lattice has a rank that 8 divides.\n";
const PROFILE = "Plain Text.yaml";

/** The status of a finished task (`TaskStatus.finished`). */
const FINISHED = 1;

/** What `get-tasks` of the task provider answers for one task. */
interface TaskState {
  id: string;
  title: string;
  status: number;
  interactable: boolean;
}

describe("an export whose file the desktop does not open", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let workspace = "";
  let document = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-export-open-refused-e2e-", {
      documentName: "note.md",
      documentContents: NOTE,
      config: { darkMode: false, export: { dir: "cwd", autoOpenExportedFiles: true } },
    });
    fixtureRoot = fixture.root;
    document = fixture.documentPath;
    workspace = path.dirname(document);

    // The desktop of the run opens nothing.
    const bin = path.join(fixture.root, "bin");
    await mkdir(bin);
    const xdgOpen = path.join(bin, "xdg-open");
    await writeFile(xdgOpen, '#!/bin/sh\necho "no application opens $1" >&2\nexit 4\n', "utf8");
    await chmod(xdgOpen, 0o755);

    const app = await attach(fixture.configDirectory, rendererEvents, {
      environment: { PATH: `${bin}:${process.env.PATH}` },
    });
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());

    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
  });

  after(async function () {
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      ARTIFACT_DIRECTORY,
      fixtureRoot,
      getOutput(),
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    console.log(`E2E artifacts: ${ARTIFACT_DIRECTORY}`);
    assertCleanExit(getOutput());
  });

  /** The tasks of the task provider. */
  async function tasks(): Promise<TaskState[]> {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    return await editorPage.evaluate(
      async () => await window.ipc.invoke("lrt-provider", { command: "get-tasks" }),
    );
  }

  it("exports the document and names the file that it could not open", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const exported = path.join(workspace, "note.txt");

    // The call that the export launcher of the main window makes.
    await editorPage.evaluate(
      async ({ file, name }) => {
        await window.ipc.invoke("application", {
          command: "export",
          payload: { file, item: name, exportTo: "cwd", edits: [] },
        });
      },
      { file: document, name: PROFILE },
    );

    assert.equal(existsSync(exported), true, "the document was exported");
    const shown = await onlyErrorMessage(editorPage, 30_000);
    screenshots.set("export-open-refused.png", await shown.screenshot());
    const text = await shown.innerText();
    assert.ok(text.includes(exported), `the message does not name ${exported}:\n${text}`);
    await dismissMessage(shown);

    const [task] = (await tasks()).filter((candidate) => candidate.title.includes("note.md"));
    assert.equal(task.status, FINISHED, "the export is a finished task, not a failed one");
  });

  it("names the file when a click on the finished export cannot open it", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const exported = path.join(workspace, "note.txt");
    const [task] = (await tasks()).filter((candidate) => candidate.title.includes("note.md"));
    assert.equal(task.interactable, true);

    // The click on a finished task in the task list.
    await editorPage.evaluate((id) => {
      window.ipc.send("lrt-provider", { command: "interact-task", payload: { id } });
    }, task.id);

    const shown = await onlyErrorMessage(editorPage, 30_000);
    screenshots.set("task-open-refused.png", await shown.screenshot());
    const text = await shown.innerText();
    assert.ok(text.includes(exported), `the message does not name ${exported}:\n${text}`);
    await dismissMessage(shown);
  });
});
