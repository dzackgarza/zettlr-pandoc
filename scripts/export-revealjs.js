/**
 * The reveal.js of a reveal.js export (`export-revealjs.ts`): the files that
 * the reveal.js template of Pandoc names under `$revealjs-url$`.
 * `webpack.main.config.js` copies them to `.webpack/main/assets/revealjs`,
 * which the package keeps outside `app.asar` (`forge.config.js`); a spec and
 * the export harness copy them to a folder of their own with
 * `copyExportRevealJs`.
 *
 * The folder has the layout of the reveal.js package, so an export names
 * one place and nothing else: the template reads `dist/reveal.js`, the
 * styles and the themes of `dist`, and the plugins of `plugin` below it.
 * Pandoc reads the files when it embeds them (`embed-resources`); the
 * browser of a deck that embeds nothing reads them itself.
 */
const { cp } = require("fs/promises");
const path = require("path");

const EXPORT_REVEALJS_FILES = [
  { from: "node_modules/reveal.js/dist", to: "dist" },
  { from: "node_modules/reveal.js/plugin", to: "plugin" },
  { from: "node_modules/reveal.js/LICENSE", to: "LICENSE" },
];

/**
 * Copies the reveal.js of a reveal.js export from the dependencies of the
 * repository into `directory`.
 *
 * @param {string} directory
 * @returns {Promise<void>}
 */
async function copyExportRevealJs(directory) {
  const repository = path.join(__dirname, "..");
  for (const { from, to } of EXPORT_REVEALJS_FILES) {
    await cp(path.join(repository, from), path.join(directory, to), { recursive: true });
  }
}

module.exports = { EXPORT_REVEALJS_FILES, copyExportRevealJs };
