/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikZ editor display-size projection
 * CVM-Role:        Utility
 * License:         GNU GPL v3
 *
 * Description:     Projects the physical SVG box emitted by TeX/pdf2svg into
 *                  editor display-math ems. This is typography normalization
 *                  only: it does not classify diagram content or enlarge dense
 *                  diagrams independently of their TeX box.
 *
 * END HEADER
 */

/**
 * Zettlr's MathJax renderer displays mathematics at 1.1em (render-math.ts).
 * TikZ is display mathematics too, so use the same typographic scale rather
 * than making its 10pt standalone document map to prose-sized 1em. Exact
 * Stacks Project comparisons (01JO, 07JW, 067L) keep this factor within ~8%
 * of the corresponding XY-pic diagram widths measured in body-font ems.
 */
export const TIKZ_DISPLAY_MATH_SCALE = 1.1;

/**
 * The width of a TikZ figure in editor display-math ems, or null when the SVG
 * states no size.
 *
 * Cairo, which writes the SVG for pdf2svg, puts the size of the page in points
 * into the viewBox. The unit of the width attribute depends on its version
 * ("124.8pt" before 1.17.6, "124.8" since), so that attribute isn't the size.
 */
export function tikzWidthEm(svg: SVGSVGElement, texFontSizePt: number): number | null {
  const widthPt = svg.viewBox.baseVal.width;
  return widthPt > 0 && texFontSizePt > 0
    ? (widthPt / texFontSizePt) * TIKZ_DISPLAY_MATH_SCALE
    : null;
}
