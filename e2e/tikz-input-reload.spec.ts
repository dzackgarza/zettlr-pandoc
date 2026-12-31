import { strict as assert } from "node:assert";
import { rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { attach, createFixture, findEditorPage, shutdown } from "./support/electron-app";

describe("External TikZ input", function () {
  const cases = [
    "recovers from a failed render",
    "follows an atomic nested save",
    "recovers when a deleted input returns",
  ] as const;
  for (const scenario of cases) {
    it(scenario, async function () {
      const doc = "Cursor stays here.\n\n\\input{diagram.tikz}\n";
      const fixture = await createFixture("zettlr-tikz-input-", {
        documentName: "main.md",
        documentContents: doc,
      });
      const dir = path.dirname(fixture.documentPath);
      const file = path.join(dir, "diagram.tikz");
      const nested = path.join(dir, "nested.tikz");
      const figure = (label: string) =>
        '\\begin{tikzcd}\nA \\arrow[r,"' + label + '"] & B\n\\end{tikzcd}\n';
      await writeFile(nested, "h");
      await writeFile(file, figure(scenario === cases[0] ? "f(P,X)" : "{\\input{nested.tikz}}"));
      const app = await attach(fixture.configDirectory, []);
      try {
        const page = await findEditorPage(app.browser, this.timeout());
        const widget = page.locator(".cm-content .tikz-figure");
        const failure = widget.locator(".tikz-error");
        const svg = widget.locator(".tikz-rendered-frame svg").first();
        const selection = () =>
          page.evaluate(
            "document.querySelector('.cm-content').cmTile.root.view.state.selection.toJSON()",
          );
        const ready = async () => {
          try {
            await svg.waitFor({ state: "visible" });
          } catch (error) {
            throw new Error("Expected figure: " + (await widget.textContent())?.slice(0, 950), {
              cause: error,
            });
          }
        };
        if (scenario === cases[0]) {
          await failure.waitFor({ state: "visible" });
          const message = (await failure.textContent()) ?? "";
          assert.match(message, /pgfkeys|\/tikz\/X\)/u, message.slice(0, 950));
        } else {
          await ready();
        }
        const before = await selection();
        if (scenario === cases[0]) {
          await writeFile(file, figure("{f(P,X)}"));
        } else if (scenario === cases[1]) {
          const previous = await svg.innerHTML();
          await writeFile(nested + ".new", "k");
          await rename(nested + ".new", nested);
          await page.waitForFunction((old) => {
            const next = document.querySelector(
              ".cm-content .tikz-figure .tikz-rendered-frame svg",
            );
            return next !== null && next.innerHTML !== old;
          }, previous);
        } else {
          await rename(nested, nested + ".away");
          await failure.waitFor({ state: "visible" });
          assert.match((await failure.textContent()) ?? "", /nested\.tikz/);
          await rename(nested + ".away", nested);
        }
        await ready();
        assert.deepEqual(await selection(), before);
        assert.equal(
          await page.evaluate(
            "document.querySelector('.cm-content').cmTile.root.view.state.doc.toString()",
          ),
          doc,
        );
      } finally {
        await shutdown(app.browser, app.appProcess);
        await rm(fixture.root, { recursive: true, force: true });
      }
    });
  }
});
