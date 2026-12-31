/**
 * What the compiled TikZ preview needs from the application that shows it:
 * a TeX renderer, a URL for each rendered figure, and an error log.
 */

import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { TikzRenderSuccess } from "./live-preview";
import type { TikzRenderResult } from "./tikz-render";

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
