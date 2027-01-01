import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { renderMath } from "@dzack/pandoc-editor/renderers/render-math";
import { renderRawTex } from "@dzack/pandoc-editor/renderers/render-raw-tex";
import { strict as assert } from "assert";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { initializeMathJax } from "source/common/util/mathtex-to-html";
import { formulasDrawn } from "./idle-period";

const PLAIN_TEXT = "\n\nThe caret rests here.\n";

describe("TeX commands that a document defines", function () {
  const views: EditorView[] = [];

  before(async function () {
    this.timeout(30000);
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
  });

  /** An editor with its caret in a paragraph at the end of the text. */
  function editor(text: string): EditorView {
    const doc = text + PLAIN_TEXT;
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length - 1 },
        extensions: [markdownParser(), configField, renderMath, renderRawTex],
      }),
      parent: document.body,
    });
    assert.ok(forceParsing(view, doc.length, 5000));
    views.push(view);
    return view;
  }

  async function formulas(view: EditorView): Promise<string[]> {
    await formulasDrawn(view.dom);
    return [...view.dom.querySelectorAll("mjx-container")].map(
      (formula) => formula.textContent ?? "",
    );
  }

  function replace(view: EditorView, old: string, text: string): void {
    const from = view.state.doc.toString().indexOf(old);
    assert.notEqual(from, -1);
    view.dispatch({ changes: { from, to: from + old.length, insert: text } });
    assert.ok(forceParsing(view, view.state.doc.length, 5000));
  }

  it("draws a formula with a command that the document defines through another one", async function () {
    const view = editor(
      "\\newcommand*{\\ring}[1]{R_{#1}}\n\\newcommand{\\base}{\\ring{0}}\n\nOver $\\base$.",
    );
    assert.deepEqual(await formulas(view), ["𝑅0"]);
  });

  it("draws the formula again when the author changes the definition", async function () {
    const view = editor("\\newcommand{\\base}{A}\n\nOver $\\base$ and $B$.");
    assert.deepEqual(await formulas(view), ["𝐴", "𝐵"]);
    replace(view, "{A}", "{C}");
    assert.deepEqual(await formulas(view), ["𝐶", "𝐵"]);
  });

  it("gives a formula the definition that stands before it", async function () {
    const view = editor(
      "\\newcommand{\\base}{A}\n\n$\\base$\n\n\\renewcommand{\\base}{B}\n\n$\\base$",
    );
    assert.deepEqual(await formulas(view), ["𝐴", "𝐵"]);
  });

  it("does not give the command of one document to another", async function () {
    editor("\\newcommand{\\onlyhere}{A}\n\n$\\onlyhere$");
    const [formula] = await formulas(editor("$\\onlyhere$"));
    assert.ok(!formula.includes("𝐴"), formula);
  });

  it("draws the usual ways to define a command", async function () {
    const view = editor(
      [
        "\\DeclareRobustCommand{\\one}{A}",
        "\\def\\two#1{B_{#1}}",
        "\\NewDocumentCommand{\\three}{m}{C_{#1}}",
        "\\NewDocumentCommand{\\five}{O{0} m}{D_{#1#2}}",
        "\\DeclareMathOperator{\\four}{Ext}",
        "",
        "$\\one$ $\\two{1}$ $\\three{2}$ $\\four$ $\\five{1}$ $\\five[2]{1}$",
      ].join("\n"),
    );
    assert.deepEqual(await formulas(view), ["𝐴", "𝐵1", "𝐶2", "Ext", "𝐷01", "𝐷21"]);
  });

  it("shows a block of definitions as one line that names the commands", function () {
    const view = editor("\\newcommand{\\aa}{A}\n\\newcommand{\\bb}[1]{\n  B_{#1}\n}\n\nText.");
    assert.equal(
      view.dom.querySelector(".raw-tex-definitions")?.textContent,
      "TeX definitions: \\aa  \\bb",
    );
    view.dispatch({ selection: { anchor: 3 } });
    assert.equal(view.dom.querySelector(".raw-tex-definitions"), null);
    assert.ok(view.contentDOM.textContent.includes("\\newcommand{\\aa}{A}"));
  });

  it("keeps the source of a block that holds more than definitions", function () {
    const view = editor("\\newcommand{\\aa}{A}\n\\tableofcontents\n\nText.");
    assert.equal(view.dom.querySelector(".raw-tex-definitions"), null);
    assert.ok(view.contentDOM.textContent.includes("\\tableofcontents"));
  });
});

describe("LaTeX lists in a document", function () {
  before(async function () {
    this.timeout(30000);
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  function drawn(text: string): HTMLElement {
    const doc = text + PLAIN_TEXT;
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length - 1 },
        extensions: [markdownParser(), configField, renderMath, renderRawTex],
      }),
      parent: document.body,
    });
    assert.ok(forceParsing(view, doc.length, 5000));
    return view.contentDOM;
  }

  it("draws nested items with their formulas and styles", async function () {
    const dom = drawn(
      String.raw`\newcommand{\cusp}{K}

\begin{enumerate}
  \item The \emph{first} cusp $\cusp$:
  \begin{itemize}
    \item one~two
    \item 5\% --- \textbf{all}
  \end{itemize}
  \item Last.
\end{enumerate}`,
    );
    const outer = [...dom.querySelectorAll(".raw-tex-list > ol > li")];
    assert.equal(outer.length, 2);
    assert.equal(outer[0].querySelector("em")?.textContent, "first");
    await formulasDrawn(dom);
    assert.equal(outer[0].querySelector("mjx-container")?.textContent, "𝐾");
    assert.deepEqual(
      [...outer[0].querySelectorAll("ul > li")].map((item) => item.textContent?.trim()),
      ["one\u00a0two", "5% \u2014 all"],
    );
    assert.equal(outer[1].textContent, "Last. ");
  });

  it("draws the labels that a list and its items state", function () {
    const dom = drawn(
      "\\begin{enumerate}[label=(\\roman*), nosep]\n\\item A\n\\item[(*)] B\n\\item C\n\\end{enumerate}",
    );
    const items = [...dom.querySelectorAll<HTMLElement>("li")];
    assert.deepEqual(
      items.map((item) => item.style.listStyleType),
      ['"(i) "', "", '"(ii) "'],
    );
    assert.equal(items[1].textContent?.trim(), "(*) B");
  });

  it("draws a description with its terms", function () {
    const dom = drawn(
      "\\begin{description}\n\\item[Cusp] a point\n\\item[Fan] cones\n\\end{description}",
    );
    assert.deepEqual(
      [...dom.querySelectorAll("dt")].map((term) => term.textContent),
      ["Cusp", "Fan"],
    );
  });

  it("keeps the source of a list with a command that it does not know", function () {
    const dom = drawn("\\begin{itemize}\n\\item See \\cite{x}.\n\\end{itemize}");
    assert.equal(dom.querySelector(".raw-tex-list"), null);
    assert.ok(dom.textContent?.includes("\\cite{x}"));
  });
});
