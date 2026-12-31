const rules = require("./webpack.rules");
const CopyWebpackPlugin = require("copy-webpack-plugin");
const TerserPlugin = require("terser-webpack-plugin");
const path = require("path");

const { VueLoaderPlugin } = require("vue-loader");
const { DefinePlugin } = require("webpack");
const { gitCommitHash } = require("./scripts/get-git-hash.js");
const isLocalPackage = process.env.ZETTLR_LOCAL_PACKAGE === "1";

const plugins = [
  // Apply webpack rules to the corresponding language blocks in .vue files
  new VueLoaderPlugin(),
  new CopyWebpackPlugin({
    patterns: [
      {
        from: "node_modules/@mathjax/mathjax-newcm-font/chtml/woff2",
        to: "mathjax",
      },
      {
        from: "node_modules/@mathjax/mathjax-mhchem-font-extension/chtml/woff2",
        to: "mathjax",
      },
    ],
  }),

  // Set a few Vue 3 options; see: http://link.vuejs.org/feature-flags
  new DefinePlugin({
    __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: false,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false, // New in Vue 3.4
    // Quote from the docs: "Note that because the plugin does a direct text
    // replacement, the value given to it must include actual quotes inside of
    // the string itself. Typically, this is done either with alternate quotes,
    // such as '"production"', or by using JSON.stringify('production')."
    __GIT_COMMIT_HASH__: JSON.stringify(gitCommitHash()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    __UPDATES_DISABLED__: JSON.stringify(
      process.env.ZETTLR_DISABLE_UPDATE_CHECK !== undefined ? "1" : "0",
    ),
  }),
];

const editorModules = path.resolve(__dirname, "source/common/modules/markdown-editor");
const editorPackage = path.resolve(__dirname, "packages/pandoc-editor/src");

rules.push({
  // `ensureSyntaxTree` and `forceParsing` parse to the end of a document while
  // the caller waits, so only a command that the author starts may have them
  // (#262). The rest of the editor imports packages/pandoc-editor/src/language.ts.
  include: path.dirname(require.resolve("@codemirror/language")),
  issuer: {
    or: [editorModules, editorPackage],
    not: [path.join(editorModules, "commands"), path.join(editorPackage, "language.ts")],
  },
  use: path.resolve(__dirname, "scripts/refuse-module.js"),
});

rules.push({
  test: /\.less$/,
  use: [
    {
      loader: "style-loader", // Create style nodes from JS strings
    },
    {
      loader: "css-loader", // Translate CSS into JS string
    },
    {
      loader: "less-loader", // Compile Less to CSS
    },
  ],
});

module.exports = {
  module: { rules },
  // The following line of code serves two purposes: While we're in develop
  // (NODE_ENV = develop), emit source maps so we have an easy time finding the
  // origin of bugs or performance bottlenecks. But since source maps are a
  // whopping 60MB large at the time of writing (July 2021), we disable these
  // in production (i.e. when we ship to users). NOTE, however, that these env-
  // variables must be set, which we're doing using cross-env in package.json.
  devtool: process.env.NODE_ENV === "production" ? false : "source-map",
  optimization: {
    // The installed desktop launcher needs a runnable packaged app, not a
    // release artifact. Minifying all 14 renderer entrypoints with Terser was
    // measured at ~5 minutes on this workstation even with two workers. Keep
    // release/`just package` output minified, but let the explicit local
    // package profile skip this pure distribution-size optimization.
    minimize: process.env.NODE_ENV === "production" && !isLocalPackage,
    // terser-webpack-plugin defaults to os.cpus().length - 1 workers, and
    // jest-worker runs them as THREADS, so every worker's V8 heap counts toward
    // the one webpack process's RSS: measured 7737 MiB peak across 14 renderer
    // entries on a 12-core machine. That is what earlyoom kills mid-build,
    // leaving forge to report the signal death as exit 0. Output is unchanged —
    // only how many chunks are minified at once.
    minimizer: [new TerserPlugin({ parallel: 2 })],
  },
  plugins,
  resolve: {
    extensions: [".js", ".ts", ".jsx", ".tsx", ".css", ".less", ".vue"],
    alias: {
      source: [path.resolve(__dirname, "source")],
      "@common": [path.resolve(__dirname, "source/common")],
      "@providers": [path.resolve(__dirname, "source/app/service-providers")],
      "@dts": [path.resolve(__dirname, "source/types")],
      // fzf publishes `"type": "module"` yet routes require() to a UMD file,
      // which webpack then parses as an ESM file with zero exports. Since
      // ts-loader emits CommonJS (webpack.rules.js), `import { Fzf }` becomes
      // exactly such a require. Point the bare specifier straight at the ES
      // build (the package's exports map blocks deep imports, an alias does
      // not) so webpack's interop serves the real named exports.
      fzf: path.resolve(__dirname, "node_modules/fzf/dist/fzf.es.js"),
    },
    fallback: {
      // Don't polyfill these modules
      path: false,
      fs: false,
    },
  },
};
