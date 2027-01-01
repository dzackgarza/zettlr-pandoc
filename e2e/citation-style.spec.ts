/**
 * The configured CSL style is the one the editor renders citations with.
 * `export.cslStyle` is the only citation-style setting the application has, so
 * a document citing a library entry must appear in that style's form, not in
 * the bundled default's author-date form.
 */

import { strict as assert } from "node:assert";
import { type ChildProcess } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  findEditorPage,
  preserveArtifacts,
  shutdown,
} from "./support/electron-app";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-citation-style-e2e-latest");

const LIBRARY = `@article{Nik80,
  author = {Nikulin, V. V.},
  title = {Integral symmetric bilinear forms and some of their applications},
  year = {1980},
  journaltitle = {Mathematics of the USSR-Izvestiya},
}

@article{Nik80b,
  author = {Nikulin, V. V.},
  title = {Quotient groups of groups of automorphisms of hyperbolic forms},
  year = {1980},
  journaltitle = {Journal of Soviet Mathematics},
}

@article{tens-of-planes,
  author = {Dolgachev, Igor and Markushevich, Dimitri},
  title = {Lagrangian tens of planes},
  year = {2020},
  journaltitle = {arXiv},
}
`;

const DOCUMENT =
  "# Lattices\n\nThe classification is due to [@Nik80] and [@tens-of-planes], " +
  "jointly [@Nik80; @tens-of-planes].\n\nThe end.\n";

/**
 * A label style, written into the fixture so the run owns it. It keeps the
 * `<sort>` a real label style carries: sorting reads each cited item from the
 * engine's registry, which is what a multi-key cluster needs registered.
 */
const LABEL_STYLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="en-US">
  <info>
    <title>Label fixture</title>
    <id>https://zettlr.test/styles/label-fixture</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation>
    <sort><key variable="citation-number"/></sort>
    <layout prefix="[" suffix="]" delimiter=", ">
      <text variable="citation-label"/>
    </layout>
  </citation>
  <bibliography>
    <layout>
      <text variable="citation-label" prefix="[" suffix="] "/>
      <text variable="title"/>
    </layout>
  </bibliography>
</style>
`;

describe("citation style in the editor", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-citation-style-e2e-", {
      documentName: "citing.md",
      documentContents: DOCUMENT,
    });
    fixtureRoot = fixture.root;
    const libraryPath = path.join(fixture.root, "references.bib");
    await writeFile(libraryPath, LIBRARY, "utf8");
    const stylePath = path.join(fixture.root, "label.csl");
    await writeFile(stylePath, LABEL_STYLE_XML, "utf8");
    const configPath = path.join(fixture.configDirectory, "config.json");
    const config = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
    config.export = { cslLibrary: libraryPath, cslStyle: stylePath };
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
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

  it("gives citations the labels of the PDF under a label style (#357)", async function () {
    assert.ok(browser, "The application must be running");
    const page = await findEditorPage(browser, this.timeout());
    const citations = page.locator(".citeproc-citation");
    await citations.first().waitFor({ timeout: this.timeout() });
    screenshots.set("citation-style.png", await page.screenshot());
    // The labels are those of biblatex, which the PDF prints: neither the cite
    // keys nor a label that citeproc makes from the names.
    assert.deepEqual(await citations.allTextContents(), ["[Nik80]", "[DM20]", "[Nik80, DM20]"]);

    // A second work with the same label gives both of them a letter.
    await page.locator(".cm-content .cm-line", { hasText: "The end." }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" See [@Nik80b] for groups.", { delay: 20 });
    await page.waitForFunction(
      (expected) =>
        JSON.stringify(
          [...document.querySelectorAll(".citeproc-citation")].map((node) => node.textContent),
        ) === expected,
      JSON.stringify(["[Nik80a]", "[DM20]", "[Nik80a, DM20]", "[Nik80b]"]),
      { timeout: 30_000 },
    );
    screenshots.set("citation-label-suffixes.png", await page.screenshot());
    // The window closes without a question when its document is saved.
    await page.keyboard.press("Control+s");
    await page.locator(".modified").first().waitFor({ state: "detached" });
  });
});
