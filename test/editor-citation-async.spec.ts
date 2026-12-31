/**
 * Live citation rendering must never block CodeMirror on synchronous IPC.
 */

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import {
  __resetCitationRenderMemoForTests,
  renderCitations,
} from "source/common/modules/markdown-editor/renderers/render-citations";
import { citationTooltip } from "source/common/modules/markdown-editor/tooltips/citations";
import { configField } from "source/common/modules/markdown-editor/util/configuration";

async function nextTurn(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("async citation widget rendering", function () {
  // Read the seam when the suite runs: at file load no spec may have provided it yet
  let originalIpc: typeof window.ipc;
  let view: EditorView | undefined;

  before(function () {
    originalIpc = window.ipc;
  });

  it("shows the winning bibliography and competing paths as text in the citation hover", async () => {
    const doc = "See [@Ols04].";
    const selected = "/live/<draft>.bib";
    const other = "/book/pinned.bib";
    Object.defineProperty(window, "ipc", {
      configurable: true,
      value: {
        ...originalIpc,
        invoke: async (
          channel: string,
          message: { command: string; payload: { citations: string[] } },
        ) => {
          assert.equal(channel, "citeproc-provider");
          assert.equal(message.command, "get-citation-preview");
          assert.deepEqual(message.payload.citations, ["Ols04"]);
          return {
            bibliography: [
              { bibstart: "", bibend: "", entryspacing: 1, linespacing: 1 },
              ['<div class="csl-entry">Live title</div>'],
            ],
            sources: [{ work: "Ols04", selected, alternatives: [other] }],
          };
        },
      },
    });
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [markdownParser(), configField] }),
      parent: document.body,
    });
    const tooltip = citationTooltip(view, doc.indexOf("Ols04"), 1);
    assert.ok(tooltip);
    const { dom } = tooltip.create(view);
    await nextTurn();
    assert.equal(dom.querySelector(".csl-entry")?.textContent, "Live title");
    const source = dom.querySelector("small")?.textContent ?? "";
    assert.ok(source.startsWith(`@Ols04 · ${selected}`) && source.endsWith(other), source);
    assert.equal(dom.querySelector("draft"), null);
  });

  afterEach(function () {
    view?.destroy();
    view = undefined;
    document.body.replaceChildren();
    __resetCitationRenderMemoForTests();
    Object.defineProperty(window, "ipc", {
      configurable: true,
      writable: true,
      value: originalIpc,
    });
  });

  it("upgrades authored text asynchronously and reuses the memo after a remount", async function () {
    let invokes = 0;
    const ipcDouble = {
      send: () => undefined,
      sendSync: () => undefined,
      on: () => () => undefined,
      invoke: async (channel: string, message: { command?: string }) => {
        if (channel === "citeproc-provider" && message.command === "get-citation") {
          invokes++;
          return "(Olsson 2004)";
        }
        return undefined;
      },
    };
    Object.defineProperty(window, "ipc", { configurable: true, writable: true, value: ipcDouble });

    const doc = "See [@Ols04] for details.\n";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField, renderCitations],
    });
    view = new EditorView({ state, parent: document.body });

    const initial = view.dom.querySelector<HTMLElement>(".citeproc-citation");
    assert.ok(initial !== null);
    assert.equal(initial.textContent, "[@Ols04]");
    assert.equal(initial.classList.contains("citeproc-pending"), true);

    await nextTurn();
    assert.equal(initial.textContent, "(Olsson 2004)");
    assert.equal(initial.classList.contains("citeproc-pending"), false);
    assert.equal(invokes, 1);

    view.dispatch({ selection: { anchor: doc.indexOf("@Ols04") + 2 } });
    assert.equal(view.dom.querySelector(".citeproc-citation"), null);
    view.dispatch({ selection: { anchor: doc.length } });
    await nextTurn();

    assert.equal(view.dom.querySelector(".citeproc-citation")?.textContent, "(Olsson 2004)");
    assert.equal(
      invokes,
      1,
      "a remounted identical citation must reuse the settled render promise",
    );
  });

  it("keeps authored source visible and visibly errored when citeproc rejects an impossible render", async function () {
    let invokes = 0;
    const ipcDouble = {
      send: () => undefined,
      sendSync: () => undefined,
      on: () => () => undefined,
      invoke: async (channel: string, message: { command?: string }) => {
        if (channel === "citeproc-provider" && message.command === "get-citation") {
          invokes++;
          throw new Error(
            "Citeproc citation invariant failed for [AW71]: Citation would render no content",
          );
        }
        return undefined;
      },
    };
    Object.defineProperty(window, "ipc", { configurable: true, writable: true, value: ipcDouble });

    const doc = "the work of @AW71 on stable reduction.\n";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField, renderCitations],
    });
    view = new EditorView({ state, parent: document.body });

    await nextTurn();
    const failed = view.dom.querySelector<HTMLElement>(".citeproc-citation");
    assert.ok(failed !== null);
    assert.equal(failed.textContent, "@AW71");
    assert.equal(failed.classList.contains("error"), true);
    assert.match(failed.title, /Citeproc citation invariant failed.*AW71/);
    assert.doesNotMatch(failed.textContent ?? "", /NO_PRINTED_FORM|no printed form/i);
    assert.equal(invokes, 1);

    // A rejected render is not memoized as a poisoned result. Re-entering the
    // rendered state retries the provider and can recover after the root cause
    // is fixed or the style/database changes.
    view.dispatch({ selection: { anchor: doc.indexOf("@AW71") + 2 } });
    view.dispatch({ selection: { anchor: doc.length } });
    await nextTurn();
    assert.equal(invokes, 2);
  });
});
