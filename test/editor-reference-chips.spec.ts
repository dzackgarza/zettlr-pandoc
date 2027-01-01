/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Reference chip rendering red proofs (issue #1 Phase 4)
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Locks the reference-chip presentation contract: every
 *                  RESOLVED workspace reference occurrence renders as an
 *                  independent compact chip with the word and number of the export, authored cluster punctuation, prefixes,
 *                  suffixes, and locators are preserved, mixed
 *                  bibliography/reference clusters stay raw, unresolved
 *                  occurrences stay raw, and a
 *                  definition without a number leaves its reference raw.
 *
 *                  The takeover differential drives real headless
 *                  EditorViews over the CURRENT render-citations extension
 *                  set and the NEW set (citations renderer + chips renderer):
 *                  bibliography-only clusters must produce byte-identical
 *                  decoration DOM under both sets (the parity MUST-assert),
 *                  while supported-family clusters move from
 *                  render-citations' textual crossref branch to chips.
 *
 * END HEADER
 */

import { forceParsing } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { type Decoration, EditorView } from "@codemirror/view";
import type { CitationReading } from "@common/language-server/document-references";
import type { EditorReferences } from "@common/modules/language-client/document-workspace";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { type DocumentReferenceSnapshot } from "@dzack/pandoc-editor/references/types";
import { strict as assert } from "assert";
import CSL from "citeproc";
import { readFileSync } from "fs";
import path from "path";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import {
  documentReferencesField,
  showDocumentReferences,
} from "source/common/modules/markdown-editor/plugins/document-references-field";
import { renderCitations } from "source/common/modules/markdown-editor/renderers/render-citations";
import { renderReferenceChips } from "source/common/modules/markdown-editor/renderers/render-reference-chips";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { initializeMathJax } from "source/common/util/mathtex-to-html";
import { __resetCitationRenderMemoForTests } from "source/common/util/rendered-citations";
import {
  installCitationProvider,
  renderCitationsWith,
  settleCitationWidgets,
} from "./citation-widget-test-helper";
import { AnsweredReferences } from "./document-references-seam";
import { formulasDrawn } from "./idle-period";
import { pandocCitationsOf } from "./pandoc-citations-of";

const BIBLIOGRAPHY = new Map<string, CSLItem>([
  [
    "Ols04",
    {
      id: "Ols04",
      type: "article-journal",
      author: [{ family: "Olsson" }],
      issued: { "date-parts": [[2004]] },
    },
  ],
  [
    "BHPV04",
    {
      id: "BHPV04",
      type: "book",
      author: [{ family: "Barth" }],
      issued: { "date-parts": [[2004]] },
    },
  ],
  [
    "Kod63",
    {
      id: "Kod63",
      type: "article-journal",
      author: [{ family: "Kodaira" }],
      issued: { "date-parts": [[1963]] },
    },
  ],
]);

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");

/** The fixture subset whose keys are all unique: every key resolves. */
const RESOLVED_FILES = [
  path.join("ProjectA", "Theorems.md"),
  path.join("ProjectA", "Coble_Lattice_Table.md"),
  "Standalone_Notes.md",
];

/** The complete fixture workspace: thm:torelli duplicates across projects. */
const FULL_FILES = [
  path.join("ProjectA", "Theorems.md"),
  path.join("ProjectA", "Coble_Lattice_Table.md"),
  path.join("ProjectA", "Halphen_Surfaces.md"),
  "Standalone_Notes.md",
  path.join("ProjectB", "Other_Paper.md"),
];

function fixtureSnapshots(files: string[]): DocumentReferenceSnapshot[] {
  return files.map((relativePath) => {
    const documentPath = path.join(FIXTURE_ROOT, relativePath);
    return extractReferences(documentPath, readFileSync(documentPath, "utf-8"));
  });
}

const CRAFTED = "crafted-editor-buffer.md";

/** The answer for a text among the given fixture files. */
function answerFor(doc: string, files: string[], citations?: CitationReading[]): EditorReferences {
  return new AnsweredReferences(
    [...fixtureSnapshots(files), extractReferences(CRAFTED, doc)],
    [
      {
        rootPath: path.join(FIXTURE_ROOT, "ProjectA"),
        files: ["Theorems.md", "Coble_Lattice_Table.md", "Halphen_Surfaces.md"],
      },
    ],
  ).of(CRAFTED, citations);
}

/** Today's citation rendering, exactly as production configures it. */
const CURRENT_SET: () => Extension[] = () => [markdownParser(), configField, renderCitations];
/** The Phase-4 set: the citations renderer plus the chips renderer. */
const NEW_SET: () => Extension[] = () => [
  markdownParser(),
  configField,
  renderCitations,
  renderReferenceChips,
  documentReferencesField,
];

describe("Reference chips (issue #1 Phase 4)", function () {
  const views: EditorView[] = [];
  let restoreCitationIpc: (() => void) | undefined;

  before(function () {
    restoreCitationIpc = installCitationProvider();
  });

  beforeEach(function () {
    __resetCitationRenderMemoForTests();
    const engine = new CSL.Engine(
      {
        retrieveItem: (id) => {
          const item = BIBLIOGRAPHY.get(id);
          if (item === undefined) throw new Error(`Missing bibliography fixture ${id}`);
          return item;
        },
        retrieveLocale: () => readFileSync("static/csl-locales/locales-en-US.xml", "utf8"),
      },
      readFileSync("static/csl-styles/chicago-author-date.csl", "utf8"),
      "en-US",
      true,
    );
    renderCitationsWith((citationItems, composite) => {
      const mode: EngineCitation["properties"]["mode"] = composite ? "composite" : undefined;
      const citation: EngineCitation = { citationItems, properties: { noteIndex: 0, mode } };
      return engine.previewCitationCluster(citation, [], [], "html");
    });
  });

  after(function () {
    restoreCitationIpc?.();
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function createEditor(
    extensions: Extension[],
    doc: string,
    answer?: EditorReferences,
  ): EditorView {
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions,
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(
      forceParsing(view, doc.length, 5000),
      "the syntax tree must be fully parsed before asserting",
    );
    if (answer !== undefined) {
      showDocumentReferences(view, answer);
    }
    views.push(view);
    return view;
  }

  function chips(view: EditorView): HTMLElement[] {
    return [...view.dom.querySelectorAll<HTMLElement>(".reference-chip")];
  }

  it("updates a term chip when its defining buffer changes without moving the caret", () => {
    const doc = "A @{term:def:bird/many} example.";
    const answer = (label: string): EditorReferences =>
      new AnsweredReferences([
        extractReferences(CRAFTED, doc),
        extractReferences(
          "terms.md",
          '::: {.definition #def:bird defines="Bird; many|' + label + '"}\nBody\n:::\n',
        ),
      ]).of(CRAFTED);
    const view = createEditor(NEW_SET(), doc, answer("Birds"));
    assert.equal(chips(view)[0]?.dataset.referenceKey, "def:bird");
    assert.equal(chips(view)[0]?.textContent, "Birds");
    showDocumentReferences(view, answer("Flocks"));
    assert.equal(chips(view)[0]?.textContent, "Flocks");
    assert.equal(view.state.selection.main.anchor, doc.length);
  });

  it("shows the math of a term as a formula", async () => {
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
    const doc = "A @{term:def:ambient} here.";
    const view = createEditor(
      NEW_SET(),
      doc,
      new AnsweredReferences([
        extractReferences(CRAFTED, doc),
        extractReferences(
          "terms.md",
          '::: {.definition #def:ambient defines="ambient $n$-category"}\nBody\n:::\n',
        ),
      ]).of(CRAFTED),
    );
    const [chip] = chips(view);
    await formulasDrawn(view.dom);
    assert.ok(chip.querySelector("mjx-container") !== null);
    assert.ok(!(chip.textContent ?? "").includes("$"));
    assert.ok((chip.textContent ?? "").startsWith("ambient "));
  });

  describe("resolved occurrences render as independent compact chips", function () {
    it("renders an untitled occurrence with the same principled local numbering as titled references", function () {
      const doc = "The form @eq:intersection-form computes every square.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));

      const rendered = chips(view);
      assert.strictEqual(
        rendered.length,
        1,
        "the single resolved occurrence must render exactly one chip",
      );
      assert.strictEqual(rendered[0].dataset.referenceKey, "eq:intersection-form");
      assert.strictEqual(rendered[0].dataset.referenceFamily, "eq");
      assert.strictEqual(rendered[0].textContent, "eq. (1)");
      assert.ok(
        !view.contentDOM.textContent.includes("@eq:intersection-form"),
        "the authored token must be replaced by the chip",
      );
    });

    it("renders a titled theorem occurrence as its compact number instead of inlining its title", function () {
      const doc = "By @thm:torelli the two surfaces agree.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));

      const rendered = chips(view);
      assert.strictEqual(rendered.length, 1);
      assert.strictEqual(rendered[0].dataset.referenceKey, "thm:torelli");
      assert.strictEqual(rendered[0].dataset.referenceFamily, "thm");
      assert.strictEqual(rendered[0].textContent, "theorem 1A.1");
      assert.ok(
        !rendered[0].textContent?.includes("Torelli for Enriques"),
        "the potentially long title belongs in hover/detail surfaces, not inline prose",
      );
    });

    it("preserves authored prefixes and punctuation around independent chips in a cluster", function () {
      const doc = "Recall [see @tbl:coble-lattices; @eq:intersection-form] for the invariants.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));

      const rendered = chips(view);
      assert.strictEqual(
        rendered.length,
        2,
        "each resolved reference in the cluster must render its own chip",
      );
      assert.deepStrictEqual(
        rendered.map((chip) => [chip.dataset.referenceKey, chip.textContent]),
        [
          ["tbl:coble-lattices", "tbl. 1"],
          ["eq:intersection-form", "eq. (1)"],
        ],
      );

      const cluster = view.dom.querySelector<HTMLElement>(".reference-chip-cluster");
      assert.ok(cluster !== null, "the cluster renders as one widget wrapping its chips");
      assert.strictEqual(
        cluster.textContent,
        "see tbl. 1; eq. (1)",
        "the authored prefix and separator punctuation must be preserved verbatim around the chips",
      );
    });

    it("preserves authored locators and suffixes after the chip", function () {
      const doc = "See [@eq:intersection-form, p. 3] for the squares.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));

      const cluster = view.dom.querySelector<HTMLElement>(".reference-chip-cluster");
      assert.ok(cluster !== null, "the bracketed cluster renders as one widget");
      assert.strictEqual(cluster.textContent, "eq. (1), p. 3");
      assert.strictEqual(chips(view).length, 1);
    });

    it("renders a key in braces as a chip (#257)", function () {
      const doc = "See @{eq:intersection-form} and [see @{thm:torelli}, p. 3] here.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));

      assert.deepStrictEqual(
        [...view.dom.querySelectorAll(".reference-chip-cluster")].map((cluster) => [
          cluster.textContent,
          cluster.querySelectorAll(".reference-chip").length,
        ]),
        [
          ["eq. (1)", 1],
          ["see theorem 1A.1, p. 3", 1],
        ],
      );
    });

    it("shows the number alone for a key behind a minus sign, as Pandoc prints it", function () {
      const doc = "By [-@eq:intersection-form] the square is even.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));
      const cluster = view.dom.querySelector(".reference-chip-cluster");
      assert.strictEqual(cluster?.textContent, "(1)");
    });

    it("takes over the supported-family cluster from render-citations", function () {
      // Today render-citations renders this via its textual crossref branch
      // as 'fig. root-diagram'. Under the NEW set the chips renderer owns it.
      const doc = "See [@fig:root-diagram] for the roots.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));

      const rendered = chips(view);
      assert.strictEqual(rendered.length, 1);
      assert.strictEqual(rendered[0].dataset.referenceKey, "fig:root-diagram");
      assert.strictEqual(rendered[0].textContent, "fig. 1");
      assert.strictEqual(
        view.dom.querySelectorAll(".citeproc-citation").length,
        0,
        "a supported-family cluster must not render through the citation widget anymore",
      );
    });
  });

  describe("unresolved occurrences stay raw", function () {
    it("renders no chip for a missing key and keeps the authored source", function () {
      const doc = "The picture in @fig:nonexistent-diagram is unfinished.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, FULL_FILES));

      assert.strictEqual(chips(view).length, 0, "a missing reference must not render a chip");
      assert.strictEqual(
        view.dom.querySelectorAll(".citeproc-citation").length,
        0,
        "a missing supported-family key must not render through the citation widget",
      );
      assert.ok(
        view.contentDOM.textContent.includes("@fig:nonexistent-diagram"),
        "the authored source must stay raw (diagnostics own missing references)",
      );
    });

    it("renders no chip for a duplicate key and never selects one definition silently", function () {
      // thm:torelli is defined in both ProjectA/Theorems.md and
      // ProjectB/Other_Paper.md in the full fixture workspace.
      const doc = "The argument in @thm:torelli fails in characteristic two.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, FULL_FILES));

      assert.strictEqual(chips(view).length, 0, "a duplicate reference must not render a chip");
      assert.strictEqual(
        view.dom.querySelectorAll(".citeproc-citation").length,
        0,
        "an unresolved supported-family key must not render through the citation widget",
      );
      assert.ok(
        view.contentDOM.textContent.includes("@thm:torelli"),
        "the authored source must stay raw (diagnostics own duplicates)",
      );
    });
  });

  describe("a transaction draws again only the chips that it changes", function () {
    const doc =
      "By @thm:torelli and @eq:intersection-form the squares agree.\n\nA paragraph without a reference follows here.\n";

    /** The decoration objects of the editor, in the order of their sources and positions. */
    function decorations(view: EditorView): Decoration[] {
      const found: Decoration[] = [];
      for (const source of view.state.facet(EditorView.decorations)) {
        const set = typeof source === "function" ? source(view) : source;
        const cursor = set.iter();
        while (cursor.value !== null) {
          found.push(cursor.value);
          cursor.next();
        }
      }
      return found;
    }

    function assertSameObjects(after: Decoration[], before: Decoration[]): void {
      assert.strictEqual(after.length, before.length);
      for (const [index, decoration] of after.entries()) {
        assert.ok(
          decoration === before[index],
          `decoration ${index} must be the object that the editor drew before`,
        );
      }
    }

    it("keeps each chip when the caret moves through text", function () {
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));
      const before = decorations(view);
      assert.strictEqual(chips(view).length, 2);
      assert.ok(before.length >= 2, "each chip is a decoration");

      const start = doc.indexOf("A paragraph");
      for (let step = 0; step < 8; step++) {
        view.dispatch({ selection: { anchor: start + step } });
      }
      assertSameObjects(decorations(view), before);
    });

    it("keeps each chip and the value of the field for an answer with the same content", function () {
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));
      const before = decorations(view);
      const shown = view.state.field(documentReferencesField);
      assert.deepEqual(shown.numbers.get("thm:torelli"), { word: "theorem", number: "1A.1" });

      showDocumentReferences(view, answerFor(doc, RESOLVED_FILES));
      assert.ok(
        view.state.field(documentReferencesField) === shown,
        "the same content keeps the value",
      );
      assertSameObjects(decorations(view), before);
    });

    it("shows the source of a reference that a new view makes a duplicate, and keeps the other chip", function () {
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));
      assert.deepStrictEqual(
        chips(view).map((chip) => chip.dataset.referenceKey),
        ["thm:torelli", "eq:intersection-form"],
      );

      showDocumentReferences(view, answerFor(doc, FULL_FILES));
      assert.deepStrictEqual(
        chips(view).map((chip) => chip.dataset.referenceKey),
        ["eq:intersection-form"],
      );
      assert.ok(
        view.contentDOM.textContent.includes("@thm:torelli"),
        "the duplicate reference shows its source",
      );
    });
  });

  describe("mixed bibliography/reference clusters", function () {
    it("stays raw under the new extension set", function () {
      const doc = "Combine [@thm:torelli; @Ols04, Lem. 7.1] for the argument.";
      const view = createEditor(NEW_SET(), doc, answerFor(doc, RESOLVED_FILES));

      assert.strictEqual(chips(view).length, 0, "no chip may render inside a mixed cluster");
      assert.strictEqual(
        view.dom.querySelectorAll(".citeproc-citation").length,
        0,
        "the mixed cluster must not render through the citation widget",
      );
      assert.ok(
        view.contentDOM.textContent.includes("[@thm:torelli; @Ols04, Lem. 7.1]"),
        "the authored mixed cluster must stay raw (the advisory is a Flowmark diagnostic)",
      );
    });
  });

  describe("bibliography byte-parity (MUST hold in every phase)", function () {
    const bibliographyDocs = [
      "By [@Ols04, Lem. 7.1], some result follows.",
      "See [see @Ols04; @BHPV04] for the surface classification.",
      "@Kod63 says something important about elliptic surfaces.",
      "Smith argues this [-@Kod63] at length.",
    ];

    for (const doc of bibliographyDocs) {
      it(`produces byte-identical citation DOM for ${JSON.stringify(doc)}`, async function () {
        const currentView = createEditor(CURRENT_SET(), doc);
        const answer = answerFor(doc, FULL_FILES);
        const combinedView = createEditor(NEW_SET(), doc, answer);
        assert.equal(combinedView.contentDOM.textContent, doc);
        showDocumentReferences(
          combinedView,
          answerFor(doc, FULL_FILES, await pandocCitationsOf(doc)),
        );
        await Promise.all([
          settleCitationWidgets(currentView.dom),
          settleCitationWidgets(combinedView.dom),
        ]);

        const currentWidgets = [
          ...currentView.dom.querySelectorAll<HTMLElement>(".citeproc-citation"),
        ];
        const combinedWidgets = [
          ...combinedView.dom.querySelectorAll<HTMLElement>(".citeproc-citation"),
        ];

        assert.ok(
          currentWidgets.length >= 1,
          "the parity fixture must actually render a citation widget today",
        );
        assert.deepStrictEqual(
          combinedWidgets.map((widget) => widget.outerHTML),
          currentWidgets.map((widget) => widget.outerHTML),
        );
        assert.strictEqual(combinedView.contentDOM.textContent, currentView.contentDOM.textContent);
        assert.strictEqual(
          chips(combinedView).length,
          0,
          "bibliography clusters must never render chips",
        );
      });
    }
  });
});
