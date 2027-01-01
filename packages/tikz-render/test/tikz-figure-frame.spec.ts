import { strict as assert } from "node:assert";
import { continuedPlace, figureFrame } from "../src/figure-frame";

// The circle of radius 1 cm at the origin, with an arrow to (2.5, 0), and the
// same with a second arrow to (-2, 0), as pdf2svg writes them.
const stroke = (x: number, y: number): string =>
  `<path fill="none" stroke-width="0.3985" stroke="rgb(0%, 0%, 0%)" d="M 0 0 L 70 0 " transform="matrix(1, 0, 0, -1, ${x}, ${y})"/>`;
const figure = (width: number, strokes: string): string =>
  `<figure class="tikzcd"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="61.076" viewBox="0 0 ${width} 61.076"><g><path d="M 1 1 Z "/></g>${strokes}</svg></figure>`;

describe("TikZ figure frame", function () {
  it("reads the width and the origin of the picture from the SVG", function () {
    assert.deepEqual(figureFrame(figure(103.596, stroke(30.538, 30.538) + stroke(95.9, 30.538))), {
      width: 103.596,
      origin: { x: 30.538, y: 30.538 },
    });
  });

  it("tells no origin for a picture without strokes", function () {
    assert.deepEqual(figureFrame(figure(12.5, "")), { width: 12.5, origin: null });
  });

  it("keeps the parts of a picture in place when it grows to the left and upwards", function () {
    const before = figureFrame(figure(103, stroke(30, 30)));
    const after = figureFrame(figure(133, stroke(60, 45)));
    assert.deepEqual(continuedPlace(before, { scale: 4, left: 10, top: 20 }, after), {
      scale: 4,
      left: 10 - 30 * 4,
      top: 20 - 15 * 4,
    });
  });

  it("keeps the corner of a picture that tells no origin", function () {
    const place = { scale: 4, left: 10, top: 20 };
    const plain = figureFrame(figure(12.5, ""));
    assert.deepEqual(continuedPlace(plain, place, figureFrame(figure(50, stroke(3, 4)))), place);
  });
});
