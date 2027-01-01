/**
 * What the views of the TikZ figures need from the application that shows
 * them: the figures, a URL for each rendered figure, and an error log.
 */

import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { TikzFigure } from "./figure-owner";
import type { TikzRenderSuccess } from "./live-preview";

/** Where the views of a window get their figures. */
export interface TikzFigureSource {
  /** The valid figure of a request when the window has it already. */
  known: (request: TikzRenderRequest) => TikzFigure | undefined;
  /** Asks the owner of the figures. An aborted signal gives up the figure. */
  figure: (request: TikzRenderRequest, signal: AbortSignal) => Promise<TikzFigure>;
  /** The document has another text in the place of this figure: nothing compiles it for that place. */
  replaced: (request: TikzRenderRequest) => void;
  /** The author edits this figure: its next text finds a compile that is ready for it. */
  editing: (request: TikzRenderRequest) => void;
  /** The author edits no figure of this document any longer. */
  editingEnded: (docPath: string) => void;
  /**
   * Tells which figures are not valid any longer. A view that shows one asks
   * for it again. Returns the removal of the listener.
   */
  onInvalidated: (listener: (gone: (key: string) => boolean) => void) => () => void;
}

export type TikzPreviewTheme = "light" | "dark";

export interface TikzPreviewHost {
  figureUrl: (figure: TikzRenderSuccess) => string;
  reportError: (message: string, error: unknown) => void;
}
