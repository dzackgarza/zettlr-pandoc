/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Assembled-app test of the statistics and the link graph of the workspaces
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The Statistics window shows the word counts of the files
 *                  of the workspaces and the graph of their links. Both come
 *                  from the workspace service and follow a file that changes
 *                  while the window is open (#261).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright";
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

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-statistics-window-e2e-latest");

/** The Statistics window, when it is open. */
function statisticsPage(browser: Browser): Page | undefined {
  return browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((candidate) => candidate.url().includes("/stats/"));
}

describe("assembled app: the Statistics window (#261)", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let statistics: Page | undefined;
  let fixtureRoot: string | undefined;
  let workspace = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-statistics-window-e2e-", {
      documentName: "genus.md",
      documentContents: "# Genus\n\nSee [[spinor]] and [[mass formula]].\n",
      config: { darkMode: false },
    });
    fixtureRoot = fixture.root;
    workspace = path.dirname(fixture.documentPath);
    await writeFile(path.join(workspace, "spinor.md"), "# Spinor\n\nOne two three.\n", "utf8");
    await writeFile(path.join(workspace, "theta.md"), "# Theta\n\nA series.\n", "utf8");

    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    const editorPage = await findEditorPage(app.browser, this.timeout());
    await editorPage.evaluate(async () => {
      await window.ipc.invoke("application", { command: "open-stats-window" });
    });
    const deadline = Date.now() + 20_000;
    while (statistics === undefined) {
      assert.ok(Date.now() < deadline, "the Statistics window opens");
      await delay(100);
      statistics = statisticsPage(app.browser);
    }
    await statistics.waitForLoadState("load");
  });

  after(async function () {
    if (browser !== undefined) {
      await statisticsPage(browser)?.close();
    }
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

  it("shows each file and each link of the workspace, and follows a new link", async function () {
    const page = requireInitialized(statistics, "The Statistics window must be open");
    await page.locator("#tab-graph-control").click();
    const vertices = page.locator("#vertex-container circle");
    const arcs = page.locator("#arc-container line");
    // Three files, and a vertex for the target that names no file.
    await vertices.nth(3).waitFor({ state: "attached" });
    assert.equal(await vertices.count(), 4);
    assert.equal(await arcs.count(), 2);

    await writeFile(path.join(workspace, "theta.md"), "# Theta\n\nSee [[genus]].\n", "utf8");
    await arcs.nth(2).waitFor({ state: "attached" });
    assert.equal(await vertices.count(), 4, "the new link names a file that is shown");
    screenshots.set("graph.png", await page.screenshot());
  });

  it("shows the word counts of the files, and follows a changed file", async function () {
    const page = requireInitialized(statistics, "The Statistics window must be open");
    await page.locator("#tab-fsal-control").click();
    const text = page.locator("#fsal-container p").first();
    await text.waitFor({ state: "visible" });
    const words = Array.from({ length: 700 }, () => "lattice").join(" ");
    await writeFile(path.join(workspace, "spinor.md"), `# Spinor\n\n${words}\n`, "utf8");
    await text.getByText(/largest file \(70\d words\)/u).waitFor({ state: "visible" });
    screenshots.set("statistics.png", await page.screenshot());
  });
});
