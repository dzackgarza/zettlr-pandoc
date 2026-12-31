import { strict as assert } from "assert";
import {
  TIKZ_DISPLAY_MATH_SCALE,
  tikzWidthEm,
} from "source/common/modules/markdown-editor/tikz-display-size";

function svg(attributes: string): SVGSVGElement {
  const host = document.createElement("div");
  host.innerHTML = `<svg ${attributes}></svg>`;
  const element = host.querySelector("svg");
  assert.ok(element !== null);
  return element;
}

describe("TikZ editor display-size projection", function () {
  it("projects the physical TeX width into the same 1.1em display-math scale as MathJax", function () {
    assert.strictEqual(TIKZ_DISPLAY_MATH_SCALE, 1.1);
    const width = tikzWidthEm(svg('viewBox="0 0 72.842 59.074"'), 10) ?? 0;
    assert.ok(Math.abs(width - 8.01262) < 1e-10);
    assert.strictEqual(tikzWidthEm(svg('viewBox="0 0 120 50"'), 12), 11);
  });

  it("gives one figure one size, whichever unit Cairo wrote on its width", function () {
    const box = 'viewBox="0 0 124.815 50.118"';
    const older = svg(`width="124.815pt" height="50.118pt" ${box}`);
    const newer = svg(`width="124.815" height="50.118" ${box}`);
    assert.ok(tikzWidthEm(newer, 10) !== null);
    assert.strictEqual(tikzWidthEm(newer, 10), tikzWidthEm(older, 10));
  });

  it("does not guess when the SVG states no size", function () {
    assert.strictEqual(tikzWidthEm(svg(""), 10), null);
  });
});
