/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the context menu of a word
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The corrections of a misspelled word lead its context menu,
 *                  and no choice leaves the word selected for the next letter
 *                  to replace.
 *
 * END HEADER
 */

// Installs process-wide test doubles; it must load before the modules that read them.
import "./provision-renderer-window-seams";
import { strict as assert } from "node:assert";
import { setDiagnostics } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { defaultContextMenu } from "source/common/modules/markdown-editor/plugins/default-context-menu";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";
import { provideWindowConfig } from "./window-config-double";

const DOC = "This sentense has words.";
const FROM = DOC.indexOf("sentense");
const TO = FROM + "sentense".length;

describe("The context menu of a word", function () {
  // A listener of the jsdom window takes only a signal of that window, and the
  // global one is that of Node. A browser has one.
  const { AbortController: nodeController } = globalThis;
  let asked: unknown[] = [];
  let view: EditorView;

  before(function () {
    globalThis.AbortController = window.AbortController;
    provideWindowConfig({ debug: false });
  });
  after(function () {
    globalThis.AbortController = nodeController;
  });

  beforeEach(function () {
    asked = [];
    documentCollaborationIpcDouble.setServiceResponder(async (_channel, message) => {
      asked.push(message);
      return (message as { command: string }).command === "suggest"
        ? [["sentence", "intense"]]
        : [true];
    });
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: DOC,
        extensions: [markdownParser(), configField, defaultContextMenu],
      }),
    });
  });
  afterEach(function () {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    view.destroy();
    document.body.replaceChildren();
    documentCollaborationIpcDouble.reset();
  });

  const misspell = (): void =>
    view.dispatch(
      setDiagnostics(view.state, [
        {
          from: FROM,
          to: TO,
          severity: "info",
          source: "spellcheck",
          message: "",
        },
      ]),
    );

  const labels = (): string[] =>
    [...document.querySelectorAll(".application-menu .menu-item")]
      .map(({ textContent }) => textContent ?? "")
      .filter((label) => label !== "");

  async function until(holds: () => boolean, what: string): Promise<void> {
    const deadline = Date.now() + 2000;
    while (!holds()) {
      assert.ok(Date.now() < deadline, what);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** A right click at a place of the text, until its menu shows. */
  async function open(pos: number): Promise<string[]> {
    view.posAtCoords = (() => pos) as typeof view.posAtCoords;
    view.contentDOM.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
      }),
    );
    await until(() => labels().length > 0, "no menu");
    return labels();
  }

  const choose = (label: string): void => {
    const row = [...document.querySelectorAll(".application-menu .menu-item")].find((item) =>
      item.textContent?.startsWith(label),
    );
    assert.ok(row !== undefined, `${label} in ${labels().join(", ")}`);
    row.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  };
  const typeX = (): string => {
    view.dispatch(view.state.replaceSelection("X"));
    return view.state.doc.toString();
  };

  it("leads with the suggestions, and the dictionary comes below them", async function () {
    misspell();
    const shown = await open(FROM + 2);
    assert.deepEqual(shown.slice(0, 3), ["sentence", "intense", "Add to dictionary"]);
  });

  it("puts the caret behind the corrected word", async function () {
    misspell();
    await open(FROM + 2);
    choose("sentence");
    assert.equal(typeX(), "This sentenceX has words.");
  });

  it("corrects the word where the edits since the lint moved it", async function () {
    misspell();
    view.dispatch({ changes: { from: 0, insert: "So " } });
    await open(FROM + 5);
    choose("sentence");
    assert.equal(typeX(), "So This sentenceX has words.");
  });

  it("selects nothing after the word went to the dictionary", async function () {
    misspell();
    await open(FROM + 2);
    choose("Add to dictionary");
    await until(() => asked.length > 0, "nothing was asked");
    assert.deepEqual(asked.at(-1), { command: "add", terms: ["sentense"] });
    assert.equal(typeX(), "This seXntense has words.");
  });

  it("selects nothing after Escape", async function () {
    await open(2);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(typeX(), "ThXis sentense has words.");
  });

  it("keeps the selection of the author after Escape, and ends it for a click outside", async function () {
    view.dispatch({ selection: { anchor: 0, head: 4 } });
    assert.ok((await open(2)).includes("Annotate for AI…"));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    assert.deepEqual([view.state.selection.main.from, view.state.selection.main.to], [0, 4]);
    assert.ok(!(await open(FROM + 2)).includes("Annotate for AI…"));
    assert.deepEqual([view.state.selection.main.from, view.state.selection.main.to], [FROM, TO]);
  });
});
