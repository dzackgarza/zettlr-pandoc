/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The view of a picture
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The wheel zooms a picture from the size that it shows, by
 *                  one factor for each click, around the pointer (#350). A
 *                  file that another program writes again shows its new picture.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  findEditorPage,
  preserveArtifacts,
  REPO_ROOT,
  type RunningApp,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-image-view-e2e-latest");
const PICTURE = ".image-wrapper img";

const icon = (size: number): string =>
  path.join(REPO_ROOT, `resources/icons/png/${size}x${size}.png`);

describe("assembled app: the view of a picture", function () {
  let app: RunningApp | undefined;
  let fixtureRoot: string | undefined;
  let picturePath = "";
  let page: Page | undefined;
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-image-view-e2e-", {
      documentName: "curves.md",
      documentContents: "# Curves\n",
      config: {
        files: { images: { openWith: "zettlr", showInFilemanager: true } },
        fileManager: { filters: { include: [] } },
      },
    });
    fixtureRoot = fixture.root;
    picturePath = path.join(path.dirname(fixture.documentPath), "curve.png");
    await copyFile(icon(1024), picturePath);
    app = await attach(fixture.configDirectory, rendererEvents);
    page = await findEditorPage(app.browser, 60_000);
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.getByText("curve.png").first().click();
    await page.locator(PICTURE).waitFor({ state: "visible", timeout: 30_000 });
    await hasNaturalWidth(1024);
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

  async function hasNaturalWidth(width: number): Promise<void> {
    await requireInitialized(page, "editor page").waitForFunction(
      ({ selector, expected }) => {
        const image = document.querySelector<HTMLImageElement>(selector);
        return image?.complete === true && image.naturalWidth === expected;
      },
      { selector: PICTURE, expected: width },
      { timeout: 20_000 },
    );
  }

  async function pictureBox() {
    const box = await requireInitialized(page, "editor page").locator(PICTURE).boundingBox();
    assert.ok(box !== null, "the picture shows");
    return box;
  }

  /** Turns the wheel by one click over this point and waits for the new size. */
  async function click(direction: "up" | "down", at: { x: number; y: number }): Promise<void> {
    const editor = requireInitialized(page, "editor page");
    const { width } = await pictureBox();
    await editor.mouse.move(at.x, at.y);
    await editor.mouse.wheel(0, direction === "up" ? -120 : 120);
    await editor.waitForFunction(
      ({ selector, before }) =>
        document.querySelector(selector)?.getBoundingClientRect().width !== before,
      { selector: PICTURE, before: width },
    );
  }

  it("zooms by 5 % for a click of the wheel, around the pointer, and back", async function () {
    const editor = requireInitialized(page, "editor page");
    const fitted = await pictureBox();
    const at = { x: fitted.x + fitted.width * 0.7, y: fitted.y + fitted.height * 0.6 };
    screenshots.set("fitted.png", await editor.screenshot());

    await click("up", at);
    const larger = await pictureBox();
    assert.ok(
      Math.abs(larger.width / fitted.width - 1.05) < 0.01,
      `one click makes ${fitted.width} px to ${larger.width} px`,
    );

    // A picture that is smaller than the view stays in its middle.
    for (let count = 1; count < 15; count += 1) {
      await click("up", at);
    }
    const before = await pictureBox();
    const place = { x: (at.x - before.x) / before.width, y: (at.y - before.y) / before.height };
    for (let count = 15; count < 20; count += 1) {
      await click("up", at);
    }
    const large = await pictureBox();
    const moved = Math.hypot(
      large.x + place.x * large.width - at.x,
      large.y + place.y * large.height - at.y,
    );
    assert.ok(moved < 3, `the point under the pointer stays; it moved by ${moved} px`);
    screenshots.set("large.png", await editor.screenshot());

    for (let count = 0; count < 20; count += 1) {
      await click("down", at);
    }
    const again = await pictureBox();
    assert.ok(Math.abs(again.width - fitted.width) < 1, "as many clicks back give the same size");
    await click("down", at);
    assert.ok((await pictureBox()).width < fitted.width, "a click downwards makes it smaller");
  });

  it("shows the new picture when another program writes the file", async function () {
    await copyFile(icon(512), picturePath);
    await hasNaturalWidth(512);
  });
});
