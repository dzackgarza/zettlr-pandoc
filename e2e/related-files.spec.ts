/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The related files of the document that is open
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The section of the related files lists the documents
 *                  that a document links to as soon as the author opens the
 *                  view, and again when the author comes back to it, without
 *                  a switch to another document (#349).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  findEditorPage,
  preserveArtifacts,
  type RunningApp,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-related-files-e2e-latest");

const DOCUMENT = "# Forms\n\nSee [[basis]].\n";

describe("assembled app: the related files", function () {
  let app: RunningApp | undefined;
  let fixtureRoot: string | undefined;
  let folder = "";
  let page: Page | undefined;
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-related-files-e2e-", {
      documentName: "forms.md",
      documentContents: DOCUMENT,
    });
    fixtureRoot = fixture.root;
    folder = path.dirname(fixture.documentPath);
    await writeFile(path.join(folder, "basis.md"), "# Basis\n");
    await writeFile(path.join(folder, "plan.md"), "First [[forms]].\n");
    app = await attach(fixture.configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, 60_000);
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  after(async function () {
    let output = "";
    if (app !== undefined) {
      await shutdown(app.browser, app.appProcess);
      output = app.getOutput();
    }
    await preserveArtifacts(ARTIFACT_DIRECTORY, fixtureRoot, output, rendererEvents, screenshots);
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    console.log(`E2E artifacts: ${ARTIFACT_DIRECTORY}`);
    assertCleanExit(output);
  });

  async function showView(view: string): Promise<void> {
    await requireInitialized(page, "editor page")
      .locator(`#activity-bar [data-activity="${view}"]`)
      .click();
  }

  async function listed(): Promise<string[]> {
    const section = requireInitialized(page, "editor page").locator(
      '#navigation-sidebar [data-section="relatedFiles"]',
    );
    await section.locator(".related-file").nth(1).waitFor({ timeout: 20_000 });
    const names = await section.locator(".related-file .filename").allInnerTexts();
    // A document with a title shows the title below its name.
    return names.map((name) => name.split("\n")[0]).sort();
  }

  it("lists them when the view is opened, and when the author comes back to it", async function () {
    await showView("references");
    await requireInitialized(page, "editor page")
      .locator('#navigation-sidebar [data-section="relatedFiles"] .chrome-section-trigger')
      .click();
    assert.deepEqual(await listed(), ["basis", "plan"]);
    screenshots.set("related-files.png", await requireInitialized(page, "page").screenshot());
    await showView("explorer");
    await showView("references");
    assert.deepEqual(await listed(), ["basis", "plan"]);
  });
});
