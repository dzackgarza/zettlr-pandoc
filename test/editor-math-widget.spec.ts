import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { markdownRenderers } from "@dzack/pandoc-editor/renderers/index";
import { renderMath } from "@dzack/pandoc-editor/renderers/render-math";
import { strict as assert } from "assert";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import { initializeMathJax } from "source/common/util/mathtex-to-html";
import { formulasDrawn, idlePeriod } from "./idle-period";

describe("Editor mounts math widgets for LaTeX delimiters", function () {
  before(async function () {
    this.timeout(30000);
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  async function renderInEditor(doc: string, anchor = doc.length): Promise<HTMLElement> {
    const state = EditorState.create({
      doc,
      selection: { anchor },
      extensions: [markdownParser(), configField, renderMath],
    });
    const view = new EditorView({ state, parent: document.body });
    await formulasDrawn(document.body);
    return view.dom;
  }

  it("mounts a DISPLAY widget for a mid-paragraph \\[ … \\] block", async function () {
    const dom = await renderInEditor("with invariants\n\\[\n\\RR = \\RR\n\\]\nand complement");
    const widget = dom.querySelector('.preview-math mjx-container[display="true"]');
    assert.ok(widget !== null, "expected a mounted display-math widget");
    assert.match(widget?.textContent ?? "", /ℝ/);
  });

  it('mounts a DISPLAY widget when the close is a trailing ".\\]"', async function () {
    const dom = await renderInEditor("with invariants\n\\[\n\\RR = \\RR\n.\\]\nand complement");
    const widget = dom.querySelector('.preview-math mjx-container[display="true"]');
    assert.ok(widget !== null, "expected a mounted display-math widget for the .\\] close");
  });

  it("mounts an INLINE widget for \\( … \\) in prose", async function () {
    const dom = await renderInEditor("the set \\(\\RR\\) is nice");
    const container = dom.querySelector(".preview-math mjx-container");
    assert.ok(container !== null, "expected a mounted inline-math widget");
    assert.ok(
      container?.getAttribute("display") !== "true",
      "inline math must not be display mode",
    );
  });

  it("mounts spaced \\( … \\) math containing ordinary TeX commands", async function () {
    const dom = await renderInEditor(
      "the moduli space \\( \\overline{{ \\mathcal{M}_{g, n} }} \\) is compact",
    );
    const widget = [...dom.querySelectorAll<HTMLElement>(".preview-math")].find(
      (element) => element.dataset.equation === " \\overline{{ \\mathcal{M}_{g, n} }} ",
    );
    assert.ok(
      widget !== null,
      "expected the entire spaced backslash-delimited expression to render",
    );
    assert.ok(
      widget?.querySelector("mjx-container") !== null,
      "expected MathJax content inside the widget",
    );
  });

  it("still mounts a DISPLAY widget for a $$ block (regression)", async function () {
    const dom = await renderInEditor("text\n\n$$\n\\RR\n$$\n\nmore");
    const widget = dom.querySelector('.preview-math mjx-container[display="true"]');
    assert.ok(widget !== null, "expected a mounted $$ display-math widget");
  });

  it("draws an equation in a quote without the marks of the quote", async function () {
    const dom = await renderInEditor(
      "> $$\n> a > b\n>+ c\n> $$\n\n> of $d\n> + e$ and\n\n> \\begin{align}\n> f &> g\n> \\end{align}\n\nmore",
    );
    assert.deepEqual(
      [...dom.querySelectorAll<HTMLElement>(".preview-math")].map(
        ({ dataset }) => dataset.equation,
      ),
      ["\na > b\n+ c\n", "d\n+ e", "\\begin{align}\nf &> g\n\\end{align}"],
    );
  });

  it("renders Pandoc RawInline align* environments as display mathematics", async function () {
    const doc = String.raw`\begin{align*}
\{ \phi_i\colon U_i \to \RR^n \}
.\end{align*}

such that for each nonempty overlap $U_i \cap U_j$, the transition maps

\begin{align*}
\phi_j \circ \phi_i^{-1} \colon \phi_i(U_i \cap U_j) \to \phi_j(U_i \cap U_j)
.\end{align*}`;
    const dom = await renderInEditor(doc, doc.indexOf("such that"));
    const displayWidgets = [...dom.querySelectorAll<HTMLElement>(".preview-math")].filter(
      (widget) => widget.dataset.equation?.startsWith("\\begin{align*}") === true,
    );

    assert.equal(displayWidgets.length, 2, "expected both align* environments to render");
    for (const widget of displayWidgets) {
      assert.ok(
        widget.querySelector('mjx-container[display="true"]') !== null,
        "align* must render in display mode",
      );
    }
  });

  it("does not render non-math RawInline TeX as mathematics", async function () {
    const dom = await renderInEditor(String.raw`Before \textbf{bold} after.`);
    assert.equal(dom.querySelectorAll(".preview-math").length, 0);
  });

  it("draws an equation again when an edit changes only its mode", async function () {
    const doc = "The square $x^2$ is here.\n\nOutside.";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField, renderMath],
    });
    const view = new EditorView({ state, parent: document.body });
    await formulasDrawn(view.dom);
    const inline = view.dom.querySelector(".preview-math mjx-container");
    assert.ok(inline !== null, "expected a rendered inline equation");
    assert.notEqual(inline.getAttribute("display"), "true");

    const from = doc.indexOf("$x^2$");
    view.dispatch({ changes: { from, to: from + "$x^2$".length, insert: "$$x^2$$" } });

    await formulasDrawn(view.dom);
    const containers = view.dom.querySelectorAll(".preview-math mjx-container");
    assert.equal(containers.length, 1);
    assert.equal(containers[0].getAttribute("display"), "true");
    view.destroy();
  });

  it("shows the source of an equation with the text, and the typeset equation after it", async function () {
    const doc = "The lattice $E_8 \\oplus U^{37}$ is here.\n\nOutside.";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField, renderMath],
    });
    const view = new EditorView({ state, parent: document.body });
    const line = view.contentDOM.querySelector(".cm-line");
    assert.equal(line?.textContent, "The lattice E_8 \\oplus U^{37} is here.");

    await formulasDrawn(view.dom);
    const equation = view.contentDOM.querySelector(".preview-math");
    assert.ok(equation?.querySelector("mjx-container") !== null);
    assert.doesNotMatch(equation?.textContent ?? "", /oplus/);
    view.destroy();
  });

  it("joins an inline equation to the characters that touch it, and to no space", function () {
    const doc = "The map ($f$), the set $X$ and\n\n$$\ny\n$$\n\nOutside.";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField, renderMath],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.equal(view.dom.querySelectorAll(".preview-math").length, 3);

    const joins = [...view.dom.querySelectorAll<HTMLElement>(".cm-row-join")];
    assert.equal(joins.length, 1);
    const equations = joins[0].querySelectorAll<HTMLElement>(".preview-math");
    assert.equal(equations.length, 1);
    assert.equal(equations[0].dataset.equation, "f");
    const touching = [...joins[0].childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent);
    assert.deepEqual(touching, ["(", ")"]);
    view.destroy();
  });

  it("keeps the join of an equation while the caret moves beside it", function () {
    const doc = "The map ($f$), the set.\n\nOutside.";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField, renderMath],
    });
    const view = new EditorView({ state, parent: document.body });
    const open = doc.indexOf("(");
    const close = doc.indexOf(")");
    const joined = (): boolean[] =>
      [...view.dom.querySelectorAll(".cm-row-join")].map(
        (join) => join.querySelector(".preview-math") !== null,
      );
    const rendered = (): number => view.dom.querySelectorAll(".preview-math").length;

    for (const anchor of [open, close + 1, open - 1, close + 2]) {
      view.dispatch({ selection: { anchor } });
      assert.equal(rendered(), 1, `caret at ${anchor}`);
      assert.deepEqual(joined(), [true], `caret at ${anchor}`);
    }

    view.dispatch({ selection: { anchor: open + 2 } });
    assert.equal(rendered(), 0);
    assert.deepEqual(joined(), []);

    view.dispatch({ selection: { anchor: doc.length } });
    assert.equal(rendered(), 1);
    assert.deepEqual(joined(), [true]);
    view.destroy();
  });

  it("puts a caret between the dollar signs of an equation on a click", function () {
    const doc = "The square $x^2$ and the fibre $\\pi^{-1}(y)$ are here.\n\nOutside.";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField, markdownRenderers(getDefaultConfig())],
    });
    const view = new EditorView({ state, parent: document.body });

    for (const source of ["$x^2$", "$\\pi^{-1}(y)$"]) {
      view.dispatch({ selection: { anchor: doc.length } });
      const widget = [...view.dom.querySelectorAll<HTMLElement>(".preview-math")].find(
        (element) => element.dataset.equation === source.slice(1, -1),
      );
      assert.ok(widget !== undefined, `expected a rendered widget for ${source}`);
      widget.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

      const { empty, head } = view.state.selection.main;
      const from = doc.indexOf(source);
      assert.ok(empty, "the next key replaces nothing");
      assert.ok(head > from && head < from + source.length, `the caret is in ${source}`);
    }
    view.destroy();
  });

  it("puts the caret of a click on a display equation on a line between its marks", function () {
    const body = "\\operatorname{Pic}(X) = a + b";
    const doc = `Before.\n\n$$\n${body}\n$$\n\n> $$\n> ${body}\n> $$\n\nOutside.`;
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [markdownParser(), configField, markdownRenderers(getDefaultConfig())],
      }),
      parent: document.body,
    });
    for (const from of [doc.indexOf(body), doc.lastIndexOf(body)]) {
      view.dispatch({ selection: { anchor: doc.length } });
      const widget = [...view.dom.querySelectorAll<HTMLElement>(".preview-math")].find(
        (element) => Math.abs(view.posAtDOM(element) - from) < 8,
      );
      assert.ok(widget !== undefined, "the equation is rendered");
      widget.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      const { empty, head } = view.state.selection.main;
      assert.ok(empty);
      assert.ok(head >= from && head <= from + body.length, `the caret is at ${head}`);
    }
    view.destroy();
  });
});

