import { EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { strict as assert } from "assert";

/** Something that stands on its own between two lines, as a figure does. */
class Figure extends WidgetType {
  toDOM(): HTMLElement {
    return document.createElement("figure");
  }
}

describe("The lines of the page", function () {
  afterEach(function () {
    document.body.replaceChildren();
  });

  // The margin and other parts of the editor go through these lines after each
  // key, so a line far from the page costs each letter time.
  it("are the lines around the caret, also in a document with figures", function () {
    const state = EditorState.create({ doc: "Each lattice has a form.\n".repeat(2000) });
    const figures = new RangeSetBuilder<Decoration>();
    for (let line = 1; line <= state.doc.lines; line += 3) {
      const { to } = state.doc.line(line);
      figures.add(to, to, Decoration.widget({ widget: new Figure(), block: true, side: 1 }));
    }
    const view = new EditorView({
      state: EditorState.create({
        doc: state.doc,
        extensions: EditorView.decorations.of(figures.finish()),
      }),
      parent: document.body,
    });
    for (const line of [700, 1111, 1500]) {
      const place = view.state.doc.line(line).from;
      view.dispatch({ selection: { anchor: place }, scrollIntoView: true });
      const { from, to } = view.viewport;
      assert.ok(from <= place && place <= to);
      const lines = view.viewportLineBlocks;
      assert.equal(lines[0].from, from);
      assert.equal(lines.at(-1)?.to, to);
    }
    view.destroy();
  });
});
