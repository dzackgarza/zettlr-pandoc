/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Definition badge red proofs (issue #1 Phase 4)
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Locks the definition-badge contract: every reference
 *                  definition in the current document carries a subtle label
 *                  badge plus a separate always-visible citing-count badge
 *                  (including zero), the count is the workspace-wide citing
 *                  occurrence count, and clicking the count badge emits the
 *                  same reference-search signal family as Mod-P, keyed to
 *                  that definition. Assertions target the badge DOM and the
 *                  emitted intent, never overlay internals.
 *
 * END HEADER
 */

import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { resolveWorkspace } from "@dzack/pandoc-editor/references/resolve-references";
import { type DocumentReferenceSnapshot } from "@dzack/pandoc-editor/references/types";
import { strict as assert } from "assert";
import { readFileSync } from "fs";
import path from "path";
import {
  openReferenceSearchEffect,
  type ReferenceSearchRequest,
} from "source/common/modules/markdown-editor/plugins/reference-search-effect";
import {
  type EditorWorkspaceReferences,
  workspaceReferencesField,
  workspaceReferencesUpdate,
} from "source/common/modules/markdown-editor/plugins/workspace-references-field";
import { renderReferenceDefinitions } from "source/common/modules/markdown-editor/renderers/render-reference-definitions";
import { configField } from "source/common/modules/markdown-editor/util/configuration";

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");
const WORKSPACE_FILES = [
  path.join("ProjectA", "Theorems.md"),
  path.join("ProjectA", "Coble_Lattice_Table.md"),
  path.join("ProjectA", "Halphen_Surfaces.md"),
  "Standalone_Notes.md",
  path.join("ProjectB", "Other_Paper.md"),
];

const THEOREMS_PATH = path.join(FIXTURE_ROOT, "ProjectA", "Theorems.md");
const COBLE_PATH = path.join(FIXTURE_ROOT, "ProjectA", "Coble_Lattice_Table.md");

function workspaceSnapshots(): DocumentReferenceSnapshot[] {
  return WORKSPACE_FILES.map((relativePath) => {
    const documentPath = path.join(FIXTURE_ROOT, relativePath);
    return extractReferences(documentPath, readFileSync(documentPath, "utf-8"));
  });
}

/** The typed editor payload for one open fixture document. */
function payloadFor(documentPath: string): { doc: string; payload: EditorWorkspaceReferences } {
  const doc = readFileSync(documentPath, "utf-8");
  const snapshots = workspaceSnapshots();
  const snapshot = snapshots.find((candidate) => candidate.documentPath === documentPath);
  assert.ok(snapshot !== undefined, `the fixture workspace must contain ${documentPath}`);
  return {
    doc,
    payload: {
      snapshot,
      workspaceOccurrences: snapshots.flatMap((s) => s.occurrences),
      resolutions: resolveWorkspace(snapshots),
    },
  };
}

describe("Reference definition badges (issue #1 Phase 4)", function () {
  const views: EditorView[] = [];

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function createEditor(
    documentPath: string,
    capturedRequests?: ReferenceSearchRequest[],
  ): { view: EditorView; payload: EditorWorkspaceReferences } {
    const { doc, payload } = payloadFor(documentPath);
    const state = EditorState.create({
      doc,
      selection: { anchor: 0 },
      extensions: [
        markdownParser(),
        configField,
        workspaceReferencesField,
        renderReferenceDefinitions,
        EditorView.updateListener.of((update) => {
          if (capturedRequests === undefined) {
            return;
          }
          for (const transaction of update.transactions) {
            for (const effect of transaction.effects) {
              if (effect.is(openReferenceSearchEffect)) {
                capturedRequests.push(effect.value);
              }
            }
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(
      forceParsing(view, doc.length, 5000),
      "the syntax tree must be fully parsed before asserting",
    );
    view.dispatch({ effects: workspaceReferencesUpdate.of(payload) });
    views.push(view);
    return { view, payload };
  }

  function labelBadges(view: EditorView): HTMLElement[] {
    return [...view.dom.querySelectorAll<HTMLElement>(".reference-definition-badge")];
  }

  function countBadges(view: EditorView): HTMLElement[] {
    return [...view.dom.querySelectorAll<HTMLElement>(".reference-count-badge")];
  }

  function countBadgeFor(view: EditorView, key: string): HTMLElement {
    const badge = view.dom.querySelector<HTMLElement>(
      `.reference-count-badge[data-reference-key="${key}"]`,
    );
    assert.ok(badge !== null, `expected an always-visible count badge for ${key}`);
    return badge;
  }

  it("renders one subtle label badge per definition, showing the authored key", function () {
    const { view, payload } = createEditor(THEOREMS_PATH);

    // Fixture invariant: the proof div, the empty-key near-miss, and the
    // unsupported table: prefix never become definitions.
    const keys = payload.snapshot.definitions.map((definition) => definition.key);
    assert.strictEqual(
      keys.length,
      18,
      "the fixture must define one target per supported theorem family",
    );
    assert.ok(!keys.includes("thm:should-not-index"), "proof divs are never definitions");

    const badges = labelBadges(view);
    assert.deepStrictEqual(
      badges.map((badge) => badge.dataset.referenceKey),
      keys,
      "every definition must carry exactly one label badge, in document order",
    );
    assert.deepStrictEqual(
      badges.map((badge) => badge.textContent),
      keys,
      "the label badge shows the authored key",
    );
  });

  it("renders a separate always-visible count badge for every definition, including zero", function () {
    const { view, payload } = createEditor(THEOREMS_PATH);

    const badges = countBadges(view);
    assert.strictEqual(
      badges.length,
      payload.snapshot.definitions.length,
      "every definition carries its own count badge, even at zero citing locations",
    );

    // thm:torelli is cited twice across the workspace: once in the Halphen
    // cluster and once in the standalone notes.
    const torelli = countBadgeFor(view, "thm:torelli");
    assert.strictEqual(torelli.dataset.citingCount, "2");
    assert.strictEqual(torelli.textContent, "2 references");

    // def:halphen-pencil is never cited anywhere: the badge must still be
    // present and must say so.
    const uncited = countBadgeFor(view, "def:halphen-pencil");
    assert.strictEqual(uncited.dataset.citingCount, "0");
    assert.strictEqual(uncited.textContent, "0 references");
  });

  it("counts citing locations workspace-wide with a singular form for exactly one", function () {
    const { view } = createEditor(COBLE_PATH);

    // tbl:coble-lattices, eq:intersection-form, and sec:moduli are each
    // cited exactly once (all from Halphen_Surfaces.md); fig:root-diagram
    // and lst:sage-run are never cited.
    assert.strictEqual(countBadgeFor(view, "tbl:coble-lattices").textContent, "1 reference");
    assert.strictEqual(countBadgeFor(view, "eq:intersection-form").textContent, "1 reference");
    assert.strictEqual(countBadgeFor(view, "sec:moduli").textContent, "1 reference");
    assert.strictEqual(countBadgeFor(view, "fig:root-diagram").textContent, "0 references");
    assert.strictEqual(countBadgeFor(view, "lst:sage-run").textContent, "0 references");
  });

  it("keeps the authored definition source intact next to its badges", function () {
    const { view } = createEditor(COBLE_PATH);

    assert.ok(countBadges(view).length > 0, "the document must render count badges");
    // Badges decorate, they never replace: the authored id attributes stay
    // in the document text.
    assert.strictEqual(view.state.doc.toString(), readFileSync(COBLE_PATH, "utf-8"));
    for (const badge of [...labelBadges(view), ...countBadges(view)]) {
      assert.ok(
        !/\b(Theorem|Table|Figure|Equation|Section|Listing)\s+\d/.test(badge.textContent ?? ""),
        "badges never display a computed reference number",
      );
    }
  });

  it("emits the Mod-P signal family keyed to the definition when the count badge is clicked", function () {
    const captured: ReferenceSearchRequest[] = [];
    const { view } = createEditor(THEOREMS_PATH, captured);

    const torelli = countBadgeFor(view, "thm:torelli");
    torelli.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

    // The request names ONLY the key (issues #53, #46): the citing
    // occurrences come from the provider's merged snapshot App.vue fetches
    // at open time, never from a renderer-captured copy in the click.
    assert.deepStrictEqual(
      captured,
      [{ key: "thm:torelli" }],
      "clicking the count badge must dispatch exactly one openReferenceSearchEffect keyed to the definition",
    );
    assert.strictEqual(
      torelli.dataset.citingCount,
      "2",
      "the emitted intent belongs to the badge that shows the citing count",
    );
  });

  it("puts one anchor for the badges at the end of each line of a definition", function () {
    // The anchor is the room of the badges in the flow of the text (#212).
    const { view, payload } = createEditor(COBLE_PATH);
    const { doc } = view.state;
    const { from, to } = view.viewport;

    const definitionLines = [
      ...new Set(
        payload.snapshot.definitions
          .filter((definition) => definition.range.to >= from && definition.range.to <= to)
          .map((definition) => doc.lineAt(definition.range.to).number),
      ),
    ].sort((a, b) => a - b);
    assert.ok(definitionLines.length >= 5, "the fixture has definitions in the viewport");

    const anchors = [...view.contentDOM.querySelectorAll<HTMLElement>(".reference-badge-anchor")];
    assert.deepStrictEqual(
      anchors.map((anchor) => doc.lineAt(view.posAtDOM(anchor)).number),
      definitionLines,
    );
    for (const anchor of anchors) {
      const position = view.posAtDOM(anchor);
      assert.strictEqual(position, doc.lineAt(position).to, "the anchor ends its line");
    }
  });
});
