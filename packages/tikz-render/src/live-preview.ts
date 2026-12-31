/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikZ live-preview controller
 * CVM-Role:        Controller
 * License:         GNU GPL v3
 *
 * Description:     Follows the TikZ block that the author edits and shows its
 *                  figure, without coupling to Vue or CodeMirror. A figure
 *                  that the application has already shows at once. Source
 *                  edits are trailing debounced, at most one request of the
 *                  preview runs, and while it runs only the newest source
 *                  waits. A successful older render may become the last-good
 *                  visual for the same block, but stale failures are never
 *                  surfaced over newer source.
 *
 *                  The editor makes one controller and gives it the block of
 *                  each moment. The pane shows the state of the controller
 *                  and starts no render by its mount.
 *
 * END HEADER
 */

import type { TikzSourceBlock } from "@dzack/pandoc-editor/tikz/source-block";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { TikzFigureSource } from "./host";
import type { TikzRenderResult } from "./tikz-render";

export interface TikzLivePreviewTarget extends TikzSourceBlock {
  /**
   * Names the block for as long as the author edits the document around it or
   * in it. A position cannot do this: an edit above the block moves it.
   */
  block: string;
  docPath: string;
  /** Exact Markdown bytes spanning the semantic source, including container prefixes. */
  authoredSource: string;
}

export type TikzRenderSuccess = Extract<TikzRenderResult, { ok: true }>;
export type TikzRenderFailure = Extract<TikzRenderResult, { ok: false }>;

export interface LastGoodFigure {
  source: string;
  definitions?: string;
  result: TikzRenderSuccess;
}

export interface TikzLivePreviewState {
  target: TikzLivePreviewTarget | null;
  lastGood: LastGoodFigure | null;
  failure: TikzRenderFailure | null;
  /** A debounce, queued render, or actual subprocess request is outstanding. */
  pending: boolean;
  /** The owner of the figures works on one request of this preview. */
  rendering: boolean;
  /** The visible last-good figure was compiled from older source. */
  stale: boolean;
}

export type TikzLivePreviewListener = (state: TikzLivePreviewState) => void;

function asRequest(
  target: TikzLivePreviewTarget,
  cachePolicy: "use" | "refresh",
): TikzRenderRequest {
  return {
    source: target.source,
    kind: target.kind,
    language: target.language,
    docPath: target.docPath,
    definitions: target.definitions,
    cachePolicy,
  };
}

/** Whether both targets ask for the same figure. */
function sameFigure(one: TikzRenderRequest, other: TikzRenderRequest): boolean {
  return (
    one.source === other.source &&
    one.kind === other.kind &&
    one.language === other.language &&
    one.docPath === other.docPath &&
    one.definitions === other.definitions
  );
}

export class TikzLivePreviewController {
  private target: TikzLivePreviewTarget | null = null;
  private lastGood: LastGoodFigure | null = null;
  private failure: TikzRenderFailure | null = null;
  /** The key of the answer to the present source. */
  private answered: string | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Stops the one request that runs. */
  private running: AbortController | null = null;
  private queued: TikzRenderRequest | null = null;
  private readonly listeners = new Set<TikzLivePreviewListener>();
  /** The caret is in the block, so the pane shows it. */
  private shown = false;
  /** A file of the figure changed while the caret was elsewhere. */
  private outdated = false;
  private disposed = false;
  private readonly stopListening: () => void;

  constructor(
    private readonly figures: TikzFigureSource,
    private readonly reportError: (message: string, error: unknown) => void,
    private readonly debounceMs = 250,
  ) {
    this.stopListening = figures.onInvalidated((gone) => {
      if (this.answered === null || !gone(this.answered)) {
        return;
      }
      // A file of the figure changed; the source did not. No more edits of
      // the author are to come, so nothing waits for them.
      this.answered = null;
      if (this.shown) {
        this.queueCurrent("use");
        this.publish();
      } else {
        this.outdated = true;
      }
    });
  }

  /** Current immutable presentation snapshot. */
  get state(): TikzLivePreviewState {
    return this.snapshot();
  }

