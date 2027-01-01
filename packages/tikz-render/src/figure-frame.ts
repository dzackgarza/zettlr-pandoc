/** The place of a figure's coordinates in its SVG, in the units of the SVG. */
export interface FigureFrame {
  width: number;
  /**
   * The origin of the picture, from the top left corner. The SVG is cut to the
   * edges of the picture, so the origin moves in it when the picture grows to
   * the left or upwards.
   */
  origin: { x: number; y: number } | null;
}

const SVG_WIDTH = /<svg\b[^>]*?\swidth="([\d.]+)/u;
const STROKE_FRAME = /<path\b[^>]*?\stransform="matrix\(1, 0, 0, -1, (-?[\d.]+), (-?[\d.]+)\)"/u;

/**
 * Reads the frame from the output of pdf2svg. It writes the points of a stroke
 * in the coordinates of TeX, and the place of their origin as the transform of
 * the stroke. The first stroke answers for the picture. A picture without
 * strokes tells no origin.
 */
export function figureFrame(markup: string): FigureFrame {
  const width = SVG_WIDTH.exec(markup);
  if (width === null) {
    throw new Error("The rendered TikZ figure holds no SVG with a width.");
  }
  const stroke = STROKE_FRAME.exec(markup);
  return {
    width: Number(width[1]),
    origin: stroke === null ? null : { x: Number(stroke[1]), y: Number(stroke[2]) },
  };
}

/** Where a figure stands in the panel: its top left corner, and the pixels to a unit. */
export interface FigurePlace {
  scale: number;
  left: number;
  top: number;
}

/**
 * The place at which a figure stands after `previous`, so that the parts that
 * both figures have do not move. Without an origin the corner of the figure
 * stays, as the corner of the page does in Gummi.
 */
export function continuedPlace(
  previous: FigureFrame,
  place: FigurePlace,
  next: FigureFrame,
): FigurePlace {
  if (previous.origin === null || next.origin === null) {
    return place;
  }
  return {
    scale: place.scale,
    left: place.left + (previous.origin.x - next.origin.x) * place.scale,
    top: place.top + (previous.origin.y - next.origin.y) * place.scale,
  };
}
