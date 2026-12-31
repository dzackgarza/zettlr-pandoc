import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { TikzFigures } from "../src/figure-owner";
import type { TikzRenderConfig, TikzRenderResult } from "../src/tikz-render";

/**
 * Asks a new owner for one figure and closes it. The owner knows no earlier
 * answer, so the figure comes from the cache directory or from a compile.
 */
export async function renderOnce(
  request: TikzRenderRequest,
  config: TikzRenderConfig,
): Promise<TikzRenderResult> {
  const reported: Error[] = [];
  const figures = new TikzFigures({
    config: async () => config,
    enqueue: (run, { signal }) => ({ result: run({ signal }), setPriority: () => {} }),
    invalidated: () => {},
    report: (error) => reported.push(error),
  });
  try {
    const { result } = await figures.figure(request, { priority: 0 });
    if (reported.length > 0) throw reported[0];
    return result;
  } finally {
    await figures.close();
  }
}
