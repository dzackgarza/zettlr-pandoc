/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Lint tooltip and a late linter E2E
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The editor runs Flowmark, the spellcheck and
 *                  LanguageTool in one lint run. CodeMirror does not wait
 *                  for a late one: it marks the document with the
 *                  diagnostics that it has, and sets them again when the
 *                  late linter answers. The pointer of an author who reads
 *                  the tooltip of a mark rests on the mark, so a tooltip
 *                  that went away then did not come back (#229).
 *
 *                  The journey has a LanguageTool server of its own, which
 *                  is the custom server of the preferences, and keeps the
 *                  answer of its check until the tooltip of another mark is
 *                  open. Flowmark has a time limit of 1 ms, so its check
 *                  does not run and the editor marks the start of the
 *                  document with the cause. The tooltip of that mark stays
 *                  open when LanguageTool answers and its finding is
 *                  marked.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { rm } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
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

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-lint-tooltip-late-linter-e2e-latest");
const DOCUMENT = "Index of the notes.\n";
const LATE_WORD = "notes";
const LATE_MESSAGE = "A finding of the late LanguageTool server";
const TIME_LIMIT_CAUSE = "flowmark-server did not answer within 1 ms";
const EDITOR_ERROR = ".cm-content .cm-lintRange-error";
const LATE_MARK = ".cm-content .cm-lintRange-warning";
const TOOLTIP = ".cm-tooltip-lint .cm-diagnostic-error";

/** The `/v2/check` answer of LanguageTool with one finding on `LATE_WORD`. */
function checkAnswer(): string {
  return JSON.stringify({
    language: { code: "en-US", detectedLanguage: { code: "en-US" } },
    matches: [
      {
        message: LATE_MESSAGE,
        offset: DOCUMENT.indexOf(LATE_WORD),
        length: LATE_WORD.length,
        replacements: [],
        rule: {
          id: "LATE_RULE",
          description: "The rule of the late server",
          issueType: "grammar",
          category: { id: "LATE", name: "Late" },
        },
      },
    ],
  });
}

/**
 * A LanguageTool server that keeps each check until `answerKeptChecks` is
 * called. After that call it keeps no check.
 */
class LateLanguageTool {
  private readonly kept: ServerResponse[] = [];
  private keeps = true;
  private keptCheckArrived: () => void = () => {};
  /** Resolves when the server keeps a check. */
  readonly keepsACheck = new Promise<void>((resolve) => {
    this.keptCheckArrived = resolve;
  });
  private readonly server: Server = createServer((request, response) => {
    // The request has a body; the answer does not depend on it.
    request.resume();
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/v2/languages") {
      response.end(JSON.stringify([{ name: "English (US)", code: "en", longCode: "en-US" }]));
      return;
    }
    if (request.url !== "/v2/check") {
      response.statusCode = 404;
      response.end("{}");
      return;
    }
    if (!this.keeps) {
      response.end(checkAnswer());
      return;
    }
    this.kept.push(response);
    this.keptCheckArrived();
  });

  async listen(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, "127.0.0.1", resolve);
    });
    const address = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  /** Answers each kept check, and gives the number of them. */
  answerKeptChecks(): number {
    this.keeps = false;
    const answered = this.kept.length;
    for (const response of this.kept.splice(0)) {
      response.end(checkAnswer());
    }
    return answered;
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.close((error) => {
        if (error === undefined) {
          resolve();
        } else {
          reject(error);
        }
      });
    });
  }
}

describe("the tooltip of a lint mark while another linter is late", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const languageTool = new LateLanguageTool();
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const customServer = await languageTool.listen();
    const fixture = await createFixture("zettlr-lint-tooltip-late-linter-e2e-", {
      documentName: "index.md",
      documentContents: DOCUMENT,
      config: {
        darkMode: false,
        editor: {
          autoSave: "off",
          lint: {
            flowmark: { timeoutMs: 1 },
            languageTool: { active: true, provider: "custom", customServer },
          },
        },
      },
    });
    fixtureRoot = fixture.root;
    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());
    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
  });

  after(async function () {
    // The app waits for a check that it started, so no check is kept now.
    languageTool.answerKeptChecks();
    await shutdown(browser, appProcess);
    await languageTool.close();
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

  it("keeps the tooltip of a mark open when the late linter answers", async function () {
    const editorPage = requireInitialized(page, "The editor page must be initialized");
    const errorMark = editorPage.locator(EDITOR_ERROR).first();
    const lateMark = editorPage.locator(LATE_MARK).first();
    const tooltip = editorPage.locator(TOOLTIP).first();

    // LanguageTool is late: the server keeps its check. The editor does not
    // wait for it, and marks the document with the cause that Flowmark gave.
    await languageTool.keepsACheck;
    await errorMark.waitFor({ state: "visible", timeout: 60_000 });
    assert.equal(await lateMark.count(), 0, "LanguageTool gave no finding yet");

    // The author reads why Flowmark did not run. The pointer rests.
    await errorMark.hover();
    await tooltip.waitFor({ state: "visible", timeout: 20_000 });
    const message = await tooltip.innerText();
    assert.ok(message.includes(TIME_LIMIT_CAUSE), `the tooltip gives the cause: ${message}`);
    screenshots.set("tooltip-before-the-late-answer.png", await editorPage.screenshot());

    // LanguageTool answers, and the editor marks its finding.
    assert.equal(languageTool.answerKeptChecks(), 1, "the server kept the check of one run");
    await lateMark.waitFor({ state: "visible", timeout: 60_000 });
    screenshots.set("tooltip-after-the-late-answer.png", await editorPage.screenshot());

    assert.equal(
      await tooltip.isVisible(),
      true,
      "the tooltip of the mark stays open when the late linter answered",
    );
    assert.equal(await tooltip.innerText(), message, "the tooltip shows the same cause");
    await editorPage.mouse.move(0, 0);
  });
});
