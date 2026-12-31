/**
 * Generic external-linter to CodeMirror diagnostic mapping, and the editor
 * of a linter that rejects: a real `EditorView` with the real lint extension.
 */

import { type Diagnostic, forEachDiagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { strict as assert } from "assert";
import {
  type ExternalLinterAdapter,
  externalDiagnosticToCodeMirror,
  externalLintAgain,
  externalLinterExtension,
  lintNow,
} from "source/common/modules/markdown-editor/diagnostics/external-linter-adapter";

const adapter: ExternalLinterAdapter<undefined> = {
  provider: {
    id: "test",
    run: () => ({ diagnostics: [] }),
  },
  context: () => undefined,
};

describe("external linter adapter diagnostic mapping", function () {
  it("preserves source offsets and source labels exactly", function () {
    const diagnostic = externalDiagnosticToCodeMirror(
      {
        from: 7,
        to: 12,
        severity: "warning",
        message: "heading level jump",
        source: "Markdown (heading/increment)",
      },
      adapter,
    );

    assert.equal(diagnostic.from, 7);
    assert.equal(diagnostic.to, 12);
    assert.equal(diagnostic.source, "Markdown (heading/increment)");
  });

  it("maps generic replacement actions without provider-specific editor logic", function () {
    const diagnostic = externalDiagnosticToCodeMirror(
      {
        from: 0,
        to: 3,
        severity: "error",
        message: "replace this",
        actions: [
          {
            kind: "replace",
            name: "fixed",
            replacement: "fixed",
          },
        ],
      },
      adapter,
    );

    assert.equal(diagnostic.actions?.length, 1);
    assert.equal(diagnostic.actions?.[0].name, "fixed");
  });

  it("puts the caret behind a corrected text that was selected, so the next letter keeps it", function () {
    const diagnostic = externalDiagnosticToCodeMirror(
      {
        from: 2,
        to: 5,
        severity: "error",
        message: "replace this",
        actions: [{ kind: "replace", name: "right", replacement: "right" }],
      },
      adapter,
    );
    for (const [selection, after] of [
      [
        { anchor: 2, head: 5 },
        { from: 7, to: 7 },
      ],
      [
        { anchor: 0, head: 1 },
        { from: 0, to: 1 },
      ],
    ] as const) {
      const view = new EditorView({ state: EditorState.create({ doc: "a bad word", selection }) });
      diagnostic.actions?.[0].apply(view, 2, 5);
      assert.equal(view.state.doc.toString(), "a right word");
      const { from, to } = view.state.selection.main;
      assert.deepEqual({ from, to }, after);
      view.destroy();
    }
  });
});

describe("an external linter that rejects", function () {
  const CAUSE = "the results of the lint cannot be written";
  const TEXT = "Residue ???\n";
  let view: EditorView;

  afterEach(function () {
    view.destroy();
  });

  function diagnosticsOf(state: EditorState): Diagnostic[] {
    const found: Diagnostic[] = [];
    forEachDiagnostic(state, (diagnostic) => found.push(diagnostic));
    return found;
  }

  /** Runs the pending lint of the view and gives the diagnostics it set. */
  async function lint(): Promise<Diagnostic[]> {
    const before = view.state;
    lintNow(view);
    const deadline = Date.now() + 5_000;
    while (view.state === before) {
      assert.ok(Date.now() < deadline, "the lint set no diagnostics");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return diagnosticsOf(view.state);
  }

  it("marks the document with one error that carries the cause", async function () {
    const reported: string[] = [];
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: TEXT,
        extensions: externalLinterExtension({
          provider: { id: "refusing", run: async () => await Promise.reject(new Error(CAUSE)) },
          context: () => undefined,
          onFailure: (_view, cause) => reported.push(cause),
        }),
      }),
    });

    const diagnostics = await lint();
    assert.equal(diagnostics.length, 1, "one diagnostic stands for the run");
    assert.equal(diagnostics[0].severity, "error");
    assert.equal(diagnostics[0].source, "refusing", "the diagnostic names the check");
    assert.deepEqual([diagnostics[0].from, diagnostics[0].to], [0, 1]);
    assert.ok(diagnostics[0].message.includes(CAUSE), "the author reads the cause");
    assert.deepEqual(reported, [CAUSE], "the plugin of the check gets the cause");
  });

  it("marks an empty document", async function () {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: "",
        extensions: externalLinterExtension({
          provider: { id: "refusing", run: async () => await Promise.reject(new Error(CAUSE)) },
          context: () => undefined,
        }),
      }),
    });

    const diagnostics = await lint();
    assert.deepEqual(
      diagnostics.map((diagnostic) => [diagnostic.from, diagnostic.to, diagnostic.severity]),
      [[0, 0, "error"]],
    );
  });

  it("runs the check again on the same text when the author asks", async function () {
    const texts: string[] = [];
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: TEXT,
        extensions: externalLinterExtension({
          provider: {
            id: "recovering",
            // The first run is refused; each later run finds the residue.
            run: async ({ text }) => {
              texts.push(text);
              if (texts.length === 1) {
                return await Promise.reject(new Error(CAUSE));
              }
              return {
                diagnostics: [{ from: 8, to: 11, severity: "warning", message: "residue" }],
              };
            },
          },
          context: () => undefined,
        }),
      }),
    });

    const refused = await lint();
    assert.equal(refused[0].severity, "error");

    view.dispatch({ effects: externalLintAgain.of(null) });
    const linted = await lint();
    assert.deepEqual(texts, [TEXT, TEXT], "the second run reads the same text");
    assert.deepEqual(
      linted.map((diagnostic) => [diagnostic.from, diagnostic.to, diagnostic.severity]),
      [[8, 11, "warning"]],
      "the result of the second run replaces the error",
    );
  });
});

describe("two external linters of one editor", function () {
  let view: EditorView;

  afterEach(function () {
    view.destroy();
  });

  it("keeps the marks of a slow check while the fast one answers for the new text", async function () {
    let slowRuns = 0;
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: "Residue ???\n",
        extensions: [
          externalLinterExtension({
            provider: {
              id: "fast",
              run: async ({ text }) => ({
                diagnostics: [{ from: 0, to: 1, severity: "info", message: text }],
              }),
            },
            context: () => undefined,
          }),
          externalLinterExtension({
            provider: {
              id: "slow",
              run: async () => {
                slowRuns++;
                // The first run answers, the second one never does.
                return await (slowRuns === 1
                  ? Promise.resolve({
                      diagnostics: [
                        { from: 8, to: 11, severity: "warning" as const, message: "residue" },
                      ],
                    })
                  : new Promise<never>(() => {}));
              },
            },
            context: () => undefined,
          }),
        ],
      }),
    });
    const shown = (): Array<[string, number, number]> => {
      const found: Array<[string, number, number]> = [];
      forEachDiagnostic(view.state, ({ message }, from, to) => found.push([message, from, to]));
      return found;
    };
    const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

    lintNow(view);
    await settled();
    assert.deepEqual(shown(), [
      ["Residue ???\n", 0, 1],
      ["residue", 8, 11],
    ]);

    view.dispatch({ changes: { from: 7, insert: "s" } });
    lintNow(view);
    await settled();
    assert.equal(slowRuns, 2, "the slow check runs for the new text");
    assert.deepEqual(shown(), [
      ["Residues ???\n", 0, 1],
      ["residue", 9, 12],
    ]);
  });
});