  /** Calls the listener with each new state. Returns its removal. */
  subscribe(listener: TikzLivePreviewListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Tracks the block under the caret. Moving to another block resets visual
   * history; editing the current block preserves its last successful render.
   * Null means that the caret is in no block. That discards nothing: a render
   * that runs is of the figure that the text shows now, and the caret may come
   * back to the block.
   */
  setTarget(target: TikzLivePreviewTarget | null): void {
    if (this.disposed) {
      return;
    }

    this.shown = target !== null;
    if (target === null) {
      return;
    }

    const previous = this.target;
    this.target = target;
    const sameBlock = previous?.block === target.block;
    if (!sameBlock) {
      this.forgetBlock();
    }
    if (previous !== null && sameBlock && !this.outdated && sameFigure(previous, target)) {
      this.publish();
      return;
    }

    // A source edit supersedes any not-yet-started request. This is the key
    // latest-wins rule: if A is compiling and B was queued, typing C removes B
    // immediately; only C may be queued after the trailing debounce expires.
    this.clearDebounce();
    this.queued = null;
    this.failure = null;
    this.answered = null;
    this.outdated = false;
    const known = this.figures.known(asRequest(target, "use"));
    if (known === undefined) {
      this.scheduleDebouncedRender();
    } else {
      this.accept(target, known);
    }
    this.publish();
  }

  /** Recompile the current bytes while explicitly bypassing the stored figure. */
  forceRender(): void {
    if (this.disposed || this.target === null) {
      return;
    }
    this.clearDebounce();
    this.failure = null;
    this.answered = null;
    this.queueCurrent("refresh");
    this.publish();
  }

  dispose(): void {
    this.disposed = true;
    this.stopListening();
    this.listeners.clear();
    this.forgetBlock();
  }

  private forgetBlock(): void {
    this.clearDebounce();
    this.running?.abort(new DOMException("The TikZ preview left this figure", "AbortError"));
    this.queued = null;
    this.lastGood = null;
    this.failure = null;
    this.answered = null;
    this.outdated = false;
  }

  private scheduleDebouncedRender(): void {
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.queueCurrent("use");
      this.publish();
    }, this.debounceMs);
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private queueCurrent(cachePolicy: "use" | "refresh"): void {
    const target = this.target;
    if (target === null) {
      return;
    }

    this.queued = asRequest(target, cachePolicy);
    this.startNext();
  }

  private startNext(): void {
    const request = this.queued;
    if (request === null || this.running !== null || this.disposed) {
      return;
    }

    this.queued = null;
    const running = new AbortController();
    this.running = running;
    this.publish();

    this.figures
      .figure(request, running.signal)
      .catch((error: unknown) => {
        if (running.signal.aborted) {
          return null;
        }
        this.reportError("TikZ render request failed", error);
        const result: TikzRenderFailure = {
          ok: false,
          kind: "pandoc-error",
          log: error instanceof Error ? error.message : String(error),
        };
        return { key: null, result };
      })
      .then((answer) => {
        this.running = null;
        if (answer !== null && !running.signal.aborted) {
          this.accept(request, answer);
        }
        this.startNext();
        this.publish();
      });
  }

  private accept(
    request: TikzRenderRequest,
    answer: { key: string | null; result: TikzRenderResult },
  ): void {
    const current = this.target !== null && sameFigure(this.target, request);
    if (current) {
      this.answered = answer.key;
    }

    if (answer.result.ok) {
      // A completed successful render remains useful as the visual baseline
      // even if the author typed newer source while it was compiling.
      if (current || !this.lastGoodIsCurrent()) {
        this.lastGood = {
          source: request.source,
          definitions: request.definitions,
          result: answer.result,
        };
      }
      if (current) {
        this.failure = null;
      }
      return;
    }

    // A diagnostic for source the author has already changed is stale noise.
    // Keep the last-good picture and wait for the newest queued source.
    if (current) {
      this.failure = answer.result;
    }
  }

  /** Whether the last good figure is that of the present text. */
  private lastGoodIsCurrent(): boolean {
    return (
      this.lastGood !== null &&
      this.lastGood.source === this.target?.source &&
      this.lastGood.definitions === this.target.definitions
    );
  }

  private snapshot(): TikzLivePreviewState {
    return {
      target: this.target,
      lastGood: this.lastGood,
      failure: this.failure,
      pending: this.running !== null || this.queued !== null || this.debounceTimer !== null,
      rendering: this.running !== null,
      stale: this.lastGood !== null && this.target !== null && !this.lastGoodIsCurrent(),
    };
  }

  private publish(): void {
    const state = this.snapshot();
    for (const listener of [...this.listeners]) {
      listener(state);
    }
  }
}
