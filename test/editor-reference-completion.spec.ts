/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the completion after an `@`
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     After an `@`, the editor offers the works of the
 *                  bibliography and the labels of the workspace. The labels are
 *                  the answer of the language server's own completion.
 *
 * END HEADER
 */

// Installs process-wide test doubles; it must load before the modules that read them.
import "./provision-renderer-window-seams";
import { strict as assert } from "assert";
import "./provision-renderer-window-seams";
import { type Completion, CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import {
  type ReferenceDefinition,
  referenceFamilyDisplayName,
} from "@dzack/pandoc-editor/references/types";
import { readFileSync } from "fs";
import path from "path";
import {
  AUTOCOMPLETE_SOURCES,
  autocomplete,
} from "source/common/modules/markdown-editor/autocomplete";
import { completionSourceOf } from "source/common/modules/markdown-editor/autocomplete/completion-presentation";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";
import { AnsweredReferences } from "./document-references-seam";

/** The works of the bibliography. */
const WORKS: CSLItem[] = [
  {
    id: "Ols04",
    type: "article-journal",
    author: [{ family: "Olsson" }],
    title: "Semistable degenerations and period spaces for polarized K3 surfaces",
  },
  {
    id: "Kod63",
    type: "article-journal",
    author: [{ family: "Kodaira" }],
    title: 'On <i>compact</i> analytic surfaces: <span class="nocase">II</span>',
  },
  {
    id: "BHPV04",
    type: "book",
    author: [{ family: "Barth" }, { family: "Hulek" }, { family: "Peters" }],
    title: "Compact complex surfaces",
  },
];

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");
const ACTIVE_PATH = path.join(FIXTURE_ROOT, "ProjectA", "Draft.md");
const WORKSPACE = [
  path.join("ProjectA", "Theorems.md"),
  path.join("ProjectA", "Coble_Lattice_Table.md"),
  path.join("ProjectA", "Halphen_Surfaces.md"),
  "Standalone_Notes.md",
  path.join("ProjectB", "Other_Paper.md"),
].map((relativePath) => {
  const documentPath = path.join(FIXTURE_ROOT, relativePath);
  return extractReferences(documentPath, readFileSync(documentPath, "utf-8"));
});

function expectedDetail({ family, title }: ReferenceDefinition): string {
  const type = referenceFamilyDisplayName(family);
  return title === undefined ? type : `${type} — ${title}`;
}

describe("The completion after an @", function () {
  const views: EditorView[] = [];

  before(function () {
    documentCollaborationIpcDouble.setServiceResponder(async (channel) => {
      assert.equal(channel, "dictionary-provider");
      return { authored: [], language: [] };
    });
  });

  after(function () {
    documentCollaborationIpcDouble.reset();
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  /** An editor with the completion as the application installs it, the cursor at the end. */
  function createEditor(doc: string): EditorView {
    const view: EditorView = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [
          markdownParser(),
          configField,
          autocomplete,
          new AnsweredReferences(WORKSPACE, [], WORKS).requests(ACTIVE_PATH, () => view.state.doc),
        ],
      }),
      parent: document.body,
    });
    views.push(view);
    return view;
  }

  /** What the installed sources offer of one kind at the cursor, with the start of the text to replace. */
  async function offered(
    view: EditorView,
    kind: "Cite" | "Ref",
  ): Promise<{ from: number; options: Completion[] } | null> {
    const ctx = new CompletionContext(view.state, view.state.selection.main.head, false, view);
    for (const source of AUTOCOMPLETE_SOURCES) {
      const result = await source(ctx);
      const options = result?.options.filter((option) => completionSourceOf(option) === kind) ?? [];
      if (result !== null && options.length > 0) {
        return { from: result.from, options };
      }
    }
    return null;
  }

  async function choose(view: EditorView, kind: "Cite" | "Ref", label: string): Promise<void> {
    const surface = await offered(view, kind);
    const option = surface?.options.find((candidate) => candidate.label === label);
    assert.ok(typeof option?.apply === "function");
    option.apply(view, option, surface?.from ?? 0, view.state.selection.main.head);
  }

  const places: Array<{ name: string; before: string; citation: string }> = [
    { name: "at the start of a line", before: "@", citation: "[@Kod63]" },
    { name: "after a space", before: "See @", citation: "See [@Kod63]" },
    { name: "in brackets", before: "See [@", citation: "See [@Kod63" },
    { name: "with a suppressed author", before: "See [-@", citation: "See [-@Kod63" },
    { name: "in parentheses", before: "(@", citation: "([@Kod63]" },
    { name: "after a prefix in brackets", before: "[see @", citation: "[see @Kod63" },
  ];

  for (const { name, before, citation } of places) {
    it(`offers works and labels ${name}, also after the first letters`, async function () {
      for (const typed of ["", "k"]) {
        for (const kind of ["Cite", "Ref"] as const) {
          const surface = await offered(createEditor(before + typed), kind);
          assert.strictEqual(surface?.from, before.length, `${kind} after ${before}${typed}`);
        }
      }
      const cited = createEditor(`${before}k`);
      await choose(cited, "Cite", "Kod63");
      assert.strictEqual(cited.state.doc.toString(), citation);
      const referred = createEditor(`${before}def`);
      await choose(referred, "Ref", "def:lattice");
      // The author's brackets stay, and a label brings none of its own.
      assert.strictEqual(referred.state.doc.toString(), `${before}def:lattice`);
      assert.strictEqual(referred.state.selection.main.anchor, referred.state.doc.length);
    });
  }

  for (const doc of ["mail dzackgarza@gmail", "[[Some note @"]) {
    it(`offers no label in ${doc}`, async function () {
      assert.strictEqual(await offered(createEditor(doc), "Ref"), null);
    });
  }

  it("lists the works that the text cites most first", async function () {
    const surface = await offered(createEditor("We follow [@Kod63]. See @"), "Cite");
    // The list shows options with the same score in the order of their sort text.
    const shown = [...(surface?.options ?? [])].sort((a, b) =>
      (a.sortText ?? a.label).localeCompare(b.sortText ?? b.label),
    );
    assert.strictEqual(shown.length, 3);
    assert.strictEqual(shown[0].label, "Kod63");
  });

  it("shows the title of a work as print has it", async function () {
    const surface = await offered(createEditor("See @"), "Cite");
    const work = surface?.options.find(({ label }) => label === "Kod63");
    assert.ok(typeof work?.info === "function");
    const panel = work.info(work);
    assert.ok(panel instanceof HTMLElement);
    assert.match(panel.textContent ?? "", /On compact analytic surfaces: II$/u);
    assert.equal(panel.querySelector("i")?.textContent, "compact");
  });

  it("lists every label of the workspace with its type and title", async function () {
    const definitions = WORKSPACE.flatMap((snapshot) => snapshot.definitions);
    assert.ok(definitions.length >= 20, "the workspace has a representative set of labels");
    const surface = await offered(createEditor("See @"), "Ref");
    assert.deepStrictEqual(
      surface?.options.map(({ label, detail }) => [label, detail]),
      definitions.map((definition) => [definition.key, expectedDetail(definition)]),
    );
  });
});
