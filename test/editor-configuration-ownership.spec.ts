/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Ownership of the editor configuration
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     The window gives the editor a configuration that the window
 *                  made from its reactive configuration store. The editor
 *                  keeps its own copy in the order it needs. The configuration
 *                  of the window stays as the window made it, so the window
 *                  sees no change that it must send to the editor again.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { EditorView } from "@codemirror/view";
import { DocumentType } from "@dts/common/documents";
import { strict as assert } from "assert";
import MarkdownEditor, { type DocumentAuthorityAPI } from "source/common/modules/markdown-editor";
import { toggleReadability } from "source/common/modules/markdown-editor/renderers/readability";
import {
  configField,
  type EditorWindowConfiguration,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import _ from "underscore";
import { reactive, watchEffect } from "vue";
import arrowReplacements from "./fixtures/autocorrect-arrow-replacements.json";

describe("MarkdownEditor configuration ownership", function () {
  let view: EditorView;

  beforeEach(function () {
    view = new EditorView();
  });

  afterEach(function () {
    view.destroy();
  });

  const never = new Promise<never>(() => {});
  const authority: DocumentAuthorityAPI = {
    fetchDoc: async () => ({
      content: "The lattice has a root.\n",
      type: DocumentType.Markdown,
      startVersion: 0,
    }),
    pullUpdates: async () => await never,
    pushUpdates: async () => true,
    fetchPlace: async () => undefined,
    keepPlace: () => {},
    leavePlace: () => {},
  };
  const WINDOW_ORDER = ["->", "<-->", "-->"];
  const LONGEST_KEY_FIRST = ["<-->", "-->", "->"];

  /** A configuration as the window makes it from its reactive store, and the count of changes to its list. */
  function windowConfiguration(): {
    configuration: EditorWindowConfiguration;
    listChanges: () => number;
    keys: () => string[];
  } {
    const configuration: EditorWindowConfiguration = reactive({
      ..._.omit(
        getDefaultConfig(),
        "metadata",
        "readabilityMode",
        "typewriterMode",
        "linkPreference",
        "margins",
      ),
      autocorrect: {
        active: true,
        replacePartsOfWords: false,
        magicQuotes: { primary: "“…”", secondary: "‘…’" },
        replacements: arrowReplacements.map((item) => ({ ...item })),
      },
    });
    const keys = (): string[] => configuration.autocorrect.replacements.map((item) => item.key);
    // The reader runs one time now, and one more time for each change of the list.
    let changes = -1;
    watchEffect(
      () => {
        assert.equal(keys().length, WINDOW_ORDER.length);
        changes++;
      },
      { flush: "sync" },
    );
    return { configuration, listChanges: () => changes, keys };
  }

  it("sorts its own copy of the replacements it starts with and leaves the list of the window in its order", async function () {
    const fromWindow = windowConfiguration();
    const editor = new MarkdownEditor(
      view,
      "leaf",
      "window",
      "/tmp/configuration-ownership.md",
      authority,
      fromWindow.configuration,
    );
    await editor.ready;
    editor.show();

    assert.deepEqual(
      editor.instance.state.field(configField).autocorrect.replacements.map((item) => item.key),
      LONGEST_KEY_FIRST,
    );
    assert.deepEqual(fromWindow.keys(), WINDOW_ORDER);
    assert.equal(fromWindow.listChanges(), 0);
    editor.close();
  });

  it("sorts its own copy of the replacements of an update and leaves the list of the window in its order", async function () {
    const editor = new MarkdownEditor(
      view,
      "leaf",
      "window",
      "/tmp/configuration-ownership.md",
      authority,
    );
    await editor.ready;
    editor.show();
    assert.deepEqual(editor.instance.state.field(configField).autocorrect.replacements, []);

    const fromWindow = windowConfiguration();
    editor.setWindowConfiguration(fromWindow.configuration);

    assert.deepEqual(
      editor.instance.state.field(configField).autocorrect.replacements.map((item) => item.key),
      LONGEST_KEY_FIRST,
    );
    assert.deepEqual(fromWindow.keys(), WINDOW_ORDER);
    assert.equal(fromWindow.listChanges(), 0);
    editor.close();
  });

  it("keeps a mode that a command toggled in the editor when the window sends its configuration", async function () {
    const editor = new MarkdownEditor(
      view,
      "leaf",
      "window",
      "/tmp/configuration-ownership.md",
      authority,
    );
    await editor.ready;
    editor.show();
    assert.equal(editor.instance.state.field(configField).readabilityMode, false);

    toggleReadability(editor.instance);
    editor.setWindowConfiguration(windowConfiguration().configuration);

    assert.equal(editor.instance.state.field(configField).readabilityMode, true);
    assert.equal(editor.readabilityMode, true);
    editor.close();
  });

  it("colors the sentences, and takes the colors off, when the mode is switched", async function () {
    const editor = new MarkdownEditor(
      view,
      "leaf",
      "window",
      "/tmp/configuration-ownership.md",
      authority,
    );
    await editor.ready;
    editor.show();
    editor.instance.dispatch({ changes: { from: 0, insert: "One short sentence. Another." } });
    const colored = (): number =>
      editor.instance.contentDOM.querySelectorAll('[class*="cm-readability-"]').length;
    assert.equal(colored(), 0);

    toggleReadability(editor.instance);
    assert.notEqual(colored(), 0);

    toggleReadability(editor.instance);
    assert.equal(colored(), 0);
    editor.close();
  });
});
