/**
 * Assembled-app smoke proof for the production Markdown rendering pipeline.
 *
 * This deliberately does not import markdownParser(), renderers(), or any
 * individual renderer. The test opens a real Markdown document through the
 * same MarkdownEditor construction path used by the application. Component
 * tests may prove individual extensions in isolation; this test proves that
 * the shipped editor actually installs and runs them together.
 */

import { strict as assert } from "node:assert";
import { type ChildProcess } from "node:child_process";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, type Page } from "playwright";
import {
  assertCleanExit,
  attach,
  createFixture,
  equationsAreTypeset,
  findEditorPage,
  preserveArtifacts,
  shutdown,
} from "./support/electron-app";

const DOCUMENT = `# Rendered heading

Ordinary *emphasis* and [a link](https://example.com) with inline $x+y$.

The KSBA compactification generalizes the Deligne-Mumford compactification \\( \\overline{{ \\mathcal{M}_{g, n} }} \\) [@DM69] of \\( { \\mathcal{M}_{g, n} } \\), the moduli space of genus \\( g \\) curves with \\( n \\) marked points, to higher-dimensional varieties.

::: {.definition title="$(K+D)$-Trivial Polarized Involution Pairs"}
A $(K+D)$-trivial polarized involution pair is a triple $(X,D,\\iota)$.
:::

\\begin{align*}
\\{ \\phi_i\\colon U_i \\to \\RR^n \\}
.\\end{align*}

such that for each nonempty overlap $U_i \\cap U_j$, the transition maps

\\begin{align*}
\\phi_j \\circ \\phi_i^{-1} \\colon \\phi_i(U_i \\cap U_j) \\to \\phi_j(U_i \\cap U_j)
.\\end{align*}

The discriminant of the lattice is

\\[
\\Delta_{E_8} = 1
\\]

## Attributed heading {#sec:attributed .unnumbered}

Outside rendering probe.
`;

