import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownEditor } from "@dzack/pandoc-editor";
import { defaultEditorSettings } from "@dzack/pandoc-editor/settings";
import { strict as assert } from "assert";
import { zettlrHost } from "source/common/modules/markdown-editor/zettlr-host";

describe("Typesetting the equations around the page", function () {
  const views: EditorView[] = [];

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
  });

  /** An editor at the start of a document of 300 paragraphs with an equation each. */
  function open({ capacity, last = "" }: { capacity: number; last?: string }) {
    const prepared: string[] = [];
    const steps: string[] = [];
    const host = {
      ...zettlrHost,
      math: {
        isTypeset: () => false,
        render: (equation: string, element: HTMLElement) => {
          element.textContent = equation;
        },
        toHTML: (equation: string) => equation,
        prepare: (
          equation: string,
          _mode: unknown,
          definitions: string,
          _urgency: unknown,
          done: () => void,
        ) => {
          const typeset = setTimeout(() => {
            steps.push("equation");
            prepared.push(definitions + equation);
            done();
          });
          return () => clearTimeout(typeset);
        },
        capacity,
        warmUp: [() => steps.push("first"), () => steps.push("second")],
      },
    };
    const paragraphs = Array.from({ length: 300 }, (_, n) => `Here is $x_{${String(n)}}$.`);
    const view = new EditorView({
      state: EditorState.create({
        doc: `${[...paragraphs, last].join("\n\n")}\n`,
        extensions: markdownEditor({
          host,
          settings: defaultEditorSettings(),
          view: { renderingMode: "preview", dark: false },
        }),
      }),
      parent: document.body,
    });
    views.push(view);
    return { view, prepared, steps };
  }

  async function settled(list: readonly unknown[]): Promise<void> {
    for (let size = -1; size !== list.length; ) {
      size = list.length;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  }

  it("typesets every equation of the document, those near the page first", async function () {
    const { prepared, view } = open({ capacity: 1000 });
    assert.ok(view.viewport.to < view.state.doc.length);
    await settled(prepared);
    assert.equal(new Set(prepared).size, 300);
    assert.equal(prepared[0], "x_{0}");
    // The walk starts again when the parser comes further.
    const places = [...new Set(prepared)].map((equation) => Number(/\d+/u.exec(equation)?.[0]));
    assert.deepEqual(
      places,
      [...places].sort((a, b) => a - b),
    );
  });

  it("typesets no more equations than the host keeps", async function () {
    const { prepared } = open({ capacity: 40 });
    await settled(prepared);
    assert.equal(new Set(prepared).size, 40);
  });

  it("goes on from the page that the author goes to", async function () {
    const { prepared, view } = open({ capacity: 40 });
    await settled(prepared);
    prepared.length = 0;
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.length) });
    await settled(prepared);
    assert.ok(prepared.includes("x_{299}"), `prepared: ${prepared.join(" ")}`);
  });

  it("typesets again what shows a command that the author changed", async function () {
    const { prepared, view } = open({ capacity: 1000, last: "Here is $\\RR$." });
    await settled(prepared);
    prepared.length = 0;
    view.dispatch({ changes: { from: 0, insert: "\\newcommand{\\RR}{\\mathbf{R}}\n\n" } });
    await settled(prepared);
    assert.ok(
      prepared.some((equation) => equation.includes("\\mathbf{R}") && equation.endsWith("\\RR")),
      `prepared: ${prepared.slice(-3).join(" ")}`,
    );
  });

  it("does what only a first equation needs before the first one of them", async function () {
    const { steps } = open({ capacity: 2 });
    await settled(steps);
    assert.deepEqual(steps.slice(0, 2), ["first", "second"]);
    assert.deepEqual([...new Set(steps.slice(2))], ["equation"]);
  });

  it("ends with the editor", async function () {
    const { view, steps } = open({ capacity: 1000 });
    view.destroy();
    await settled(steps);
    assert.deepEqual(steps, []);
  });
});
