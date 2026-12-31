/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Project-status completion specs (issue #1 Phase 7)
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A label of a document outside the Project of the text stays
 *                  in the completion list, and the Project decides what its
 *                  insertion does: nothing for a label of another Project, the
 *                  label and the file in the list of the Project for a file
 *                  that the Project leaves out, else the label.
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
import { type CompletionInsertionAffordance } from "@dzack/pandoc-editor/references/project-reference-status";
import type { AppendAndContinuePlan } from "@dzack/pandoc-editor/references/types";
import { readFileSync } from "fs";
import path from "path";
import { citing } from "source/common/modules/markdown-editor/autocomplete/citing";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { dismissAllNotifications, notificationEntries } from "source/common/util/show-toast";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";
import { AnsweredReferences } from "./document-references-seam";

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");
const PROJECT_A = path.join(FIXTURE_ROOT, "ProjectA");
const THEOREMS = path.join(PROJECT_A, "Theorems.md");
const COBLE = path.join(PROJECT_A, "Coble_Lattice_Table.md");
const OTHER_PAPER = path.join(FIXTURE_ROOT, "ProjectB", "Other_Paper.md");
const STANDALONE = path.join(FIXTURE_ROOT, "Standalone_Notes.md");

const COBLE_APPEND_PLAN: AppendAndContinuePlan = {
  rootPath: PROJECT_A,
  appendFiles: ["Coble_Lattice_Table.md"],
};

/** The text is in a file of Project A, which lists that file and the theorems only. */
const ACTIVE_PATH = path.join(PROJECT_A, "Halphen_Surfaces.md");
const workspace = new AnsweredReferences(
  [THEOREMS, COBLE, OTHER_PAPER, STANDALONE].map((documentPath) =>
    extractReferences(documentPath, readFileSync(documentPath, "utf-8")),
  ),
  [
    { rootPath: PROJECT_A, files: ["Theorems.md", "Halphen_Surfaces.md"] },
    { rootPath: path.join(FIXTURE_ROOT, "ProjectB"), files: ["Other_Paper.md"] },
  ],
);

/** Reads the typed affordance a Phase-7 label option must expose. */
function affordanceOf(option: Completion): CompletionInsertionAffordance | undefined {
  return (option as { referenceAffordance?: CompletionInsertionAffordance }).referenceAffordance;
}

describe("Project-status completion gating (issue #1 Phase 7)", function () {
  const views: EditorView[] = [];

  /** Every renderer->main request recorded at the window.ipc preload seam. */
  interface RecordedInvoke {
    channel: string;
    message: { command: string; payload?: unknown };
  }
  const recordedInvokes: RecordedInvoke[] = [];
  const windowWithIpc = window as Omit<typeof window, "ipc"> & {
    ipc?: {
      invoke: (channel: string, message: RecordedInvoke["message"]) => Promise<unknown>;
      send: (channel: string, nonce?: unknown) => void;
    };
  };
  let previousIpc: typeof windowWithIpc.ipc;
  /** The rejection of the main process for `update-project-properties`. */
  let updateRefusal: Error | undefined;

  before(function () {
    // window.ipc is the production preload bridge, present in every renderer
    // window. The harness
    // provisions the same seam; get-descriptor answers with the REAL
    // ProjectA settings shape so the append continuation runs against the
    // exact dir-settings surface production consumes.
    previousIpc = windowWithIpc.ipc;
    documentCollaborationIpcDouble.setServiceResponder(async (channel, message) => {
      recordedInvokes.push({ channel, message });
      return {
        // The production surface answers with a DirDescriptor; the append
        // continuation narrows on the type tag before reading settings.
        type: "directory",
        path: PROJECT_A,
        settings: {
          project: {
            title: "Project A",
            profiles: [],
            filters: [],
            cslStyle: "",
            templates: { tex: "", html: "" },
            files: ["Theorems.md", "Halphen_Surfaces.md"],
          },
        },
      };
    });
    windowWithIpc.ipc = {
      send: documentCollaborationIpcDouble.send,
      invoke: async (channel, message) => {
        recordedInvokes.push({ channel, message });
        if (message.command === "update-project-properties" && updateRefusal !== undefined) {
          throw updateRefusal;
        }
        return undefined;
      },
    };
  });

  after(function () {
    windowWithIpc.ipc = previousIpc;
    documentCollaborationIpcDouble.reset();
  });

  beforeEach(function () {
    recordedInvokes.splice(0);
    updateRefusal = undefined;
    dismissAllNotifications();
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function createEditor(doc: string): EditorView {
    const view: EditorView = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [
          markdownParser(),
          configField,
          workspace.requests(ACTIVE_PATH, () => view.state.doc),
        ],
      }),
      parent: document.body,
    });
    views.push(view);
    return view;
  }

  /** The one option for `key` at the cursor. */
  async function optionFor(
    view: EditorView,
    key: string,
  ): Promise<{ surface: { from: number }; option: Completion }> {
    const pos = view.state.selection.main.head;
    const ctx = new CompletionContext(view.state, pos, false, view);
    const from = citing.applies(ctx);
    assert.ok(from !== false, "the labels are offered after an @");
    const options = (await citing.entries(ctx, view.state.sliceDoc(from, pos))) ?? [];
    const matches = options.filter((option) => option.label === key);
    assert.strictEqual(matches.length, 1, `exactly one label option for ${key}`);
    return { surface: { from }, option: matches[0] };
  }

  /** Lets the fire-and-forget append continuation drain (two awaits). */
  async function waitForAppend(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  /** Applies one option through its own apply handler. */
  function applyOption(view: EditorView, surface: { from: number }, option: Completion): void {
    assert.strictEqual(
      typeof option.apply,
      "function",
      "label options apply through their handler",
    );
    const apply = option.apply as (
      view: EditorView,
      completion: Completion,
      from: number,
      to: number,
    ) => void;
    apply(view, option, surface.from, view.state.selection.main.head);
  }

  it("lists the labels of the document before those of its Project, and other Projects last", async function () {
    const view = createEditor("See @");
    const ctx = new CompletionContext(view.state, view.state.doc.length, false, view);
    const inOrder = ((await citing.entries(ctx, "")) ?? [])
      .filter((option) => affordanceOf(option) !== undefined)
      .map(({ sortText = "", label }) => ({ sortText, label }))
      .sort((a, b) => (a.sortText < b.sortText ? -1 : 1))
      .map(({ label }) => label);
    const own = extractReferences(ACTIVE_PATH, readFileSync(ACTIVE_PATH, "utf-8"));
    assert.deepStrictEqual(
      inOrder.slice(0, own.definitions.length),
      own.definitions.map(({ key }) => key).sort(),
    );
    assert.ok(inOrder.indexOf("def:lattice") > inOrder.indexOf("lem:kodaira:embedding"));
  });

  it("disables insertion for another-Project entries while keeping them listed", async function () {
    // def:lattice is defined only in ProjectB/Other_Paper.md.
    const view = createEditor("See @def");
    const { surface, option } = await optionFor(view, "def:lattice");

    assert.deepStrictEqual(affordanceOf(option), { kind: "disabled-another-project" });

    applyOption(view, surface, option);
    // Disabled for insertion: the authored document is untouched.
    assert.strictEqual(view.state.doc.toString(), "See @def");
  });

  it("inserts omitted entries and carries their append-and-continue plan", async function () {
    // tbl:coble-lattices is defined in the omitted Coble_Lattice_Table.md.
    const view = createEditor("See @tbl");
    const { surface, option } = await optionFor(view, "tbl:coble-lattices");

    assert.deepStrictEqual(affordanceOf(option), {
      kind: "insert-with-append",
      plan: COBLE_APPEND_PLAN,
    });

    applyOption(view, surface, option);
    // Append-and-continue CONTINUES: the insertion itself is the unchanged
    // bare-key insertion.
    assert.strictEqual(view.state.doc.toString(), "See @tbl:coble-lattices");

    // … and the mechanical append actually runs through the EXISTING
    // dir-settings surface (review B8/B9): the plan's root descriptor is
    // fetched and 'update-project-properties' receives the settings with
    // the omitted file appended — no new ipc channel, no dialog.
    await waitForAppend();
    {
      assert.deepStrictEqual(
        recordedInvokes.map((entry) => [entry.channel, entry.message.command]),
        [
          ["workspace-index", "get-descriptor"],
          ["application", "update-project-properties"],
        ],
      );
      const update = recordedInvokes[1].message.payload as {
        path: string;
        properties: { files: string[] };
      };
      assert.strictEqual(update.path, PROJECT_A);
      assert.deepStrictEqual(
        update.properties.files,
        ["Theorems.md", "Halphen_Surfaces.md", "Coble_Lattice_Table.md"],
        "the append plan must extend ProjectSettings.files with exactly the omitted target",
      );
    }
  });

  it("shows no message of its own when the main process refuses the append", async function () {
    // The dispatcher of the main process shows the failure of a command in
    // the window that started it. A message of the completion would be a
    // second one, and a message of success would be false.
    updateRefusal = new Error("Could not write the settings of ProjectA: permission denied.");
    const view = createEditor("See @tbl");
    const { surface, option } = await optionFor(view, "tbl:coble-lattices");

    applyOption(view, surface, option);
    await waitForAppend();

    assert.strictEqual(view.state.doc.toString(), "See @tbl:coble-lattices");
    assert.deepStrictEqual(
      recordedInvokes.map((entry) => [entry.channel, entry.message.command]),
      [
        ["workspace-index", "get-descriptor"],
        ["application", "update-project-properties"],
        ["log-provider", "record-error"],
      ],
      "the completion logs the refusal",
    );
    assert.deepStrictEqual(
      notificationEntries().map((entry) => entry.message),
      [],
      "the completion shows no message beside the one of the dispatcher",
    );
  });

  it("inserts standalone entries with the export-unit warning affordance", async function () {
    // rmk:standalone-note is defined in Standalone_Notes.md.
    const view = createEditor("See @rmk");
    const { surface, option } = await optionFor(view, "rmk:standalone-note");

    assert.deepStrictEqual(affordanceOf(option), { kind: "insert-with-export-warning" });

    applyOption(view, surface, option);
    assert.strictEqual(view.state.doc.toString(), "See @rmk:standalone-note");
  });

  it("marks in-active-Project entries with the plain insert affordance", async function () {
    // prop:fibration-count is defined in the listed Theorems.md.
    const view = createEditor("See @prop");
    const { surface, option } = await optionFor(view, "prop:fibration-count");

    assert.deepStrictEqual(affordanceOf(option), { kind: "insert" });

    applyOption(view, surface, option);
    assert.strictEqual(view.state.doc.toString(), "See @prop:fibration-count");
  });
});