describe("assembled Markdown rendering", function () {
  let appProcess: ChildProcess | undefined;
  let browser: Browser | undefined;
  let page: Page | undefined;
  let fixtureRoot: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-markdown-rendering-e2e-", {
      documentName: "rendering.md",
      documentContents: DOCUMENT,
    });
    fixtureRoot = fixture.root;

    const app = await attach(fixture.configDirectory, rendererEvents);
    appProcess = app.appProcess;
    browser = app.browser;
    getOutput = app.getOutput;
    page = await findEditorPage(app.browser, this.timeout());

    const editor = page.locator(".cm-content");
    await editor.waitFor({ state: "visible", timeout: this.timeout() });
    await assertEventuallyDocument(editor, DOCUMENT, this.timeout());

    // Keep the caret away from every construct whose source is intentionally
    // revealed while selected. This is a user interaction against the actual
    // editor DOM, not a direct CodeMirror state injection.
    const outside = page.locator(".cm-line", { hasText: "Outside rendering probe." });
    await outside.click();
  });

  after(async function () {
    if (page !== undefined) {
      screenshots.set("markdown-rendering.png", await page.screenshot());
    }
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      path.join(tmpdir(), "zettlr-markdown-rendering-e2e-latest"),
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

  it("renders ordinary Markdown and Pandoc constructs through the production editor", async function () {
    assert.ok(page !== undefined, "the assembled editor page must be available");

    assert.equal(
      (await page.locator('[data-statusbar-item="rendering-mode"]').innerText()).trim(),
      "Preview",
      "the production configuration must actually request preview rendering",
    );

    const heading = page.locator(".cm-line", { hasText: "Rendered heading" }).first();
    assert.equal(
      (await heading.innerText()).trim(),
      "Rendered heading",
      "heading syntax must be rendered away",
    );

    const prose = page.locator(".cm-line", { hasText: "Ordinary emphasis" }).first();
    const proseText = await prose.innerText();
    assert.ok(
      !proseText.includes("*emphasis*"),
      `emphasis markers remain visible: ${JSON.stringify(proseText)}`,
    );
    assert.ok(
      !proseText.includes("https://example.com"),
      `link target remains visible: ${JSON.stringify(proseText)}`,
    );

    assert.ok(
      (await page.locator('.preview-math[data-equation="x+y"]').count()) > 0,
      "inline math must render",
    );
    await equationsAreTypeset(page);
    // Every math widget the editor mounts records its TeX source in
    // data-equation (render-math.ts); a widget without it is a broken render.
    const equations = await page.locator(".preview-math").evaluateAll((elements: HTMLElement[]) =>
      elements.map((element) => {
        const equation = element.dataset.equation;
        if (equation === undefined)
          throw new Error(`a math widget carries no data-equation: ${element.outerHTML}`);
        return equation;
      }),
    );
    for (const equation of [
      " \\overline{{ \\mathcal{M}_{g, n} }} ",
      " { \\mathcal{M}_{g, n} } ",
      " g ",
      " n ",
    ]) {
      assert.ok(
        equations.includes(equation),
        `assembled editor did not render Pandoc \\( … \\) equation ${JSON.stringify(equation)}; rendered equations: ${JSON.stringify(equations)}`,
      );
    }
    const alignWidgets = await page
      .locator(".preview-math")
      .evaluateAll((elements: HTMLElement[]) =>
        elements
          .filter((element) => element.dataset.equation?.startsWith("\\begin{align*}") === true)
          .map((element) => {
            const container = element.querySelector("mjx-container");
            if (container === null)
              throw new Error(`MathJax rendered no container for ${element.outerHTML}`);
            return {
              equation: element.dataset.equation,
              display: container.getAttribute("display"),
            };
          }),
      );
    assert.equal(
      alignWidgets.length,
      2,
      `expected both align* environments to render; got ${JSON.stringify(alignWidgets)}`,
    );
    assert.ok(
      alignWidgets.every((widget) => widget.display === "true"),
      `align* environments must render as display math: ${JSON.stringify(alignWidgets)}`,
    );
    assert.ok(
      (await page.locator('pandoc-div-wrapper[data-pandoc-div-family="definition"]').count()) > 0,
      "the definition fenced div must render as a semantic container",
    );
    assert.ok(
      (await page.locator('pandoc-div-open-wrapper[data-pandoc-div-state="inactive"]').count()) > 0,
      "the inactive fenced-div opening must render",
    );
    assert.deepEqual(
      rendererEvents,
      [],
      `the renderer reported errors while Markdown rendering was exercised:\n${rendererEvents.join("\n")}`,
    );
  });

  it("renders \\[ \\] as display math (#47)", async function () {
    assert.ok(page !== undefined, "editor page was not initialized");

    await equationsAreTypeset(page);
    const widgets = await page.locator(".preview-math").evaluateAll((elements: HTMLElement[]) =>
      elements
        .filter((element) => element.dataset.equation?.includes("\\Delta_{E_8} = 1") === true)
        .map((element) => ({
          equation: element.dataset.equation,
          display: element.querySelector("mjx-container")?.getAttribute("display"),
        })),
    );

    assert.equal(widgets.length, 1, `the block renders one time: ${JSON.stringify(widgets)}`);
    assert.equal(widgets[0].display, "true", "MathJax typesets the block as display math");
    // The delimiters are source, and the rendered block shows none of them.
    assert.equal(
      await page.locator(".cm-line", { hasText: "\\Delta_{E_8}" }).count(),
      0,
      "no line shows the source of the block while the cursor is elsewhere",
    );
  });

  it("hides the attribute block of a heading, and shows it on the line of the cursor (#47)", async function () {
    assert.ok(page !== undefined, "editor page was not initialized");
    const heading = page.locator(".cm-line", { hasText: "Attributed heading" }).first();

    assert.equal(
      (await heading.innerText()).trim(),
      "Attributed heading",
      "the heading shows its text without the attribute block",
    );

    // The count of the references of a labelled heading lies over the middle
    // of its line: the click goes to the start of the line.
    await heading.click({ position: { x: 4, y: 4 } });
    await page.waitForFunction(
      (element) => element?.textContent?.includes("{#sec:attributed .unnumbered}") === true,
      await heading.elementHandle(),
      { timeout: 10_000 },
    );
    screenshots.set("attribute-block-revealed.png", await page.screenshot());

    // The cursor leaves the line, and the block is hidden again.
    await page.locator(".cm-line", { hasText: "Outside rendering probe." }).click();
    await page.waitForFunction(
      (element) => element?.textContent?.trim() === "Attributed heading",
      await heading.elementHandle(),
      { timeout: 10_000 },
    );
  });
});

async function assertEventuallyDocument(
  editor: ReturnType<Page["locator"]>,
  expected: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const current = await editor.getAttribute("data-document-text").catch(() => null);
    if (current === expected) {
      return;
    }
    // CodeMirror's content DOM is the authoritative fallback when the editor
    // does not expose a test-only document attribute.
    if ((await editor.innerText()).includes("Outside rendering probe.")) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("the fixture document did not appear in the assembled editor");
}
