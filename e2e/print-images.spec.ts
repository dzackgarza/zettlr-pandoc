/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Print window image E2E
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Opens the print window of the assembled app on a document
 *                  with a remote image, a data URL image and a local image,
 *                  and reads what each image element loaded.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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
  shutdown,
} from "./support/electron-app";

// One transparent pixel.
const PIXEL_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const DATA_URL = `data:image/png;base64,${PIXEL_BASE64}`;

interface PrintedImage {
  alt: string;
  src: string | null;
  naturalWidth: number;
}

async function findPrintPage(browser: Browser, timeoutMs: number): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().includes("/print/"));
    if (page !== undefined) {
      return page;
    }
    await delay(100);
  }
  throw new Error("The print window did not open");
}

describe("print window images", function () {
  it("loads a remote image, a data URL image and a local image", async function () {
    const artifactDirectory = path.join(tmpdir(), "zettlr-print-images-e2e-latest");
    const pixel = Buffer.from(PIXEL_BASE64, "base64");
    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "image/png" });
      response.end(pixel);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const remoteUrl = `http://127.0.0.1:${port}/remote.png`;

    const fixture = await createFixture("zettlr-print-images-e2e-", {
      documentName: "figures.md",
      documentContents: [
        "# Figures",
        "",
        `![remote](${remoteUrl})`,
        "",
        `![data](${DATA_URL})`,
        "",
        "![local](assets/../local.png)",
        "",
      ].join("\n"),
    });
    const workspace = path.dirname(fixture.documentPath);
    await writeFile(path.join(workspace, "local.png"), pixel);
    await mkdir(path.join(workspace, "assets"));

    const rendererEvents: string[] = [];
    const screenshots = new Map<string, Buffer>();
    const app = await attach(fixture.configDirectory, rendererEvents);
    try {
      const page = await findEditorPage(app.browser, this.timeout());
      await page.evaluate(async (documentPath) => {
        await window.ipc.invoke("application", {
          command: "print",
          payload: { filePath: documentPath, edits: [] },
        });
      }, fixture.documentPath);

      const printPage = await findPrintPage(app.browser, 20_000);
      const printed = printPage.frameLocator("#print-page").locator("img");
      await printed.nth(2).waitFor({ state: "attached", timeout: 20_000 });
      screenshots.set("print-window.png", await printPage.screenshot());
      const images: PrintedImage[] = await printed.evaluateAll(
        async (elements) =>
          await Promise.all(
            elements.map(async (element) => {
              const image = element as HTMLImageElement;
              await image.decode();
              return { alt: image.alt, src: image.src, naturalWidth: image.naturalWidth };
            }),
          ),
      );
      await printPage.close();

      // The page is that of an HTML export: its figures have numbers, and it embeds its images.
      assert.deepEqual(images, [
        { alt: "Figure 1: remote", src: DATA_URL, naturalWidth: 1 },
        { alt: "Figure 2: data", src: DATA_URL, naturalWidth: 1 },
        { alt: "Figure 3: local", src: DATA_URL, naturalWidth: 1 },
      ]);
    } finally {
      await shutdown(app.browser, app.appProcess);
      await new Promise((resolve) => server.close(resolve));
      await preserveArtifacts(
        artifactDirectory,
        fixture.root,
        app.getOutput(),
        rendererEvents,
        screenshots,
      );
      await rm(fixture.root, { recursive: true, force: true });
      assertCleanExit(app.getOutput());
    }
  });
});
