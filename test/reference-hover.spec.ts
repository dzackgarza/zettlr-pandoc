import "./provision-renderer-window-seams";
import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { type DocumentReferenceSnapshot } from "@dzack/pandoc-editor/references/types";
import { strict as assert } from "assert";
import { readFileSync } from "fs";
import path from "path";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import {
  documentReferencesField,
  showDocumentReferences,
} from "source/common/modules/markdown-editor/plugins/document-references-field";
import { referenceTooltip } from "source/common/modules/markdown-editor/tooltips/references";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { initializeMathJax } from "source/common/util/mathtex-to-html";
import {
  installCitationProvider,
  renderCitationsWith,
  renderCitekeys,
} from "./citation-widget-test-helper";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";
import { AnsweredReferences } from "./document-references-seam";

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");
const THEOREMS_PATH = path.join(FIXTURE_ROOT, "ProjectA", "Theorems.md");
const HALPHEN_PATH = path.join(FIXTURE_ROOT, "ProjectA", "Halphen_Surfaces.md");

const RESOLVED_FILES = [
  path.join("ProjectA", "Theorems.md"),
  path.join("ProjectA", "Coble_Lattice_Table.md"),
  path.join("ProjectA", "Halphen_Surfaces.md"),
  "Standalone_Notes.md",
];

function workspaceSnapshots(): DocumentReferenceSnapshot[] {
  return RESOLVED_FILES.map((relativePath) => {
    const documentPath = path.join(FIXTURE_ROOT, relativePath);
    return extractReferences(documentPath, readFileSync(documentPath, "utf-8"));
  });
}

