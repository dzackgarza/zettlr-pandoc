/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Find and replace in a document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An author who searches a document learns how many matches
 *                  it has, which one is selected, and that it has none (#284).
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { history, undo } from "@codemirror/commands";
import { findNext, findPrevious, openSearchPanel, searchPanelOpen } from "@codemirror/search";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { strict as assert } from "assert";
import {
  documentSearch,
  openReplacePanel,
} from "source/common/modules/markdown-editor/search-panel";
import registerKeyboardPlace from "source/common/modules/window-register/register-keyboard-place";
import { setKeyboardHome } from "source/common/util/keyboard-place";
import { setTimeout } from "timers/promises";

const TEXT = "An even lattice.\nA lattice and its dual lattice.\nNo match here.\n";

describe("The search panel of a document", function () {
  let view: EditorView;

  function open(doc = TEXT, extensions: Extension = []): void {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc, extensions: [documentSearch(), history(), extensions] }),
    });
    openSearchPanel(view);
  }

  function control<Name extends "input" | "button">(
    kind: Name,
    name: string,
  ): HTMLElementTagNameMap[Name] {
    const found = view.dom.querySelector<HTMLElementTagNameMap[Name]>(
      `.cm-search ${kind}[name="${name}"]`,
    );
    assert.ok(found, `the panel has the control ${name}`);
    return found;
  }

  function type(name: "search" | "replace", text: string): void {
    const field = control("input", name);
    field.value = text;
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  }

  const said = (): string | null | undefined =>
    view.dom.querySelector('.cm-search [role="status"]')?.textContent;

  const selected = (): string =>
    view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);

  afterEach(function () {
    view.destroy();
  });

  it("says how many matches there are, and which one is selected", function () {
    open();
    assert.equal(said(), "");
    type("search", "lattice");
    assert.equal(said(), "? of 3");
    findNext(view);
    assert.equal(said(), "1 of 3");
    findPrevious(view);
    assert.equal(said(), "3 of 3");
    assert.equal(selected(), "lattice");
    view.dispatch({ selection: { anchor: 0 } });
    assert.equal(said(), "? of 3");
  });

  it("says that the text has no match, and that an expression is not valid", function () {
    open();
    type("search", "sublattice");
    assert.equal(said(), "No results");
    control("input", "re").click();
    type("search", "(lattice");
    assert.equal(said(), "Invalid regular expression");
    type("search", "lattice|dual");
    assert.equal(said(), "? of 4");
    type("search", "");
    assert.equal(said(), "");
  });

  it("counts the matches that an edit makes and removes", function () {
    open();
    type("search", "lattice");
    view.dispatch({ changes: { from: TEXT.length, insert: "One more lattice.\n" } });
    assert.equal(said(), "? of 4");
    view.dispatch({ changes: { from: TEXT.indexOf("lattice") + 2, insert: "x" } });
    assert.equal(said(), "? of 3");
    view.dispatch({ changes: { from: 0, to: view.state.doc.line(2).to } });
    assert.equal(said(), "? of 1");
    // Two edits of one change, and a match that they join from two lines.
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "lat\ntice\n" } });
    assert.equal(said(), "No results");
    view.dispatch({ changes: { from: 3, to: 4 } });
    assert.equal(said(), "? of 1");
  });

  it("counts the matches that reach over lines after an edit", function () {
    open();
    type("search", "\\nA lattice");
    assert.equal(said(), "? of 1");
    view.dispatch({ changes: { from: TEXT.indexOf("\n"), insert: " " } });
    assert.equal(said(), "? of 1");
    view.dispatch({ changes: { from: TEXT.indexOf("A lattice") + 1, insert: " " } });
    assert.equal(said(), "No results");
  });

  it("says how many places a replacement of all changed", function () {
    open();
    type("search", "lattice");
    type("replace", "form");
    control("button", "replaceAll").click();
    assert.equal(view.state.doc.toString(), TEXT.replaceAll("lattice", "form"));
    assert.equal(said(), "replaced 3 matches.");
    undo(view);
    assert.equal(said(), "? of 3");
  });

  it("opens for a replacement with the fields that VS Code focuses", function () {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: TEXT, extensions: documentSearch() }),
    });
    openReplacePanel(view);
    assert.equal(document.activeElement, control("input", "search"));
    type("search", "lattice");
    openReplacePanel(view);
    assert.equal(document.activeElement, control("input", "replace"));
    assert.equal(control("input", "search").value, "lattice");
  });

  // The mouse presses, and without a prevented press the element gets the focus,
  // as in Chromium. The name of an option stands for its box.
  function click(element: HTMLElement): void {
    const press = new window.MouseEvent("mousedown", { bubbles: true, cancelable: true });
    if (element.dispatchEvent(press)) {
      element.focus();
    }
    element.click();
  }

  describe("after a click of the mouse on one of its controls (#362)", function () {
    let registered: AbortController;

    // The specs of a run share one window, and a window of the application keeps
    // these listeners for its life. They go with this suite.
    before(function () {
      registered = new window.AbortController();
      const { addEventListener } = window;
      window.addEventListener = (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options: AddEventListenerOptions = {},
      ) => addEventListener.call(window, type, listener, { ...options, signal: registered.signal });
      registerKeyboardPlace();
      window.addEventListener = addEventListener;
    });

    after(async function () {
      registered.abort();
      // What the last press started looks for a place after it.
      await setTimeout(0);
    });

    beforeEach(function () {
      open(TEXT, EditorState.allowMultipleSelections.of(true));
      setKeyboardHome({ has: (element) => view.dom.contains(element), take: () => view.focus() });
      type("search", "lattice");
    });

    afterEach(() => setKeyboardHome(undefined));

    const controls = (): Array<[string, HTMLElement]> => {
      const box = control("input", "case");
      assert.ok(box.parentElement);
      return [
        ["next", control("button", "next")],
        ["prev", control("button", "prev")],
        ["replace", control("button", "replace")],
        ["replaceAll", control("button", "replaceAll")],
        ["the box of an option", box],
        ["the name of an option", box.parentElement],
      ];
    };

    it("leaves the keyboard in the field that the author writes in", function () {
      for (const name of ["search", "replace"]) {
        const field = control("input", name);
        for (const [what, element] of controls()) {
          field.focus();
          click(element);
          assert.equal(document.activeElement, field, `${name}, ${what}`);
        }
      }
    });

    it("leaves the keyboard in the text", function () {
      for (const [what, element] of controls()) {
        view.contentDOM.focus();
        click(element);
        assert.equal(document.activeElement, view.contentDOM, what);
      }
    });

    it("gives the keyboard to the search if the author wrote in neither", function () {
      for (const [what, element] of controls()) {
        control("button", "close").focus();
        click(element);
        assert.equal(document.activeElement, control("input", "search"), what);
      }
    });

    it("sets the option once", function () {
      const box = control("input", "case");
      assert.ok(box.parentElement);
      click(box.parentElement);
      assert.equal(box.checked, true);
      click(box);
      assert.equal(box.checked, false);
    });

    it("gives the keyboard to the text with all the matches selected, as VS Code does", function () {
      click(control("button", "select"));
      assert.equal(document.activeElement, view.contentDOM);
      assert.equal(view.state.selection.ranges.length, 3);
    });
  });

  it("replaces nothing in a document that is only for reading", function () {
    open(TEXT, EditorState.readOnly.of(true));
    assert.equal(view.dom.querySelector('.cm-search [name="replace"]'), null);
    type("search", "lattice");
    assert.equal(said(), "? of 3");
    control("button", "close").click();
    assert.equal(searchPanelOpen(view.state), false);
  });
});
