/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        An image whose file another program writes anew
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The editor shows an image of a Markdown link, an image
 *                  of a LaTeX figure. Another program writes the file again;
 *                  both show the new image. A file that is deleted
 *                  and written again is shown as well (#344).
 *
 * END HEADER
 */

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

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-image-file-changed-e2e-latest");

/** The application icon in the sizes that stand for the exports of a figure. */
const icon = (size: number): string =>
  path.join(REPO_ROOT, `resources/icons/png/${size}x${size}.png`);

/** The image of the Markdown link and the one of the LaTeX figure. */
const IMAGES = ".image-preview img, .latex-figure-image";

const DOCUMENT = [
  "# Curves",
  "",
  "![The curve](curve.png)",
  "",
  "\\begin{figure}",
  "\\includegraphics{curve.png}",
  "\\caption{The curve again}",
  "\\end{figure}",
  "",
].join("\n");

describe("assembled app: an image whose file changes", function () {
  let app: RunningApp | undefined;
  let fixtureRoot: string | undefined;
  let folder = "";
  let page: Page | undefined;
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-image-file-changed-e2e-", {
      documentName: "curves.md",
      documentContents: DOCUMENT,
    });
    fixtureRoot = fixture.root;
    folder = path.dirname(fixture.documentPath);
    await copyFile(icon(32), path.join(folder, "curve.png"));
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

  /** Waits until both images have this natural width. */
  async function imagesAreWide(width: number): Promise<void> {
    await requireInitialized(page, "editor page").waitForFunction(
      (expected) => {
        const images = [...document.querySelectorAll<HTMLImageElement>(expected.selector)];
        return (
          images.length === 2 &&
          images.every((image) => image.complete && image.naturalWidth === expected.width)
        );
      },
      { selector: IMAGES, width },
      { timeout: 20_000 },
    );
  }

  it("shows the new image in the text", async function () {
    const editor = requireInitialized(page, "editor page");
    await imagesAreWide(32);
    await copyFile(icon(64), path.join(folder, "curve.png"));
    await imagesAreWide(64);
    screenshots.set("new-image.png", await editor.screenshot());
  });

  it("shows an image that was deleted and written again", async function () {
    const editor = requireInitialized(page, "editor page");
    await rm(path.join(folder, "curve.png"));
    await editor.waitForFunction(
      (selector) =>
        [...document.querySelectorAll<HTMLImageElement>(selector)].every((image) =>
          image.src.startsWith("data:"),
        ),
      IMAGES,
      { timeout: 20_000 },
    );
    screenshots.set("no-image.png", await editor.screenshot());
    await copyFile(icon(48), path.join(folder, "curve.png"));
    await imagesAreWide(48);
    screenshots.set("image-again.png", await editor.screenshot());
  });
});
