/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        A file for a running development instance (#57)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A development instance runs (`just launch-desktop`: the
 *                  start of Electron Forge with the compiled `.webpack`
 *                  tree), and the hand-off script of the launcher gets a
 *                  file. The file opens in an editor of that instance.
 *
 *                  The hand-off runs the program of the instance that holds
 *                  the profile, so it needs no packaged build: the story
 *                  runs a copy of the script in a folder that has no `out/`
 *                  beside it.
 *
 *                  The instance draws on the X display of the run, and the
 *                  hand-off process on its Wayland compositor (a headless
 *                  one is enough: `docs/agents/desktop-launcher.md`).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import {
  AGENT_API_ENVIRONMENT,
  assertCleanExit,
  createFixture,
  type Fixture,
  findEditorPage,
  outputTail,
  preserveArtifacts,
  REPO_ROOT,
  requireInitialized,
  shutdown,
  startDeadline,
  waitForApplicationBoot,
  waitForDevTools,
} from "../support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-open-in-development-e2e-latest");
const HANDOFF_SCRIPT = path.join(REPO_ROOT, "scripts", "desktop", "zettlr-pandoc-open-in-running");
const DELIVERED_MARKER = "ZETTLR_E2E_DEVELOPMENT_DELIVERY_MARKER_51C0A7E9";
const DELIVERED_CONTENTS = `# Delivered to the development instance\n\n${DELIVERED_MARKER}\n`;
// A development start compiles the bundles before the app starts.
const START_LIMIT_MS = startDeadline({ buildEnvironment: {} });

describe("a file for a running development instance (#57)", function () {
  let fixture: Fixture | undefined;
  let scriptFolder: string | undefined;
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let output = "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    this.timeout(START_LIMIT_MS + 60_000);
    fixture = await createFixture("zettlr-open-in-development-e2e-", {
      documentName: "already-open.md",
      documentContents: "# Already open\n\nThe document of the start.\n",
    });
    await writeFile(
      path.join(path.dirname(fixture.documentPath), "delivered.md"),
      DELIVERED_CONTENTS,
      "utf8",
    );

    // The command of `just launch-desktop`, with the data directory and the
    // display of the run.
    appProcess = spawn(
      path.join(REPO_ROOT, "node_modules", ".bin", "electron-forge"),
      [
        "start",
        "--",
        `--data-dir=${fixture.configDirectory}`,
        "--remote-debugging-port=0",
        "--disable-hardware-acceleration",
        "--ozone-platform=x11",
      ],
      {
        cwd: REPO_ROOT,
        detached: true,
        env: { ...process.env, ...AGENT_API_ENVIRONMENT },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const append = (chunk: Buffer): void => {
      output = `${output}${chunk.toString()}`.slice(-200_000);
    };
    appProcess.stdout?.on("data", append);
    appProcess.stderr?.on("data", append);
    const devToolsUrl = await waitForDevTools(appProcess, () => output, START_LIMIT_MS);
    await waitForApplicationBoot(appProcess, () => output, START_LIMIT_MS);
    browser = await chromium.connectOverCDP(devToolsUrl);
    page = await findEditorPage(browser, 60_000);

    scriptFolder = await mkdtemp(path.join(tmpdir(), "zettlr-handoff-script-"));
    await mkdir(path.join(scriptFolder, "scripts", "desktop"), { recursive: true });
    await copyFile(
      HANDOFF_SCRIPT,
      path.join(scriptFolder, "scripts", "desktop", path.basename(HANDOFF_SCRIPT)),
    );
  });

  after(async function () {
    await shutdown(browser, appProcess);
    await preserveArtifacts(ARTIFACT_DIRECTORY, fixture?.root, output, rendererEvents, screenshots);
    for (const folder of [fixture?.root, scriptFolder]) {
      if (folder !== undefined) {
        await rm(folder, { recursive: true, force: true });
      }
    }
    console.log(`E2E artifacts: ${ARTIFACT_DIRECTORY}`);
    assertCleanExit(output);
  });

  it("opens the file in an editor of that instance, with no packaged build beside the script", async function () {
    const created = requireInitialized(fixture, "the fixture exists");
    const editorPage = requireInitialized(page, "the editor page exists");
    const instance = requireInitialized(appProcess, "the development instance runs");
    const script = path.join(
      requireInitialized(scriptFolder, "the copy of the script exists"),
      "scripts",
      "desktop",
      path.basename(HANDOFF_SCRIPT),
    );
    const deliveredPath = path.join(path.dirname(created.documentPath), "delivered.md");

    const handoff = spawn(script, [`--data-dir=${created.configDirectory}`, deliveredPath], {
      cwd: tmpdir(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let written = "";
    handoff.stdout.on("data", (chunk: Buffer) => {
      written = `${written}${chunk.toString()}`;
    });
    handoff.stderr.on("data", (chunk: Buffer) => {
      written = `${written}${chunk.toString()}`;
    });
    const code = await new Promise<number | null>((resolve, reject) => {
      handoff.once("error", reject);
      handoff.once("close", resolve);
    });
    assert.equal(code, 0, `the hand-off ends without an error:\n${written}`);

    const deliveredTab = editorPage.locator(`div[role="tab"][data-path="${deliveredPath}"]`);
    await deliveredTab.waitFor({ state: "visible", timeout: 60_000 });
    const editor = editorPage.locator(".cm-content:visible");
    await editor.getByText(DELIVERED_MARKER).waitFor({ state: "visible", timeout: 60_000 });
    assert.equal(
      await readFile(deliveredPath, "utf8"),
      DELIVERED_CONTENTS,
      "the hand-off left the bytes of the file",
    );
    assert.equal(
      instance.exitCode,
      null,
      `the development instance is the process that was started:\n${outputTail(output)}`,
    );
    assert.equal(
      await editorPage.locator('div[role="tab"]').count(),
      2,
      "the file is a tab beside the document of the start",
    );
    screenshots.set("delivered-to-development-instance.png", await editorPage.screenshot());
  });
});
