import { browserAdaptor } from "@mathjax/src/cjs/adaptors/browserAdaptor.js";
import { strict as assert } from "assert";
import {
  createTypesetter,
  type MathJaxDisplay,
  type Typeset,
  texInput,
} from "source/common/util/mathjax-typesetter";
import {
  initializeMathJax,
  isTypeset,
  mathJaxToHTML,
  prepareEquation,
} from "source/common/util/mathtex-to-html";

const MACROS = { RR: "\\mathbb{R}", set: ["\\left\\{ #1 \\right\\}", 1] as [string, number] };

const EQUATIONS = [
  'x_i^2 + \\frac{1}{2} \\leq \\alpha\' < \\text{"y"}',
  "\\sum_{i=0}^n a_i = \\int_0^1 f(x)\\,dx",
  "\\left( \\sqrt[3]{\\frac{x}{y}} \\right) \\otimes \\overline{y} \\to \\hat{z}",
  "\\RR \\subset \\set{\\mathcal{O}_X}, \\operatorname{Hom}(A, B) \\text{ and } \\mathfrak{g}",
  "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\xrightarrow[f]{\\ce{H2O}} \\boldsymbol{\\iota}",
  "\\begin{align*} a &= b \\\\ &\\underbrace{c}_{d} \\tag{1} \\end{align*}",
  "\\unknown{x} + \\text{a \\& b}",
];

/** An equation as the worker typesets it, or undefined if it leaves it to the window. */
async function typesetByWorker(
  equation: string,
  display: MathJaxDisplay,
  definitions = "",
): Promise<string | undefined> {
  await new Promise<void>((resolve) => {
    prepareEquation(equation, display, definitions, "page", resolve);
  });
  return isTypeset(equation, display, definitions)
    ? mathJaxToHTML(equation, display, definitions)
    : undefined;
}

/** The HTML as the page has it, which reads `0` and `0px` as one length. */
function inPage(html: string | undefined): string | undefined {
  if (html === undefined) {
    return undefined;
  }
  const element = document.createElement("div");
  element.innerHTML = html;
  for (const styled of element.querySelectorAll<HTMLElement>("[style]")) {
    styled.setAttribute("style", styled.style.cssText);
  }
  return element.innerHTML;
}

describe("Typesetting beside the window", function () {
  this.timeout(30000);
  let typesetInWindow: Typeset;

  before(async function () {
    await initializeMathJax(MACROS);
    typesetInWindow = await createTypesetter(
      browserAdaptor(),
      document,
      texInput<HTMLElement, Text, Document>(MACROS),
      "http://localhost:3000/mathjax",
    );
  });

  it("gives the page the same equation as the window", async function () {
    for (const equation of EQUATIONS) {
      for (const display of ["inline", "display"] as const) {
        const html = await typesetByWorker(equation, display);
        assert.equal(inPage(html), inPage(typesetInWindow(equation, display, "")), equation);
      }
    }
  });

  it("knows the commands of the document for one equation only", async function () {
    const definitions = "\\newcommand{\\mine}{\\mathbf{M}}";
    assert.equal(
      inPage(await typesetByWorker("\\mine^2", "inline", definitions)),
      inPage(typesetInWindow("\\mine^2", "inline", definitions)),
    );
    assert.match((await typesetByWorker("\\mine^3", "inline")) ?? "", /color: ?red/u);
  });

  it("leaves an equation with a character that no font of MathJax has to the window", async function () {
    assert.equal(await typesetByWorker("x = \\text{漢}", "inline"), undefined);
    // MathJax shows its message about an error in a font of the page.
    assert.equal(await typesetByWorker("\\frac{", "inline"), undefined);
  });

  it("typesets the equations of the page before those ahead of it", async function () {
    const order: string[] = [];
    await new Promise<void>((resolve) => {
      const done = (name: string) => () => {
        if (order.push(name) === 4) {
          resolve();
        }
      };
      const end = prepareEquation("a_0", "inline", "", "ahead", done("dropped"));
      for (const name of ["a_1", "a_2", "a_3"]) {
        prepareEquation(name, "inline", "", "ahead", done(name));
      }
      prepareEquation("a_4", "inline", "", "page", done("a_4"));
      prepareEquation("a_3", "inline", "", "page", done("a_3, for the page"));
      end();
    });
    assert.deepEqual([...order].sort(), ["a_1", "a_3", "a_3, for the page", "a_4"]);
    assert.ok(order.indexOf("a_4") < order.indexOf("a_1"), order.join(", "));
    assert.ok(!order.includes("dropped"));
  });
});
