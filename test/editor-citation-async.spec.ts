/**
 * The citations of a document in the editor: the authored text until the
 * workspace service answers, then the rendered citation or the failure.
 */

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { workspaceService } from "@common/modules/workspace-service";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { strict as assert } from "assert";
import {
  documentReferencesField,
  showDocumentReferences,
} from "source/common/modules/markdown-editor/plugins/document-references-field";
import { renderCitations } from "source/common/modules/markdown-editor/renderers/render-citations";
import { citationTooltip } from "source/common/modules/markdown-editor/tooltips/citations";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { __resetCitationRenderMemoForTests } from "source/common/util/rendered-citations";
import { AnsweredReferences } from "./document-references-seam";

async function nextTurn(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("async citation widget rendering", function () {
  const invoke = workspaceService.invoke;
  let view: EditorView | undefined;

  /** Answers each request of the window to the workspace service. */
  function answerWith(answer: (channel: string, message: { command: string }) => unknown): void {
    workspaceService.invoke = (async (channel: string, message: { command: string }) =>
      answer(channel, message)) as typeof invoke;
  }

  it("shows the winning bibliography and competing paths as text in the citation hover", async () => {
    const doc = "See [@Ols04].";
    const selected = "/live/<draft>.bib";
    const other = "/book/pinned.bib";
    answerWith((channel, message) => {
      assert.equal(channel, "citeproc-provider");
      // The message as the service receives it
      assert.deepEqual(JSON.parse(JSON.stringify(message)), {
        command: "get-citation-preview",
        payload: { database: CITEPROC_MAIN_DB, citations: [{ id: "Ols04" }] },
      });
      return {
        bibliography: [
          { bibstart: "", bibend: "", entryspacing: 1, linespacing: 1 },
          ['<div class="csl-entry">Live title</div>'],
        ],
        sources: [{ work: "Ols04", selected, alternatives: [other] }],
      };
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

  it("leaves the label of a block with a wrong prefix to the lint", function () {
    const text = "::: {.question #q:main}\nWhy?\n:::\n\nBy @q:main and @Ols04.\n";
    view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [markdownParser(), configField, documentReferencesField],
      }),
      parent: document.body,
    });
    showDocumentReferences(
      view,
      new AnsweredReferences([extractReferences("/a.md", text)]).of("/a.md"),
    );
    assert.equal(citationTooltip(view, text.indexOf("@q:main") + 2, 1), null);
    assert.ok(citationTooltip(view, text.indexOf("@Ols04") + 2, 1));
  });

  afterEach(function () {
    view?.destroy();
    view = undefined;
    document.body.replaceChildren();
    __resetCitationRenderMemoForTests();
    workspaceService.invoke = invoke;
  });

  it("shows the authored text until the citation is rendered, and again when the caret leaves it", async function () {
    answerWith((channel, message) => {
      if (channel === "citeproc-provider" && message.command === "get-citation") {
        return "(Olsson 2004)";
      }
      return undefined;
    });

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

    view.dispatch({ selection: { anchor: doc.indexOf("@Ols04") + 2 } });
    assert.equal(view.dom.querySelector(".citeproc-citation"), null);
    view.dispatch({ selection: { anchor: doc.length } });
    await nextTurn();
    assert.equal(view.dom.querySelector(".citeproc-citation")?.textContent, "(Olsson 2004)");
  });

  it("shows the authored source and the failure of a citation that citeproc rejects, and a later success", async function () {
    let rejected = true;
    answerWith((channel, message) => {
      if (channel === "citeproc-provider" && message.command === "get-citation") {
        if (rejected) {
          throw new Error(
            "Citeproc citation invariant failed for [AW71]: Citation would render no content",
          );
        }
        return "Artin and Winters (1971)";
      }
      return undefined;
    });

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

    // The cause of the failure can go away: the author changes the style or
    // the database.
    rejected = false;
    view.dispatch({ selection: { anchor: doc.indexOf("@AW71") + 2 } });
    view.dispatch({ selection: { anchor: doc.length } });
    await nextTurn();
    assert.equal(
      view.dom.querySelector(".citeproc-citation")?.textContent,
      "Artin and Winters (1971)",
    );
  });
});
