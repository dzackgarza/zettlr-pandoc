const CopyWebpackPlugin = require("copy-webpack-plugin");
const { DefinePlugin } = require("webpack");
const path = require("path");
const rules = require("./webpack.rules");
const { gitCommitHash } = require("./scripts/get-git-hash.js");
const { EXPORT_MATHJAX_FILES } = require("./scripts/export-mathjax.js");
const { EXPORT_REVEALJS_FILES } = require("./scripts/export-revealjs.js");
const isLocalPackage = process.env.ZETTLR_LOCAL_PACKAGE === "1";

// The layer of each module that the bundle of the main process holds.
const MAIN_PROCESS = "main-process";

const config = {
  entry: {
    // The file that runs in the main process (`main` of package.json).
    index: { import: "./source/main.ts", layer: MAIN_PROCESS },
    // The program of the worker thread that reads a citation database
    // (BUNDLED_DATABASE_LOADER_THREAD). A worker thread loads a file of its
    // own, so the program is a bundle beside the main one.
    "database-loader-worker": "./source/workspace-service/citations/util/database-loader-worker.ts",
    // The program of the worker thread that watches the open roots
    // (BUNDLED_WATCHER_THREAD).
    "watcher-thread": "./source/workspace-service/workspace-index/watcher-thread.ts",
    // The program of the workspace service, a utility process
    // (BUNDLED_WORKSPACE_SERVICE).
    "workspace-service": "./source/workspace-service/index.ts",
  },
  output: { filename: "[name].cjs" },
  mode: process.env.NODE_ENV === "production" ? "production" : "development",
  optimization: {
    // Local desktop rebuilds are launch artifacts, not distribution files.
    // Preserve production semantics/tree-shaking while skipping the expensive
    // minifier pass. Release and ordinary package builds remain minified.
    minimize: process.env.NODE_ENV === "production" && !isLocalPackage,
  },
  module: {
    rules: [
      ...rules,
      {
        // The main process handles the input of each window, so it computes
        // nothing from the text of a document or from the workspace (#260).
        // The parser belongs to the workspace service and to the windows; the
        // modules of the service (index, search, lint, links, tags,
        // references, citations, TikZ) belong to the service alone. An import
        // of a type leaves no module in the bundle.
        issuerLayer: MAIN_PROCESS,
        include: [
          path.resolve(__dirname, "packages/pandoc-editor/src/parser"),
          path.resolve(__dirname, "source/workspace-service"),
        ],
        use: path.resolve(__dirname, "scripts/refuse-module.js"),
      },
    ],
  },
  plugins: [
    new CopyWebpackPlugin({
      patterns: [
        // These are all static files that simply need to be bundled with the
        // application; we'll just copy them over from the static folder.
        { from: "static/tutorial", to: "tutorial" },
        { from: "static/dict", to: "dict" },
        { from: "static/lang", to: "lang" },
        { from: "static/csl-locales", to: "assets/csl-locales" },
        { from: "static/csl-styles", to: "assets/csl-styles" },
        { from: "static/defaults", to: "assets/defaults" },
        { from: "static/completions", to: "assets/completions" },
        ...EXPORT_MATHJAX_FILES.map(({ from, to }) => ({ from, to: `assets/mathjax/${to}` })),
        ...EXPORT_REVEALJS_FILES.map(({ from, to }) => ({ from, to: `assets/revealjs/${to}` })),
        { from: "static/lua-filter", to: "assets/lua-filter" },
        // The vendored TikZ pipeline (issue #14): filter, per-figure
        // template, and the styles tree the template \usepackage's.
        { from: "resources/icons/icon.ico", to: "assets/icons" },
        { from: "resources/icons/png", to: "assets/icons/png" },
        {
          from: "resources/icons/macOS-menubar",
          to: "assets/icons/macOS-menubar",
        },
        // Agent API OpenAPI spec (Task 11)
        {
          from: "source/app/service-providers/agent-api/openapi.yaml",
          to: "assets/openapi.yaml",
        },
      ],
    }),
    new DefinePlugin({
      __GIT_COMMIT_HASH__: JSON.stringify(gitCommitHash()),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
      __UPDATES_DISABLED__: JSON.stringify(
        process.env.ZETTLR_DISABLE_UPDATE_CHECK !== undefined ? "1" : "0",
      ),
    }),
  ],
  resolve: {
    extensions: [".js", ".ts", ".jsx", ".tsx", ".css", ".json"],
    alias: {
      source: [path.resolve(__dirname, "source")],
      "@common": [path.resolve(__dirname, "source/common")],
      "@providers": [path.resolve(__dirname, "source/app/service-providers")],
      "@dts": [path.resolve(__dirname, "source/types")],
      // The ES build of fzf, for the reason in webpack.renderer.config.js.
      fzf: path.resolve(__dirname, "node_modules/fzf/dist/fzf.es.js"),
    },
  },
};

/**
 * The main-process configuration for one target platform. forge.config.js
 * passes the target platform, which only its generateAssets hook knows.
 */
module.exports = function createMainConfig(targetPlatform) {
  // fsevents exists only on macOS; embedding it breaks Linux and Windows
  // builds (https://github.com/paulmillr/chokidar/issues/618#issuecomment-392618390).
  const externals = targetPlatform === "darwin" ? {} : { fsevents: "require('fsevents')" };
  return { ...config, externals };
};
