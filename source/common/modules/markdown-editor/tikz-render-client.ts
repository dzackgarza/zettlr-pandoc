/** Shared renderer-side TikZ request memo for widgets, lint, and preview consumers. */

import { reportError } from "@common/util/error-reporting";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";

const previews = new Map<string, () => void>();
let stopListening: (() => void) | undefined;

/** One subscription for each mounted preview, independent of the selection. */
export function createTikzPreview(invalidate: () => void) {
  let previewId: string | undefined;
  function dispose(): void {
    if (previewId === undefined) return;
    previews.delete(previewId);
    if (previews.size === 0) {
      stopListening?.();
      stopListening = undefined;
    }
    void window.ipc
      .invoke("application", { command: "tikz-preview-close", payload: previewId })
      .catch((error: unknown) => reportError("Could not stop watching TikZ inputs", error));
    previewId = undefined;
  }
  function render(request: TikzRenderRequest): Promise<TikzRenderResult> {
    if (!request.source.includes("\\input")) {
      dispose();
      return requestTikzRender(request);
    }
    if (previewId === undefined) {
      previewId = crypto.randomUUID();
      previews.set(previewId, invalidate);
      stopListening ??= window.ipc.on("tikz-input-changed", (_event, id) => previews.get(id)?.());
    }
    return window.ipc.invoke("application", {
      command: "tikz-render",
      payload: { ...request, previewId },
    });
  }
  return { render, dispose };
}

let renderMemo = new Map<string, Promise<TikzRenderResult>>();

export function __resetTikzRenderMemoForTests(): void {
  renderMemo = new Map();
}

export function requestTikzRender(request: TikzRenderRequest): Promise<TikzRenderResult> {
  const policy = request.cachePolicy === undefined ? "use" : request.cachePolicy;
  const key = `${policy}\0${request.kind}\0${request.language}\0${request.docPath}\0${request.source}`;
  const memoized = renderMemo.get(key);
  if (memoized !== undefined) {
    return memoized;
  }

  const pending: Promise<TikzRenderResult> = window.ipc.invoke("application", {
    command: "tikz-render",
    payload: request,
  });
  renderMemo.set(key, pending);
  const clear = (): void => {
    if (renderMemo.get(key) === pending) {
      renderMemo.delete(key);
    }
  };
  void pending.then(clear, clear);
  return pending;
}
