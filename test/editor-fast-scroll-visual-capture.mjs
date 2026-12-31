import { mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { openScene, outputDirectory } from "./visual/scene.mjs";

await mkdir(outputDirectory, { recursive: true });

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #fff; }
  #editor { width: 920px; height: 620px; margin: 20px auto; border: 1px solid #ccc; }
  .cm-editor { height: 100%; font-size: 16px; line-height: 1.45; }
  .cm-scroller { overflow-y: auto; overflow-x: hidden; }
</style></head><body><main id="editor"></main>
<script>
window.ipc = { on: () => () => {}, invoke: async () => undefined, send: () => {} }
window.config = { get: () => undefined, set: () => {} }
</script>
<script src="./fast-scroll-visual-bundle.js"></script></body></html>`;

const scene = await openScene({
  width: 1000,
  height: 700,
  args: ["--ozone-platform=x11", "--disable-gpu"],
});
try {
  await scene.open("fast-scroll.html", html);
  await scene.page.evaluate(() => window.captureReady);
  const scroller = scene.page.locator(".cm-scroller");
  await scroller.hover();

  const samples = [];
  for (let index = 0; index < 8; index += 1) {
    await scene.page.mouse.wheel(0, 4200);
    await scene.page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const sample = await scene.page.evaluate(() => window.fastScrollCoverage());
    samples.push(sample);
    if (sample.visibleLineCount === 0) {
      throw new Error(
        `fast scroll exposed a viewport with no rendered lines: ${JSON.stringify(sample)}`,
      );
    }
    // `renderedBelowPx` is reported, not judged. The editor draws the margin of
    // CodeMirror below the window; the limit of 1500 px that stood here was
    // written for a patch that drew 5000 px (#270). An offscreen window does not
    // show what Chromium puts on a screen between two frames of the page: look
    // at a window on a display while the scroll bar is dragged.
  }

  console.log(JSON.stringify({ samples }, null, 2));
  await scene.capture("fast-scroll-coverage");
} finally {
  await scene.close();
}