describe("Reference hover tooltips (issue #1 Phase 4)", function () {
  const views: EditorView[] = [];
  let removeCitationProvider: () => void;

  before(async function () {
    this.timeout(30000);
    removeCitationProvider = installCitationProvider();
    // The documents name no library of their own and cite no work.
    documentCollaborationIpcDouble.setInvokeResponder(async ({ command: channel, payload }) =>
      channel === "application" &&
      (payload as { command: string }).command === "get-document-citations"
        ? { database: "", labelSuffixes: [] }
        : undefined,
    );
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
    renderCitationsWith(renderCitekeys);
  });

  after(function () {
    removeCitationProvider();
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function createHalphenEditor(): { view: EditorView; doc: string } {
    const doc = readFileSync(HALPHEN_PATH, "utf-8");
    const snapshots = workspaceSnapshots();
    const references = new AnsweredReferences(snapshots);

    const state = EditorState.create({
      doc,
      selection: { anchor: 0 },
      extensions: [
        markdownParser(),
        configField,
        documentReferencesField,
        references.requests(HALPHEN_PATH),
      ],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(
      forceParsing(view, doc.length, 5000),
      "the syntax tree must be fully parsed before asserting",
    );
    showDocumentReferences(view, references.of(HALPHEN_PATH));
    views.push(view);
    return { view, doc };
  }

  it("answers a tooltip spanning exactly the authored @key token of a resolved occurrence", async function () {
    const { view, doc } = createHalphenEditor();
    const token = "@thm:torelli";
    const from = doc.indexOf(token);
    assert.ok(from > 0, "the fixture must cite thm:torelli");

    const tooltip = await referenceTooltip(view, from + 3, 1);
    assert.ok(
      tooltip !== null,
      "a resolved supported-family occurrence must produce a hover tooltip",
    );
    assert.strictEqual(tooltip.pos, from);
    assert.strictEqual(tooltip.end, from + token.length);
  });

  it("presents type, key, path, and enclosing section of the resolved definition", async function () {
    const { view, doc } = createHalphenEditor();
    const from = doc.indexOf("@thm:torelli");

    const tooltip = await referenceTooltip(view, from + 3, 1);
    assert.ok(
      tooltip !== null,
      "a resolved supported-family occurrence must produce a hover tooltip",
    );
    const { dom } = tooltip.create(view);

    assert.strictEqual(
      dom.querySelector<HTMLElement>("[data-reference-type]")?.textContent,
      "Theorem",
    );
    assert.strictEqual(
      dom.querySelector<HTMLElement>("[data-reference-key]")?.textContent,
      "thm:torelli",
    );
    assert.strictEqual(
      dom.querySelector<HTMLElement>("[data-reference-path]")?.textContent,
      THEOREMS_PATH,
    );
    assert.strictEqual(
      dom.querySelector<HTMLElement>("[data-reference-section]")?.textContent,
      "Main results",
    );
  });

  it("presents a bounded rendered excerpt of the definition plus an expand indicator", async function () {
    const { view, doc } = createHalphenEditor();
    const from = doc.indexOf("@thm:torelli");

    const tooltip = await referenceTooltip(view, from + 3, 1);
    assert.ok(
      tooltip !== null,
      "a resolved supported-family occurrence must produce a hover tooltip",
    );
    const { dom } = tooltip.create(view);

    const excerpt = dom.querySelector<HTMLElement>("[data-reference-excerpt]");
    assert.ok(excerpt !== null, "the tooltip must carry the rendered excerpt");
    const text = excerpt.textContent ?? "";
    assert.ok(
      text.includes("Two complex Enriques surfaces"),
      "the excerpt renders the definition body",
    );
    assert.ok(!text.includes(":::"), "the excerpt is rendered, never raw fence source");
    assert.ok(
      !text.includes("Halphen pencil of index"),
      "the excerpt is bounded to the hovered definition, never the whole defining document",
    );
    assert.ok(
      !/\bTheorem\s+\d/.test(text),
      "the excerpt never displays a computed reference number",
    );

    assert.ok(
      dom.querySelector("[data-reference-expand]") !== null,
      "the tooltip must present its expand action indicator",
    );
  });

  it("renders excerpt math with MathJax structure, not flattened Unicode text (issue #7)", async function () {
    this.timeout(30000);
    const { view, doc } = createHalphenEditor();
    const from = doc.indexOf("@eq:intersection-form");
    assert.ok(from > 0, "the fixture must cite eq:intersection-form");

    const tooltip = await referenceTooltip(view, from + 3, 1);
    assert.ok(tooltip !== null, "the resolved equation occurrence must produce a hover tooltip");
    const { dom } = tooltip.create(view);
    const excerpt = dom.querySelector<HTMLElement>("[data-reference-excerpt]");
    assert.ok(excerpt !== null, "the tooltip must carry the rendered excerpt");

    for (let round = 0; round < 200 && excerpt.childElementCount === 0; round++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(excerpt.childElementCount > 0, "the excerpt must upgrade to rendered markdown");

    const container = excerpt.querySelector("mjx-container");
    assert.ok(container !== null, "the excerpt must keep the MathJax container element");
    assert.ok(
      container.querySelector("mjx-math") !== null,
      "the container must keep its structural layout elements, not flat glyph text",
    );
  });

  it("answers null for a missing reference instead of fabricating a target", async function () {
    const { view, doc } = createHalphenEditor();
    const from = doc.indexOf("@fig:nonexistent-diagram");
    assert.ok(from > 0, "the fixture must cite a missing key");

    assert.strictEqual(await referenceTooltip(view, from + 3, 1), null);
  });

  it("leaves bibliography citations to the citation tooltip", async function () {
    const { view, doc } = createHalphenEditor();
    const from = doc.indexOf("@Ols04");
    assert.ok(from > 0, "the fixture must contain a bibliography citation");

    assert.strictEqual(await referenceTooltip(view, from + 2, 1), null);
  });

  it("answers null over plain prose", async function () {
    const { view, doc } = createHalphenEditor();
    const from = doc.indexOf("Restricting");
    assert.ok(from > 0);

    assert.strictEqual(await referenceTooltip(view, from + 2, 1), null);
  });
});
