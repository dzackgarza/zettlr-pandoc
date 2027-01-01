/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The filter, the keys and the drag of the file manager
 * CVM-Role:        E2E
 * License:         GNU GPL v3
 *
 * Description:     The tree holds the open folders only, and the list holds
 *                  one folder. The filter finds a file in a closed folder,
 *                  the arrow keys go through the rows in their order, and a
 *                  file that the author drags to a folder moves there.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Browser, Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  delay,
  findEditorPage,
  shutdown,
} from "./support/electron-app";

const FILTER = "#file-manager .file-manager-filter-input";

for (const mode of ["combined", "expanded", "thin"] as const) {
  describe(`The file manager in the mode "${mode}"`, function () {
    let browser: Browser | undefined;
    let appProcess: ChildProcess | undefined;
    let getOutput: () => string = () => "";
    let page: Page;
    let workspace = "";
    const at = (...parts: string[]): string => path.join(workspace, ...parts);
    /** The surface that has the rows of the files */
    const surface = mode === "combined" ? "#file-tree" : "#file-list";
    const row = (within: string, itemPath: string) =>
      page.locator(`${within} [data-path=${JSON.stringify(itemPath)}]`).first();
    const rows = async (within: string): Promise<string[]> => {
      const found = await page.locator(`${within} [data-path]`).evaluateAll((elements) =>
        elements
          .filter((element) => element.checkVisibility({ visibilityProperty: true }))
          .map((element) => ({
            top: element.getBoundingClientRect().top,
            path: (element as HTMLElement).dataset.path ?? "",
          }))
          .sort((a, b) => a.top - b.top)
          .map((element) => element.path),
      );
      return found.map((itemPath) => path.relative(workspace, itemPath));
    };

    async function until(holds: () => Promise<boolean>, what: string): Promise<void> {
      const deadline = Date.now() + 10_000;
      while (!(await holds())) {
        assert.ok(Date.now() < deadline, what);
        await delay(100);
      }
    }

    before(async function () {
      const fixture = await createFixture("zettlr-file-manager-modes-", {
        documentName: "genus.md",
        documentContents: "# Genus\n",
        config: { fileManagerMode: mode },
      });
      workspace = path.dirname(fixture.documentPath);
      await mkdir(at("surfaces", "enriques"), { recursive: true });
      await mkdir(at("curves"));
      await writeFile(at("surfaces", "enriques", "halphen.md"), "# Pencils of sextics\n");
      await writeFile(at("curves", "cusps.md"), "# Cusps\n");
      ({ browser, appProcess, getOutput } = await attach(fixture.configDirectory, []));
      page = await findEditorPage(browser, this.timeout());
      await row("#file-tree", workspace).waitFor({ state: "visible", timeout: 20_000 });
      if (mode !== "combined") {
        await row("#file-tree", workspace).click();
      }
      await row(surface, at("genus.md")).waitFor({ state: "visible", timeout: 10_000 });
    });

    after(async function () {
      await shutdown(browser, appProcess);
      assertCleanExit(getOutput());
    });

    it("finds a file of a closed folder by its heading, and shows its folders", async function () {
      const all = await rows(surface);
      await page.locator(FILTER).fill("sextics");
      const halphen = path.join("surfaces", "enriques", "halphen.md");
      const expected =
        mode === "combined"
          ? ["", "surfaces", path.join("surfaces", "enriques"), halphen]
          : [halphen];
      await until(
        async () => (await rows(surface)).join() === expected.join(),
        `the rows of the match: ${(await rows(surface)).join()}`,
      );
      await page.locator(FILTER).fill("");
      await until(
        async () => (await rows(surface)).join() === all.join(),
        `the rows from before the filter: ${(await rows(surface)).join()}`,
      );
    });

    it("goes to the next row with the arrow keys and opens it", async function () {
      await page.locator(FILTER).fill("cusps");
      await row(surface, at("curves", "cusps.md")).waitFor({ state: "visible" });
      await page.locator(FILTER).focus();
      for (let step = 0; step < 4; step++) {
        await page.keyboard.press("ArrowDown");
      }
      await page.keyboard.press("Enter");
      await page
        .locator(`[role="tab"].active[data-path=${JSON.stringify(at("curves", "cusps.md"))}]`)
        .waitFor({ state: "attached", timeout: 10_000 });
      await page.locator(FILTER).fill("");
    });

    it("moves a file to the folder that the author drags it to", async function () {
      const source = row(surface, at("genus.md"));
      const target = row("#file-tree", at("curves"));
      await source.waitFor({ state: "visible" });
      await (mode === "combined" ? source.locator(".display-text") : source).hover();
      await page.mouse.down();
      const start = await source.boundingBox();
      assert.ok(start !== null);
      await page.mouse.move(start.x + 40, start.y + 8, { steps: 4 });
      if (mode === "thin") {
        // The tree comes in place of the list while a row is dragged.
        await page.mouse.move(start.x + 2, start.y + 8, { steps: 4 });
      }
      await target.waitFor({ state: "visible", timeout: 10_000 });
      // The release comes right after the pointer reached another element of the
      // row, with no movement within that element.
      await target.locator(".toggle-icon").hover();
      await target.locator(".display-name").hover();
      await page.mouse.up();
      await until(
        async () => (await readdir(at("curves"))).includes("genus.md"),
        "the file is in the folder",
      );
      await row(surface, at("curves", "genus.md")).waitFor({ state: "visible", timeout: 10_000 });
      assert.ok(!(await readdir(workspace)).includes("genus.md"));
    });
  });
}
