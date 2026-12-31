/**
 * Tab in a table moves to the next cell while a list of completions for the
 * typed word is open (#278), and Escape does not hand the next Tab to the window
 * (#274).
 */

import "./provision-renderer-window-seams";
import "source/common/modules/markdown-editor/renderers";
import {
  autocompletion,
  type CompletionSource,
  completionStatus,
  startCompletion,
} from "@codemirror/autocomplete";
import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import { wordSource } from "source/common/modules/markdown-editor/autocomplete/completion-focus";
import { withCompletionSource } from "source/common/modules/markdown-editor/autocomplete/completion-presentation";
import { zettlrKeymap } from "source/common/modules/markdown-editor/keymaps";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

const DOC = "Some group\n\n| A     | B |\n|-------|---|\n| group | x |\n";
const IN_CELL = DOC.indexOf("group |") + 5;
const IN_TEXT = DOC.indexOf("group") + 5;

const words = wordSource((ctx) => {
  const word = ctx.matchBefore(/\w+$/u);
  return word === null
    ? null
    : {
        from: word.from,
        options: ["groupoid", "groupoids"].map((label) =>
          withCompletionSource({ label }, "Pandoc"),
        ),
      };
});

describe("The keys of a list of completions in a table", function () {
  let view: EditorView;

  afterEach(function () {
    view.destroy();
  });

  async function open(anchor: number, source = words): Promise<void> {
    const config = getDefaultConfig();
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: DOC,
        selection: { anchor },
        extensions: [
          markdownParser(),
          configField.init(() => config),
          zettlrKeymap([], config),
          autocompletion({ override: [source], defaultKeymap: false, interactionDelay: 0 }),
        ],
      }),
    });
    assert.ok(forceParsing(view, DOC.length, 5000));
    startCompletion(view);
    while (completionStatus(view.state) !== "active") {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  function press(key: string): boolean {
    const Key = view.dom.ownerDocument.defaultView!.KeyboardEvent;
    return runScopeHandlers(view, new Key("keydown", { key }), "editor");
  }

  const text = (): string => view.state.doc.toString();

  it("goes to the next cell and leaves the text as it was typed", async function () {
    await open(IN_CELL);
    assert.ok(press("Tab"));
    assert.equal(text(), DOC);
    assert.equal(view.state.selection.main.head, DOC.indexOf("x |"));
  });

  it("leaves the text when the next letter made the list anew", async function () {
    const again = wordSource((ctx) => {
      const found = words(ctx);
      return found === null || found instanceof Promise
        ? found
        : {
            ...found,
            update: (current) => ({
              ...current,
              options: [withCompletionSource({ label: "groupoid" }, "Pandoc")],
            }),
          };
    });
    await open(IN_CELL, again);
    view.dispatch({
      changes: { from: IN_CELL, insert: "o" },
      selection: { anchor: IN_CELL + 1 },
      userEvent: "input.type",
    });
    const typed = text();
    assert.ok(press("Tab"));
    assert.equal(text(), typed);
  });

  it("accepts the completion that the author moved to", async function () {
    await open(IN_CELL);
    press("ArrowDown");
    press("Tab");
    assert.match(text(), /\| groupoid \| x/u);
  });

  it("accepts a completion of a list that a character such as @ opened", async function () {
    await open(IN_CELL, (ctx) => ({
      from: ctx.pos,
      options: [withCompletionSource({ label: "@conway" }, "Cite")],
    }));
    press("Tab");
    assert.match(text(), /group@conway/u);
  });

  it("accepts the first completion outside of a table", async function () {
    await open(IN_TEXT);
    press("Tab");
    assert.match(text(), /^Some groupoid\n/u);
  });

  it("inserts on Enter the completion that the author moved to, and breaks no line", async function () {
    await open(IN_TEXT);
    press("ArrowDown");
    press("Enter");
    assert.match(text(), /^Some groupoids\n\n\|/u);
    view.destroy();
    await open(IN_CELL);
    press("ArrowDown");
    press("Enter");
    assert.match(text(), /\| groupoid \| x/u);
  });

  it("leaves Enter to the line in a list that the author did not move in", async function () {
    await open(IN_TEXT);
    press("Enter");
    assert.match(text(), /^Some group\n\n\n/u);
  });

  it("keeps Escape, so that the next Tab stays in the table", async function () {
    await open(IN_CELL);
    assert.ok(press("Escape"), "the first Escape closes the list");
    assert.ok(press("Escape"), "the second one is handled too");
  });
});
