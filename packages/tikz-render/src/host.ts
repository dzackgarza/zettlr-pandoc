/**
 * What the compiled TikZ preview needs from the application that shows it:
 * a TeX renderer, a URL for each rendered figure, and an error log.
 */

import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { TikzFigure } from "./figure-owner";
import type { TikzRenderSuccess } from "./live-preview";
import type { TikzRenderResult } from "./tikz-render";

/** Where the views of a window get their figures. */
export interface TikzFigureSource {
  /** The valid figure of a request when the window has it already. */
  known: (request: TikzRenderRequest) => TikzFigure | undefined;
  /** Asks the owner of the figures. An aborted signal gives up the figure. */
  figure: (request: TikzRenderRequest, signal: AbortSignal) => Promise<TikzFigure>;
  /**
   * Tells which figures are not valid any longer. A view that shows one asks
   * for it again. Returns the removal of the listener.
   */
  onInvalidated: (listener: (gone: (key: string) => boolean) => void) => () => void;
}

export type TikzPreviewTheme = "light" | "dark";

export interface TikzPreviewHost {
  createPreview?: (invalidate: () => void) => {
    render: (request: TikzRenderRequest) => Promise<TikzRenderResult>;
    dispose: () => void;
  };
  render: (request: TikzRenderRequest) => Promise<TikzRenderResult>;
  figureUrl: (figure: TikzRenderSuccess) => string;
  reportError: (message: string, error: unknown) => void;
}
