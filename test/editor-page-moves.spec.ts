import { EditorState, StateEffect } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  cursorPageDown,
  cursorPageUp,
  pageMovesExtension,
  selectPageDown,
} from "@common/modules/markdown-editor/commands/page-moves";
import { strict as assert } from "assert";

const frame = async (): Promise<void> =>
  await new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });

describe("Page Up and Page Down", function () {
  const views: EditorView[] = [];

  function editor(line = 1): EditorView {
    const doc = "Each lattice has a form.\n".repeat(2000);
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [
          pageMovesExtension,
          keymap.of([
            { key: "PageDown", run: cursorPageDown, shift: selectPageDown },
            { key: "PageUp", run: cursorPageUp },
          ]),
        ],
      }),
      parent: document.body,
    });
    view.dispatch({ selection: { anchor: view.state.doc.line(line).from }, scrollIntoView: true });
    views.push(view);
    return view;
  }

  const press = (view: EditorView, key: string, init: KeyboardEventInit = {}): void => {
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
    );
  };
  const lineOf = (view: EditorView): number =>
    view.state.doc.lineAt(view.state.selection.main.head).number;

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  it("turns the page at the press", function () {
    const view = editor(100);
    press(view, "PageDown");
    const below = lineOf(view);
    assert.ok(below > 100);
    press(view, "PageUp");
    assert.ok(lineOf(view) < below);
  });

  // The presses of a held key wait together when a page takes longer to draw
  // than the next press to come.
  it("shows the presses of a held key as one movement in the next picture", async function () {
    const view = editor();
    press(view, "PageDown");
    const first = lineOf(view);
    for (let i = 0; i < 4; i++) {
      press(view, "PageDown", { repeat: true });
    }
    assert.equal(lineOf(view), first);
    await frame();
    const last = lineOf(view);
    assert.ok(last > first);
    await frame();
    await frame();
    assert.equal(lineOf(view), last, "nothing goes on after the key");
  });

  it("draws one page for each picture while the key is held", async function () {
    const view = editor();
    press(view, "PageDown");
    await frame();
    await frame();
    let drawn = 0;
    const listener = EditorView.updateListener.of((update) => {
      drawn += update.selectionSet ? 1 : 0;
    });
    view.dispatch({ effects: StateEffect.appendConfig.of(listener) });
    press(view, "PageDown", { repeat: true });
    press(view, "PageDown", { repeat: true });
    await frame();
    assert.equal(drawn, 1);
  });

  // The measure moves the scroll position to the new page. In a later frame, a
  // picture would show the old place, where no line is drawn any more.
  it("scrolls to the page in the frame that turns it", async function () {
    const view = editor();
    let scrolled = 0;
    press(view, "PageDown");
    press(view, "PageDown", { repeat: true });
    const first = lineOf(view);
    const listener = EditorView.updateListener.of((update) => {
      if (update.selectionSet) {
        view.requestMeasure({ read: () => lineOf(view), write: (line) => (scrolled = line) });
      }
    });
    view.dispatch({ effects: StateEffect.appendConfig.of(listener) });
    await frame();
    assert.ok(lineOf(view) > first);
    assert.equal(scrolled, lineOf(view));
  });

  // The answers about what is drawn, such as the citations of a page, come as
  // transactions of their own, also before the page is at its place. Lines that
  // are drawn for another place would ask again, without end.
  for (const y of ["nearest", "start", "center", "end"] as const) {
    it(`draws the lines of the place to come (${y}) until it is there`, function () {
      for (const [from, to] of [
        [1, 1900],
        [1900, 40],
        [800, 805],
      ]) {
        const view = editor(from);
        const { from: head } = view.state.doc.line(to);
        view.dispatch({ effects: EditorView.scrollIntoView(head, { y, yMargin: 50 }) });
        const { viewport } = view;
        assert.ok(viewport.from <= head && viewport.to >= head);
        for (let answer = 0; answer < 3; answer++) {
          view.dispatch({});
          assert.deepEqual(view.viewport, viewport);
        }
      }
    });
  }

  it("extends the selection from its anchor", async function () {
    const view = editor(100);
    const { from } = view.state.doc.line(100);
    press(view, "PageDown", { shiftKey: true });
    const first = lineOf(view);
    press(view, "PageDown", { shiftKey: true, repeat: true });
    await frame();
    assert.equal(view.state.selection.main.anchor, from);
    assert.ok(lineOf(view) > first);
  });

  it("is at its place before the next key works there", function () {
    const view = editor();
    press(view, "PageDown");
    const first = lineOf(view);
    press(view, "PageDown", { repeat: true });
    press(view, "a");
    assert.ok(lineOf(view) > first);
  });

  it("stops at the ends of the document", function () {
    const bottom = editor(1990);
    press(bottom, "PageDown");
    assert.equal(bottom.state.selection.main.head, bottom.state.doc.length);
    const top = editor(5);
    press(top, "PageUp");
    assert.equal(top.state.selection.main.head, 0);
  });
});
