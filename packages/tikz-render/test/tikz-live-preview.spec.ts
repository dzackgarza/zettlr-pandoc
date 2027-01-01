/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikZ live-preview scheduling proofs
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Locks the CPU/feedback-loop contract independently of Vue:
 *                  trailing debounce, one in-flight render, newest queued
 *                  source only, last-good retention across compile failures,
 *                  stale-diagnostic suppression, explicit cache-bypassing
 *                  force renders, figures that the window has already, and
 *                  figures whose input file changed.
 *
 * END HEADER
 */

import { contiguousSourceLineRanges } from "@dzack/pandoc-editor/tikz/source-block";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { strict as assert } from "assert";
import type { TikzFigureSource } from "../src/host";
import { TikzLivePreviewController, type TikzLivePreviewTarget } from "../src/live-preview";
import type { TikzRenderResult } from "../src/tikz-render";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';

function target(source: string, from = 10, block = "figure"): TikzLivePreviewTarget {
  return {
    block,
    from,
    to: from + source.length,
    sourceFrom: from,
    sourceTo: from + source.length,
    source,
    sourceLineRanges: contiguousSourceLineRanges(source, from),
    kind: "raw",
    language: "tikzcd",
    authored: { from, to: from + source.length, language: "tikzcd" },
    docPath: "/notes/diagram.md",
  };
}

function success(name: string): TikzRenderResult {
  return {
    ok: true,
    html: `<div>${SVG}</div>`,
    svg: SVG,
    svgPath: `/cache/${name}.svg`,
    texFontSizePt: 10,
  };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolveResult!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    resolveResult = resolve;
  });
  return { promise, resolve: resolveResult };
}

interface Figures extends TikzFigureSource {
  /** Tells the views that no figure is valid any longer. */
  invalidate: () => void;
}

/** The figures of a window that asks `render` for each one that it does not know. */
function figuresOf(
  render: (request: TikzRenderRequest, signal: AbortSignal) => Promise<TikzRenderResult>,
  known: Record<string, TikzRenderResult> = {},
): Figures {
  const listeners = new Set<(gone: (key: string) => boolean) => void>();
  const figure = (source: string, result: TikzRenderResult) => ({
    key: source,
    result,
    held: true,
  });
  return {
    known: ({ source }) =>
      known[source] === undefined ? undefined : figure(source, known[source]),
    figure: async (request, signal) => figure(request.source, await render(request, signal)),
    onInvalidated: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    invalidate: () => {
      for (const listener of listeners) {
        listener(() => true);
      }
    },
  };
}

