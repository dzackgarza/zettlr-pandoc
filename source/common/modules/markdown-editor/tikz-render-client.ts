/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikzFigureClient, showTikzFigure
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The TikZ figures of this window. The workspace service
 *                  owns each figure; the window keeps the valid ones, so a
 *                  view that is created again shows its figure at once and
 *                  sends no request.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { askTikzFigures } from "@common/workspace-connection/tikz-figure-requests";
import type { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { TikzFigure } from "@dzack/tikz-render/figure-owner";
import type { TikzFigureSource } from "@dzack/tikz-render/host";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import { LRUCache } from "lru-cache";

// The figures of some long documents. An older one is one request away.
const KNOWN_FIGURES = 200;

function requestIdentity({ kind, language, docPath, source }: TikzRenderRequest): string {
  return [kind, language, pathDirname(docPath), source].join("\0");
}

export class TikzFigureClient implements TikzFigureSource {
  private readonly figures = new LRUCache<string, TikzFigure>({ max: KNOWN_FIGURES });
  private readonly listeners = new Set<(gone: (key: string) => boolean) => void>();
  private listening = false;

  constructor(private readonly service: Pick<WorkspaceServiceClient, "invoke" | "on" | "onEnd">) {}

  known(request: TikzRenderRequest): TikzFigure | undefined {
    return this.figures.get(requestIdentity(request));
  }

  async figure(request: TikzRenderRequest, signal: AbortSignal): Promise<TikzFigure> {
    this.listen();
    const figure = await askTikzFigures(
      this.service,
      { command: "figure", payload: request },
      signal,
    );
    if (figure.held) {
      this.figures.set(requestIdentity(request), figure);
    }
    return figure;
  }

  onInvalidated(listener: (gone: (key: string) => boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private listen(): void {
    if (this.listening) {
      return;
    }
    this.listening = true;
    this.service.on("tikz-figures-invalidated", (keys) => {
      const gone = new Set(keys);
      this.drop((key) => gone.has(key));
    });
    // The next process watches no file of the figures that this window has.
    this.service.onEnd(() => {
      this.drop(() => true);
    });
  }

  private drop(gone: (key: string) => boolean): void {
    for (const [identity, { key }] of this.figures.entries()) {
      if (gone(key)) {
        this.figures.delete(identity);
      }
    }
    for (const listener of [...this.listeners]) {
      listener(gone);
    }
  }
}

export const tikzFigures = new TikzFigureClient(workspaceService);

/**
 * Shows one figure in a view as long as the view exists: at once when the
 * window has it, and again when it is not valid any longer.
 */
export function showTikzFigure(
  request: TikzRenderRequest,
  view: { waiting: () => void; show: (result: TikzRenderResult) => void },
  figures: TikzFigureSource = tikzFigures,
): { rebuild: () => void; close: () => void } {
  let shown: string | undefined;
  let asking: AbortController | undefined;

  function ask(cachePolicy: "use" | "refresh"): void {
    asking?.abort();
    const current = new AbortController();
    asking = current;
    view.waiting();
    figures.figure({ ...request, cachePolicy }, current.signal).then(
      ({ key, result }) => {
        if (asking === current) {
          asking = undefined;
          shown = key;
          view.show(result);
        }
      },
      (error: unknown) => {
        if (asking === current) {
          asking = undefined;
          shown = undefined;
          reportError("Could not ask for a TikZ figure", error);
          view.show({
            ok: false,
            kind: "pandoc-error",
            log: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
  }

  const stopListening = figures.onInvalidated((gone) => {
    if (asking === undefined && shown !== undefined && gone(shown)) {
      ask("use");
    }
  });

  const known = figures.known(request);
  if (known === undefined) {
    ask("use");
  } else {
    shown = known.key;
    view.show(known.result);
  }

  return {
    rebuild: () => {
      ask("refresh");
    },
    close: () => {
      stopListening();
      asking?.abort();
      asking = undefined;
      shown = undefined;
    },
  };
}

/** The figures of the live pane, which schedules its own requests. */
export function createTikzPreview(invalidate: () => void): {
  render: (request: TikzRenderRequest) => Promise<TikzRenderResult>;
  dispose: () => void;
} {
  const disposed = new AbortController();
  let shown: string | undefined;
  const stopListening = tikzFigures.onInvalidated((gone) => {
    if (shown !== undefined && gone(shown)) {
      shown = undefined;
      invalidate();
    }
  });
  return {
    render: async (request) => {
      shown = undefined;
      const { key, result } = await tikzFigures.figure(request, disposed.signal);
      shown = key;
      return result;
    },
    dispose: () => {
      stopListening();
      disposed.abort();
    },
  };
}
