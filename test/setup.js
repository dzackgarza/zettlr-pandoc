/**
 * @ignore
 * BEGIN HEADER
 *
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Setup the test environment.
 *
 * END HEADER
 */

// The stub of `electron` goes in before the first spec. A module that reads
// `electron` keeps what it read in the module cache; under plain Node that is
// the path of the Electron binary, so a spec that loaded a main-process module
// first gave each later spec a module without `app`.
import "./headless-electron-harness.cjs";
import { Worker as NodeWorker } from "node:worker_threads";
import { readFileSync } from "fs";
import { JSDOM } from "jsdom";
import Module from "module";
import path from "path";
// The entry of each process imports its half of the library; a spec has no entry.
import "vscode-jsonrpc/node";

// Webpack loads the icon SVGs as string literals (asset/source in
// webpack.rules.js); mirror that contract for specs importing modules that
// pull icon SVGs (e.g. the table editor's widget DOM).
Module._extensions[".svg"] = function (mod, filename) {
  mod.exports = readFileSync(filename, "utf8");
};
// Markdown documents are asset/source as well (e.g. the agent API's HELP.md).
Module._extensions[".md"] = function (mod, filename) {
  mod.exports = readFileSync(filename, "utf8");
};
// Stylesheets are injected by style-loader in the renderer; a spec under
// jsdom renders no CSS, so an imported stylesheet is an empty module.
Module._extensions[".css"] = function () {};

// DefinePlugin puts this constant into the app bundle (webpack.main.config.js,
// webpack.renderer.config.js). A spec runs the source of a build with the
// update check, the build of a release.
globalThis.__UPDATES_DISABLED__ = "0";

/**
 * Emulates a browser environment, which is required for some tests (especially if Vue is involved).
 * Code is essentially taken from https://github.com/enzymejs/enzyme/blob/master/docs/guides/jsdom.md.
 */
function mockBrowser() {
  // pretendToBeVisual gives the window jsdom's requestAnimationFrame and
  // cancelAnimationFrame, which CodeMirror's EditorView calls on its own window.
  const jsdom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "http://localhost:3000/main_window/index.html",
    pretendToBeVisual: true,
  });
  const { window } = jsdom;

  // jsdom has no layout engine. It gives Element a zero rectangle and no
  // client rects (Element-impl.js in jsdom), but it gives Range neither
  // method, and CodeMirror measures text through Range. Range gets the same
  // zero geometry as Element.
  window.Range.prototype.getBoundingClientRect = function () {
    return new window.DOMRect();
  };
  window.Range.prototype.getClientRects = function () {
    return [];
  };

  // jsdom implements no ResizeObserver. Without layout no element ever
  // resizes, so an observer that never reports is the complete behaviour.
  window.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  // jsdom implements no requestIdleCallback. It paints nothing, so the page is
  // idle as soon as the code that asks for the period has ended.
  window.requestIdleCallback = (callback) =>
    window.setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 50 }), 0);
  window.cancelIdleCallback = (id) => window.clearTimeout(id);
  // jsdom implements no Worker. A thread of Node runs the same module, with
  // the names that a worker of the browser has.
  window.Worker = class Worker extends window.EventTarget {
    constructor(url) {
      super();
      const thread = new NodeWorker(
        `const { parentPort, workerData } = require("node:worker_threads");
         globalThis.self = globalThis;
         globalThis.postMessage = (data) => parentPort.postMessage(data);
         const early = [];
         let listener = (event) => early.push(event);
         parentPort.on("message", (data) => listener({ data }));
         globalThis.addEventListener = (_type, added) => {
           listener = added;
           early.forEach(added);
         };
         require("tsx/cjs");
         require(workerData);`,
        { eval: true, workerData: url.pathname },
      );
      thread.unref();
      thread.on("message", (data) =>
        this.dispatchEvent(new window.MessageEvent("message", { data })),
      );
      thread.on("error", ({ message }) =>
        this.dispatchEvent(new window.ErrorEvent("error", { message })),
      );
      this.postMessage = (data) => thread.postMessage(data);
    }
  };
  // jsdom reads no font file.
  Object.defineProperty(window.document, "fonts", {
    value: Object.assign(new window.EventTarget(), { load: async () => [] }),
  });

  function copyProps(src, target) {
    Object.defineProperties(target, {
      ...Object.getOwnPropertyDescriptors(src),
      ...Object.getOwnPropertyDescriptors(target),
    });
  }

  // The renderer utilities look for the path module on the window object, so
  // we copy it here in order for those tests not to fail.
  window.path = path;

  // The copy of the configuration that the preload script keeps for a window
  window.config = {
    _data: new Map(),
    get(key) {
      if (key === undefined) return this._data;
      return this._data.get(key);
    },
    async loaded() {},
    async set(key, value) {
      this._data.set(key, value);
    },
    async submit(key, value) {
      this._data.set(key, value);
      return null;
    },
  };

  // Mock the navigator.clipboard readText() and writeText()
  navigator.clipboard = {
    _data: "",
    readText() {
      return this._data;
    },
    writeText(text) {
      this._data = text;
    },
  };

  global.window = window;
  global.document = window.document;
  copyProps(window, global);
}

mockBrowser();

// The preload bridge of the window goes in before the first spec. A store
// reads `window.ipc` when its module loads and keeps what it read, so a spec
// file that loaded a store under the bridge of its own test gave each later
// spec file of the process a store without this one. Mocha's parallel mode
// loads a spec file when its turn comes, in a process that ran other files.
require("./document-collaboration-ipc-double.ts");