function failTest(message: string, error: unknown): void {
  assert.fail(`${message}: ${String(error)}`);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("TikZ live preview controller", function () {
  it("trailing-debounces rapid edits to the newest source", async function () {
    const requests: TikzRenderRequest[] = [];
    const controller = new TikzLivePreviewController(
      figuresOf(async (request) => {
        requests.push(request);
        return success("latest");
      }),
      failTest,
      10,
    );

    controller.setTarget(target("A"));
    controller.setTarget(target("AB"));
    controller.setTarget(target("ABC"));
    await sleep(30);

    assert.deepStrictEqual(
      requests.map((request) => request.source),
      ["ABC"],
    );
    assert.strictEqual(controller.state.lastGood?.source, "ABC");
    assert.strictEqual(controller.state.pending, false);
    controller.dispose();
  });

  it("keeps one render in flight and replaces queued intermediate source with the newest edit", async function () {
    const requests: TikzRenderRequest[] = [];
    const first = deferred<TikzRenderResult>();
    const second = deferred<TikzRenderResult>();
    const controller = new TikzLivePreviewController(
      figuresOf((request) => {
        requests.push(request);
        return requests.length === 1 ? first.promise : second.promise;
      }),
      failTest,
      8,
    );

    controller.setTarget(target("A"));
    await sleep(20);
    assert.deepStrictEqual(
      requests.map((request) => request.source),
      ["A"],
    );

    controller.setTarget(target("AB"));
    await sleep(12); // AB becomes queued behind A.
    controller.setTarget(target("ABC")); // AB is immediately superseded.
    await sleep(12);
    assert.deepStrictEqual(
      requests.map((request) => request.source),
      ["A"],
      "no second compile starts while A is live",
    );

    first.resolve(success("a"));
    await sleep(5);
    assert.deepStrictEqual(
      requests.map((request) => request.source),
      ["A", "ABC"],
      "only the newest queued source starts next",
    );
    second.resolve(success("abc"));
    await sleep(5);
    controller.dispose();
  });

  it("keeps the last good figure when current source fails to compile", async function () {
    const controller = new TikzLivePreviewController(
      figuresOf(async (request) =>
        request.source === "good"
          ? success("good")
          : {
              ok: false,
              kind: "compile-error",
              errors: [{ line: 2, message: "Undefined control sequence.", sourceLine: "\\nope" }],
              log: "latex log",
            },
      ),
      failTest,
      5,
    );

    controller.setTarget(target("good"));
    await sleep(15);
    assert.strictEqual(controller.state.lastGood?.source, "good");

    controller.setTarget(target("broken"));
    await sleep(15);
    assert.strictEqual(
      controller.state.lastGood?.source,
      "good",
      "compile failure does not erase the visual reference",
    );
    assert.strictEqual(controller.state.failure?.kind, "compile-error");
    assert.strictEqual(controller.state.stale, true);
    controller.dispose();
  });

  it("does not flash an error from source that was edited away while compiling", async function () {
    const first = deferred<TikzRenderResult>();
    let calls = 0;
    const controller = new TikzLivePreviewController(
      figuresOf(async (request) => {
        calls++;
        if (calls === 1) {
          return await first.promise;
        }
        return success(request.source);
      }),
      failTest,
      5,
    );

    controller.setTarget(target("broken"));
    await sleep(12);
    controller.setTarget(target("fixed"));
    await sleep(12);
    first.resolve({
      ok: false,
      kind: "compile-error",
      errors: [{ line: 1, message: "old error", sourceLine: "broken" }],
      log: "",
    });
    await sleep(8);
    assert.strictEqual(
      controller.state.failure,
      null,
      "the stale failure is not surfaced over fixed source",
    );
    await sleep(8);
    assert.strictEqual(controller.state.lastGood?.source, "fixed");
    controller.dispose();
  });

  it("force render bypasses the cache even when source is unchanged", async function () {
    const requests: TikzRenderRequest[] = [];
    const controller = new TikzLivePreviewController(
      figuresOf(async (request) => {
        requests.push(request);
        return success(String(requests.length));
      }),
      failTest,
      5,
    );

    controller.setTarget(target("same"));
    await sleep(15);
    controller.forceRender();
    await sleep(5);

    assert.deepStrictEqual(
      requests.map((request) => request.cachePolicy),
      ["use", "refresh"],
    );
    controller.dispose();
  });

  it("keeps the last good figure of a block that an edit above it moves", async function () {
    const second = deferred<TikzRenderResult>();
    const controller = new TikzLivePreviewController(
      figuresOf(async ({ source }) => (source === "one" ? success("one") : await second.promise)),
      failTest,
      5,
    );

    controller.setTarget(target("one"));
    await sleep(15);
    controller.setTarget(target("one", 400));
    controller.setTarget(target("two", 400));
    assert.strictEqual(controller.state.lastGood?.source, "one");
    assert.strictEqual(controller.state.stale, true);

    controller.setTarget(target("two", 10, "another figure"));
    assert.strictEqual(controller.state.lastGood, null, "another block starts without a figure");
    controller.dispose();
  });

  it("shows at once a figure that the window has", function () {
    const controller = new TikzLivePreviewController(
      figuresOf(() => assert.fail("a known figure needs no request"), { known: success("known") }),
      failTest,
    );

    controller.setTarget(target("known"));
    assert.strictEqual(controller.state.lastGood?.source, "known");
    assert.strictEqual(controller.state.pending, false);
    controller.dispose();
  });

  it("asks again for a figure whose input file changed", async function () {
    let version = 0;
    const figures = figuresOf(async () => success(`version-${String(++version)}`));
    const controller = new TikzLivePreviewController(figures, failTest, 5);

    controller.setTarget(target("\\input{figure}"));
    await sleep(15);
    figures.invalidate();
    await sleep(5);
    assert.strictEqual(controller.state.lastGood?.result.svgPath, "/cache/version-2.svg");
    controller.dispose();
  });

  it("keeps the block that the caret leaves, and gives it up for another block", async function () {
    let asked: AbortSignal | undefined;
    const controller = new TikzLivePreviewController(
      figuresOf(async (_request, signal) => {
        asked = signal;
        return await new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(signal.reason);
          });
        });
      }),
      failTest,
      5,
    );

    controller.setTarget(target("slow"));
    await sleep(15);
    const slow = asked;
    controller.setTarget(null);
    assert.strictEqual(slow?.aborted, false);

    controller.setTarget(target("other", 90, "another figure"));
    assert.strictEqual(slow?.aborted, true);
    controller.dispose();
  });
});
