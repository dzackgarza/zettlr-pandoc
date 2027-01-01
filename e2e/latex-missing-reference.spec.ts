/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Missing references of a LaTeX document in the assembled app
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A LaTeX file is one document with the files that it
 *                  includes. The editor underlines a reference that no file of
 *                  the document has a label for, and no other one.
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
  findEditorPage,
  preserveArtifacts,
  requireInitialized,
  shutdown,
} from "./support/electron-app";

const MAIN = `\\documentclass{article}
\\begin{document}
\\section{Forms}\\label{sec:forms}
See \\ref{sec:forms}, \\cref{thm:there} and \\ref{thm:missing}.
\\input{part}
\\end{document}
`;
const PART = "\\begin{theorem}\\label{thm:there}\nBy \\ref{sec:forms}.\n\\end{theorem}\n";

describe("the references of a LaTeX document", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let folder = "";
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-latex-references-e2e-", {
      documentName: "main.tex",
      documentContents: MAIN,
    });
    fixtureRoot = fixture.root;
    folder = path.dirname(fixture.documentPath);
    await writeFile(path.join(folder, "part.tex"), PART);
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(".cm-content").first().waitFor({ timeout: this.timeout() });
  });

  after(async function () {
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-latex-missing-reference-e2e-latest"),
      fixtureRoot,
      getOutput(),
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    assertCleanExit(getOutput());
  });

  it("underlines the one without a label in any file of the document", async function () {
    const editor = requireInitialized(page, "editor page");
    const marks = editor.locator(".cm-lintRange");
    await marks.first().waitFor({ timeout: 90_000 });
    screenshots.set("missing.png", await editor.screenshot());
    assert.match((await marks.allInnerTexts()).join(""), /thm:missing/);
    assert.doesNotMatch((await marks.allInnerTexts()).join(""), /sec:forms|thm:there/);
  });

  it("follows a label that another file of the document gets", async function () {
    const editor = requireInitialized(page, "editor page");
    await writeFile(path.join(folder, "part.tex"), `${PART}\\label{thm:missing}\n`);
    await editor.locator(".cm-lintRange").first().waitFor({ state: "detached", timeout: 90_000 });
  });
});