describe("The formula that the author selects or edits", function () {
  before(async function () {
    this.timeout(30000);
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  let view: EditorView;

  function open(doc: string, anchor: number): void {
    view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor },
        extensions: [markdownParser(), configField, renderMath],
      }),
      parent: document.body,
    });
  }

  afterEach(() => view.destroy());

  const drawn = (): number => view.dom.querySelectorAll(".preview-math").length;
  const previews = (): string[] =>
    [...view.dom.querySelectorAll(".equation-preview mjx-container")].map(
      (element) => element.textContent ?? "",
    );

  it("stays drawn while the pointer selects across it, and shows its source on the release", function () {
    const doc = "one $a$ two $b$ three";
    open(doc, 0);
    assert.equal(drawn(), 2);
    view.dispatch({ selection: { anchor: 1, head: 10 }, userEvent: "select.pointer" });
    assert.equal(drawn(), 2);
    view.dispatch({ selection: { anchor: 1, head: 18 }, userEvent: "select.pointer" });
    assert.equal(drawn(), 2);
    window.dispatchEvent(new window.MouseEvent("mouseup"));
    assert.equal(drawn(), 0);
  });

  it("shows its source on the next move without a button after a release outside the window", function () {
    open("one $a$ two", 0);
    view.dispatch({ selection: { anchor: 1, head: 9 }, userEvent: "select.pointer" });
    window.dispatchEvent(new window.MouseEvent("mousemove", { buttons: 1 }));
    assert.equal(drawn(), 1);
    window.dispatchEvent(new window.MouseEvent("mousemove", { buttons: 0 }));
    assert.equal(drawn(), 0);
  });

  it("shows its source at once under a selection from the keyboard", function () {
    open("one $a$ two", 0);
    view.dispatch({ selection: { anchor: 0, head: 6 }, userEvent: "select" });
    assert.equal(drawn(), 0);
  });

  for (const [open_, close] of [
    ["$$", "$$"],
    ["\\[", "\\]"],
    ["\\begin{align*}", "\\end{align*}"],
  ]) {
    it(`is drawn below its source while the author writes it in ${open_}`, async function () {
      const doc = `before\n\n${open_}\nx\n${close}\n\nafter`;
      const at = doc.indexOf("x") + 1;
      open(doc, at);
      while (previews().length === 0) {
        await idlePeriod();
      }
      assert.equal(drawn(), 0);
      assert.equal(previews().length, 1);
      view.dispatch({ changes: { from: at, insert: "+y" }, selection: { anchor: at + 2 } });
      while (!previews()[0]?.includes("𝑦")) {
        await idlePeriod();
      }
      assert.equal(previews().length, 1);
      view.dispatch({ selection: { anchor: 0 } });
      assert.deepEqual(previews(), []);
      assert.equal(drawn(), 1);
    });
  }

  it("has no second drawing for an inline formula or a selection beyond the formula", async function () {
    const doc = "text $a$\n\n$$\nx\n$$\n\nafter";
    open(doc, 7);
    await idlePeriod();
    assert.deepEqual(previews(), []);
    view.dispatch({ selection: { anchor: 12, head: doc.length } });
    await idlePeriod();
    assert.deepEqual(previews(), []);
  });
});
