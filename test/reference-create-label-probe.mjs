// Drives the Create-reference-label dialog and the offer to rename an edited
// label with REAL Chromium keyboard input, modeled on
// reference-search-overlay-probe.mjs. Loads the webpack bundle produced by
// visual-build.cjs, mounts the dialog with the raw reference-workspace
// fixture documents, types slugs in place of the proposed one, presses Enter,
// types on, runs the scene of the offer, screenshots the rendered states, and prints one JSON
// result line the spec asserts on.

import { readFileSync } from "node:fs";
import path from "node:path";
import { openScene, outputDirectory } from "./visual/scene.mjs";

// The proposed 'torelli' is taken: thm:torelli is defined twice.
// thm:torelli-note is defined nowhere.
const NEW_SLUG = "torelli-note";
/** Slugs that Pandoc does not read as one key. */
const INVALID_SLUGS = ["my key", "a}b", "a--b", "end."];

const fixtureRoot = path.join(import.meta.dirname, "fixtures", "reference-workspace");
const documents = [
  path.join(fixtureRoot, "ProjectA", "Theorems.md"),
  path.join(fixtureRoot, "ProjectA", "Halphen_Surfaces.md"),
  path.join(fixtureRoot, "ProjectA", "Coble_Lattice_Table.md"),
  path.join(fixtureRoot, "ProjectB", "Other_Paper.md"),
  path.join(fixtureRoot, "Standalone_Notes.md"),
].map((documentPath) => ({
  path: documentPath,
  content: readFileSync(documentPath, "utf-8"),
}));

const theoremsDocument = documents[0];

const view = await openScene({
  width: 1100,
  height: 760,
  userData: path.join(outputDirectory, "user-data"),
  args: ["--ozone-platform=x11", "--disable-gpu"],
});

await view.open(
  "reference-create-label.html",
  `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body, #app { margin: 0; width: 100%; min-height: 100%; background: #e9eaec; color: #222; }
  </style></head><body><main id="app"></main><script src="./reference-create-label-bundle.js"></script></body></html>`,
);

const readiness = await view.page.evaluate(() => typeof window.createLabelProbeMount);
if (readiness !== "function") {
  throw new Error(
    `reference-create-label-entry did not initialize (createLabelProbeMount is ${readiness})`,
  );
}

const mountReport = await view.page.evaluate(
  (docs) => window.createLabelProbeMount(docs),
  documents,
);

let initialState = null;
let invalidStates = [];
let narrowedState = null;
let textAfterDialog = null;
let createIntents = [];
const screenshots = [];
if (mountReport.componentAvailable === true) {
  await view.browserWindow.evaluate((window) => {
    window.focus();
    window.webContents.focus();
  });
  initialState = await view.page.evaluate(() => window.createLabelProbeState());
  await view.capture("create-label-initial-taken");
  screenshots.push("create-label-initial-taken.png");

  for (const slug of INVALID_SLUGS) {
    await view.page.keyboard.type(slug);
    await view.page.keyboard.press("Enter");
    invalidStates.push(await view.page.evaluate(() => window.createLabelProbeState()));
    await view.page.keyboard.press("Control+A");
  }
  await view.page.keyboard.type(NEW_SLUG);
  narrowedState = await view.page.evaluate(() => window.createLabelProbeState());
  await view.capture("create-label-unique-slug");
  screenshots.push("create-label-unique-slug.png");

  await view.page.keyboard.press("Enter");
  await view.page.keyboard.type("and on");
  await view.page.waitForFunction(() => document.querySelector("#text").value.length === 6);
  textAfterDialog = await view.page.evaluate(() => document.querySelector("#text").value);
  createIntents = await view.page.evaluate(() => window.createLabelProbeCreateIntents());
  await view.capture("create-label-after-confirm");
  screenshots.push("create-label-after-confirm.png");
}

const renameOffer = await view.page.evaluate(
  (document) => window.renameOfferProbeRun(document),
  theoremsDocument,
);
await view.capture("rename-offer-scene");
screenshots.push("rename-offer-scene.png");

process.stdout.write(
  `${JSON.stringify({
    componentAvailable: mountReport.componentAvailable === true,
    componentFailure: mountReport.componentFailure ?? null,
    initialState,
    invalidStates,
    narrowedState,
    textAfterDialog,
    createIntents,
    renameOffer,
    screenshots,
  })}\n`,
);
await view.close();
