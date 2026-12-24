// Renders an exported HTML file in the shipping Chromium and captures the
// post-MathJax DOM, a screenshot, each request of the page to another
// machine (`<result.html>.requests.json`), each error of the page: an
// exception that no script caught and each error line of its console
// (`<result.html>.errors.json`), and the address of each worker that the
// page started (`<result.html>.workers.json`).
//
// Usage: node test/pandoc-math-html-probe.mjs <html-file> <screenshot.png> <result.html> <formula-selector> <formula-count>
//
// The probe waits until the page has <formula-count> elements that match
// <formula-selector>: the typeset formulas of the export.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openScene } from "./visual/scene.mjs";

const [inputFile, screenshotFile, resultFile, formulaSelector, formulaCountText] =
  process.argv.slice(-5);
const formulaCount = Number(formulaCountText);
if (!Number.isInteger(formulaCount)) {
  throw new Error(`The number of formulas is no integer: ${formulaCountText}`);
}

const view = await openScene({
  width: 800,
  height: 600,
  userData: path.join(path.dirname(screenshotFile), "user-data"),
});

// Each request of the page that goes to another machine: a page that needs
// the network is no self-contained export.
const requestsToOtherMachines = [];
view.page.on("request", (request) => {
  const url = request.url();
  // An address of the page itself: a file, data of the page, or a blob that
  // a script of the page made.
  const ownAddress = ["file:", "data:", "about:", "blob:"].some((scheme) => url.startsWith(scheme));
  if (!ownAddress) {
    requestsToOtherMachines.push(url);
  }
});

// Each worker that the page starts. MathJax 4 starts its speech worker from
// a blob; a browser refuses the script of that worker to a page of a file,
// and how it reports the refusal is not the same in each browser.
const workers = [];
view.page.on("worker", (worker) => {
  workers.push(worker.url());
});

const errors = [];
view.page.on("pageerror", (error) => {
  errors.push(`uncaught: ${error.message}`);
});
view.page.on("console", (message) => {
  if (message.type() === "error") {
    errors.push(`console: ${message.text()}`);
  }
});

await view.page.goto(pathToFileURL(inputFile).href);
await view.page.waitForFunction(
  ({ selector, count }) => document.querySelectorAll(selector).length === count,
  { selector: formulaSelector, count: formulaCount },
  { timeout: 15000 },
);

const html = await view.page.evaluate(() => document.documentElement.outerHTML);
await view.page.screenshot({ path: screenshotFile });
await writeFile(resultFile, html);
await writeFile(`${resultFile}.requests.json`, JSON.stringify(requestsToOtherMachines));
await writeFile(`${resultFile}.errors.json`, JSON.stringify(errors));
await writeFile(`${resultFile}.workers.json`, JSON.stringify(workers));
await view.close();
