/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Completion help-link specs (issue #1, review A2 red)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The panel beside a label of the completion list shows the
 *                  excerpt of its definition, and a link that opens the quick
 *                  reference of Pandoc in the window of the editor.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { type Completion, CompletionContext } from "@codemirror/autocomplete";
import { EditorState, type StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { referenceExcerpt } from "@dzack/pandoc-editor/references/reference-excerpt";
import { strict as assert } from "assert";
import { readFileSync } from "fs";
import path from "path";
import { citing } from "source/common/modules/markdown-editor/autocomplete/citing";
import { openPandocQuickHelpEffect } from "source/common/modules/markdown-editor/plugins/pandoc-quick-help-effect";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { AnsweredReferences } from "./document-references-seam";

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");
const THEOREMS_PATH = path.join(FIXTURE_ROOT, "ProjectA", "Theorems.md");

const THEOREMS = extractReferences(THEOREMS_PATH, readFileSync(THEOREMS_PATH, "utf-8"));

describe("Completion help link (review A2)", function () {
  const views: EditorView[] = [];
  /** Every openPandocQuickHelpEffect observed on a created view. */
  const observedHelpRequests: Array<StateEffect<unknown>> = [];

  afterEach(function () {
    observedHelpRequests.splice(0);
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  async function labelOptions(): Promise<Completion[]> {
    const doc = "See @";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [
        markdownParser(),
        configField,
        new AnsweredReferences([THEOREMS]).requests(THEOREMS_PATH, () => view.state.doc),
        EditorView.updateListener.of((update) => {
          for (const transaction of update.transactions) {
            for (const effect of transaction.effects) {
              if (effect.is(openPandocQuickHelpEffect)) {
                observedHelpRequests.push(effect);
              }
            }
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: document.body });
    views.push(view);
    // The editor gives the context its view.
    const ctx = new CompletionContext(view.state, doc.length, false, view);
    return (await citing.entries(ctx, "")) ?? [];
  }

  async function panelOf(label: Completion): Promise<HTMLElement> {
    assert.ok(typeof label.info === "function", `${label.label} has an info panel`);
    const info = await label.info(label);
    assert.ok(info instanceof HTMLElement, "the info panel must be a DOM element");
    return info;
  }

  it("shows the type, the title and the excerpt of each label", async function () {
    const labels = await labelOptions();
    assert.strictEqual(labels.length, THEOREMS.definitions.length);
    for (const [index, label] of labels.entries()) {
      const panel = await panelOf(label);
      assert.strictEqual(panel.firstElementChild?.textContent, label.detail);
      // The panel shows at once, and the excerpt comes with the next answer.
      await new Promise((resolve) => setTimeout(resolve, 0));
      // It shows its source until it is rendered, which can be the case already
      // here, so the words before its first formula are compared.
      const [words] = referenceExcerpt(THEOREMS.definitions[index]).split("$");
      assert.notEqual(words.trim(), "");
      const shown = panel.querySelector("[data-reference-excerpt]")?.textContent ?? "";
      assert.ok(shown.startsWith(words), shown);
    }
  });

  it("the info panel links to the Pandoc quick reference and the link dispatches the open-help effect", async function () {
    const [label] = await labelOptions();
    const dom = await panelOf(label);

    const link = dom.querySelector<HTMLElement>("[data-open-help]");
    assert.ok(link !== null, "the info panel must expose the quick-help link as [data-open-help]");
    assert.ok(
      (link.textContent ?? "").includes("Pandoc quick reference"),
      "the link must name the quick reference so the affordance is discoverable",
    );

    assert.strictEqual(
      observedHelpRequests.length,
      0,
      "building the panel must not open the help by itself",
    );
    link.click();
    assert.strictEqual(
      observedHelpRequests.length,
      1,
      "clicking the link must dispatch exactly one openPandocQuickHelpEffect on the inviting view",
    );
  });
});
