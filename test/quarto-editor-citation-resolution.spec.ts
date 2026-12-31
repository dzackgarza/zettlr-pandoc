/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Quarto editor citation resolution and startup race proof
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Drives the real citation engine against real .bib fixtures
 *                  and real CodeMirror EditorViews to prove:
 *                  1. A nested chapter cites from the bibliographies of the
 *                     Quarto book whose folder is above it.
 *                  2. The real engine cannot resolve @Stacks under CITEPROC_MAIN_DB,
 *                     rendering .citeproc-citation.error in the live editor DOM.
 *                  3. When Quarto project bibliographies are resolved and applied,
 *                     the engine returns the formatted citation from web.bib,
 *                     and the live widget updates cleanly without .error.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import {
  CITEPROC_MAIN_DB,
  type CitationDatabase,
} from "@dzack/pandoc-editor/references/citation-database";
import { strict as assert } from "assert";
import path from "path";
import { parse as parseDirectory } from "source/app/service-providers/fsal/fsal-directory";
import { renderCitations } from "source/common/modules/markdown-editor/renderers/render-citations";
import {
  configField,
  configUpdateEffect,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";
import {
  getBibliographyForDescriptor,
  resolveProjectContextForDirectory,
} from "source/common/util/get-bibliography-for-descriptor";
import { __resetCitationRenderMemoForTests } from "source/common/util/rendered-citations";
import type { MDFileDescriptor } from "source/types/common/fsal";
import {
  installCitationProvider,
  renderCitationsWith,
  settleCitationWidgets,
} from "./citation-widget-test-helper";
import { CHICAGO_STYLE, CitationSettings, CitationsUnderTest } from "./citations-seam";

describe("Quarto editor citation resolution and startup race", function () {
  const ROOT = path.resolve("test", "fixtures", "quarto-book");
  const views: EditorView[] = [];
  let engine: CitationsUnderTest;
  let restoreCitationIpc: (() => void) | undefined;

  const chapterDescriptor: MDFileDescriptor = {
    path: path.join(ROOT, "foundations", "categories.md"),
    name: "categories.md",
    dir: path.join(ROOT, "foundations"),
    type: "file",
    ext: ".md",
    modtime: 1000,
    creationtime: 1000,
    size: 100,
    tags: [],
    links: [],
    fileLinks: [],
    citekeys: ["Stacks"],
    yamlTitle: undefined,
    aliases: [],
    firstHeading: null,
    firstSentence: null,
    frontmatter: null,
    bom: "",
    linefeed: "\n",
    wordCount: 10,
    charCount: 50,
    id: "test-id",
    references: {
      documentPath: path.join(ROOT, "foundations", "categories.md"),
      sourceHash: "test-hash",
      definitions: [],
      occurrences: [],
    },
  };

  before(async function () {
    engine = new CitationsUnderTest(
      new CitationSettings({ cslLibrary: "", cslStyle: CHICAGO_STYLE }),
    );
    const citeproc = engine.citations;
    await citeproc.boot();
    await citeproc.synchronizeDatabases([
      path.join(ROOT, "references.bib"),
      path.join(ROOT, "web.bib"),
    ]);

    renderCitationsWith((citations, composite, database) =>
      citeproc.getCitation(database, citations, composite),
    );
    restoreCitationIpc = installCitationProvider();
  });

  after(async function () {
    await engine.shutdown();
    restoreCitationIpc?.();
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function createEditor(doc: string, library: CitationDatabase): EditorView {
    const config = getDefaultConfig();
    config.metadata.library = library;
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [markdownParser(), configField.init(() => config), renderCitations],
    });
    const view = new EditorView({ state, parent: document.body });
    views.push(view);
    return view;
  }

  it("finds the bibliographies of the book above the folder of a nested chapter", async function () {
    const context = await resolveProjectContextForDirectory(chapterDescriptor.dir, parseDirectory);
    assert.equal(context?.rootPath, ROOT);
    assert.deepEqual(getBibliographyForDescriptor(chapterDescriptor, context.project), [
      path.join(ROOT, "references.bib"),
      path.join(ROOT, "web.bib"),
      CITEPROC_MAIN_DB,
    ]);
  });

  it("proves citation widget fails under CITEPROC_MAIN_DB but resolves under project bibliographies with the real citation engine", async function () {
    const expectedQuartoBibs = [
      path.join(ROOT, "references.bib"),
      path.join(ROOT, "web.bib"),
      CITEPROC_MAIN_DB,
    ];

    // Mount editor with fallback CITEPROC_MAIN_DB
    const view = createEditor("See [@Stacks] for details.", CITEPROC_MAIN_DB);

    await settleCitationWidgets(view.dom);
    const initialCitation = view.dom.querySelector(".citeproc-citation");
    assert.notStrictEqual(initialCitation, null, "citation widget must mount in editor DOM");
    assert.ok(
      initialCitation?.classList.contains("error"),
      "citation @Stacks must have .error class under CITEPROC_MAIN_DB",
    );

    // The bibliographies of the book arrive
    view.dispatch({
      effects: configUpdateEffect.of({
        ...view.state.field(configField),
        metadata: {
          path: chapterDescriptor.path,
          id: chapterDescriptor.id,
          library: expectedQuartoBibs,
        },
      }),
    });

    __resetCitationRenderMemoForTests();
    await settleCitationWidgets(view.dom);
    const updatedCitation = view.dom.querySelector(".citeproc-citation");
    assert.notStrictEqual(updatedCitation, null, "citation widget must exist after update");
    assert.ok(
      !updatedCitation?.classList.contains("error"),
      "citation @Stacks must NOT have .error class once Quarto bibliographies are applied",
    );
    assert.strictEqual(updatedCitation?.textContent, "(“The Stacks Project,” n.d.)");
  });
});
