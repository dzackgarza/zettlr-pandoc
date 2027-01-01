/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikzFiguresIPCContract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests to the owner of the TikZ figures. An aborted
 *                  request gives up the figure: a compile that waits leaves
 *                  the queue when no other request wants it.
 *
 * END HEADER
 */

import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { TikzFigure } from "@dzack/tikz-render/figure-owner";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";

/** Whether a figure compiles, or how it fails. */
export type TikzCheckResult = { ok: true } | Extract<TikzRenderResult, { ok: false }>;

export type TikzFiguresIPCContract = {
  /** The figure for a view that somebody sees. */
  figure: {
    request: { payload: TikzRenderRequest };
    response: TikzFigure;
  };
  /** The author wrote another text in the place of this figure. */
  replaced: {
    request: { payload: TikzRenderRequest };
    response: void;
  };
  /** The author edits this figure: a compile waits for its next text. */
  editing: {
    request: { payload: TikzRenderRequest };
    response: void;
  };
  /** The author edits no figure of this document any longer. */
  "editing-ended": {
    request: { payload: { docPath: string } };
    response: void;
  };
};
