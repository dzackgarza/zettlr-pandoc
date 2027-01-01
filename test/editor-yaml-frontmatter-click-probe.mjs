import path from "node:path";
import { openScene, outputDirectory } from "./visual/scene.mjs";

const view = await openScene({
  width: 1000,
  height: 720,
  userData: path.join(outputDirectory, "yaml-click-user-data"),
  args: ["--ozone-platform=x11", "--disable-gpu"],
});

await view.open(
  "yaml-frontmatter-click.html",
  `<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; min-height: 100%; background: #fff; color: #222; }
  body { padding: 24px; box-sizing: border-box; }
  #editor { max-width: 820px; margin: 0 auto; }
  #editor > .cm-editor { height: 600px; }
  #editor > .cm-editor > .cm-scroller { padding: 18px 22px 60px; overflow: auto; }
</style></head><body><main id="editor"></main><script src="./yaml-frontmatter-click-bundle.js"></script></body></html>`,
);
const { page } = view;
await page.evaluate(() => window.yamlClickReady);

const state = () => page.evaluate(() => window.yamlClickState());
const reset = () => page.evaluate(() => window.yamlClickReset());
const click = async ({ x, y }) => page.mouse.click(Math.round(x), Math.round(y));
const target = (text) => page.evaluate((text) => window.yamlClickTarget(text), text);
const clickTitle = async () => click(await page.evaluate(() => window.yamlTitleTarget()));

const results = [];
for (const text of ["Cursor mapping proof", "compactification", "A. Author", "false"]) {
  await reset();
  const { x, y, from, to } = await target(text);
  await click({ x, y });
  results.push({ text, from, to, state: await state() });
}

await reset();
await click(await target("Cursor mapping proof"));
await page.keyboard.press("End");
await page.keyboard.insertText(" updated");
const edited = await state();

await reset();
await clickTitle();
const folded = await state();
await page.keyboard.insertText("X");
const typedAfterFold = await state();
await clickTitle();
const unfolded = await state();
await page.keyboard.insertText("Y");
const typedAfterUnfold = await state();

await click(await target("Cursor mapping proof"));
const inCard = await state();
await page.keyboard.press("PageDown");
const pageDown = await state();

process.stdout.write(
  `${JSON.stringify({
    results,
    edited,
    folded,
    typedAfterFold,
    unfolded,
    typedAfterUnfold,
    inCard,
    pageDown,
  })}\n`,
);
await view.close();
