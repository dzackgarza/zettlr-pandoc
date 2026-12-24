/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Lint tooltip and a late linter
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The editor has more than one linter, and CodeMirror
 *                  sets the diagnostics of a run more than one time when a
 *                  linter is late: the ones that it has 200 ms after an
 *                  answer, and all of them when the last linter answered.
 *                  CodeMirror hides the tooltip of a lint mark on each such
 *                  transaction. These tests run the real lint plugin with a
 *                  linter that the test keeps waiting, and ask the rule of
 *                  the editor (`lintTooltipHideOn`) about each transaction
 *                  of the run: the tooltip of a diagnostic that stays is
 *                  kept, and the tooltip of a diagnostic of a new run goes
 *                  away (#229).
 *
 * END HEADER
 */

import assert from "node:assert/strict";
import { forceLinting, setDiagnosticsEffect } from "@codemirror/lint";
import { EditorState, type Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { ExternalDiagnostic, ExternalLinter } from "@common/diagnostics/external-linter";
import {
  externalLinterExtension,
  keepsDiagnosticsOf,
  lintTooltipHideOn,
} from "source/common/modules/markdown-editor/diagnostics/external-linter-adapter";

const DOCUMENT = "# Heading\n\nSome text here.\n";

/** A linter that answers at once with its diagnostics. */
function promptLinter(id: string, diagnostics: ExternalDiagnostic[]): ExternalLinter<undefined> {
  return { id, run: async () => ({ diagnostics }) };
}

/** A linter that answers when the test says so. */
function lateLinter(id: string): {
  linter: ExternalLinter<undefined>;
  answer: (diagnostics: ExternalDiagnostic[]) => void;
} {
  const waiting: Array<(diagnostics: ExternalDiagnostic[]) => void> = [];
  return {
    linter: {
      id,
      run: async () =>
        await new Promise((resolve) => {
          waiting.push((diagnostics) => resolve({ diagnostics }));
        }),
    },
    answer(diagnostics) {
      const next = waiting.shift();
      assert.ok(next !== undefined, `the linter ${id} was asked`);
      next(diagnostics);
    },
  };
}

const DID_NOT_RUN: ExternalDiagnostic = {
  from: 0,
  to: 1,
  severity: "error",
  message: "This check did not run",
  source: "prompt",
};

describe("The tooltip of a lint mark and a late linter", function () {
  let view: EditorView;
  let published: Transaction[];
  let late: ReturnType<typeof lateLinter>;

  /** Waits until the run has set its diagnostics this many times. */
  async function publishes(count: number): Promise<void> {
    const deadline = Date.now() + 5_000;
    while (published.length < count) {
      assert.ok(Date.now() < deadline, `the diagnostics were set ${published.length} times`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  beforeEach(function () {
    published = [];
    late = lateLinter("late");
    const parent = document.createElement("div");
    document.body.append(parent);
    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: DOCUMENT,
        extensions: [
          externalLinterExtension({
            provider: promptLinter("prompt", [DID_NOT_RUN]),
            context: () => undefined,
          }),
          externalLinterExtension({ provider: late.linter, context: () => undefined }),
          EditorView.updateListener.of((update) => {
            for (const transaction of update.transactions) {
              if (transaction.effects.some((effect) => effect.is(setDiagnosticsEffect))) {
                published.push(transaction);
              }
            }
          }),
        ],
      }),
    });
  });

  afterEach(function () {
    view.destroy();
  });

  it("keeps the tooltip of a diagnostic when the late linter of the same run answers", async function () {
    forceLinting(view);
    // The late linter did not answer: CodeMirror sets what it has.
    await publishes(1);
    late.answer([
      { from: 11, to: 15, severity: "warning", message: "A late finding", source: "late" },
    ]);
    await publishes(2);

    const hideOn = lintTooltipHideOn(undefined);
    assert.equal(
      keepsDiagnosticsOf(published[1], 0, 1),
      true,
      "the diagnostic of the prompt linter is the same object in both sets",
    );
    assert.equal(hideOn(published[1], 0, 1), false, "its tooltip stays");
  });

  it("lets the tooltip go away when the late linter gives a diagnostic for its range", async function () {
    forceLinting(view);
    await publishes(1);
    late.answer([{ from: 0, to: 1, severity: "warning", message: "Also here", source: "late" }]);
    await publishes(2);

    assert.equal(
      lintTooltipHideOn(undefined)(published[1], 0, 1),
      null,
      "the tooltip does not show each diagnostic of its range, so CodeMirror decides",
    );
  });

  it("lets the tooltip go away when a new run sets its diagnostics", async function () {
    forceLinting(view);
    await publishes(1);
    late.answer([]);
    await publishes(2);
    // A change of the document starts a new run; its diagnostics are new objects.
    view.dispatch({ changes: { from: view.state.doc.length, insert: "More.\n" } });
    forceLinting(view);
    await publishes(3);

    assert.equal(keepsDiagnosticsOf(published[2], 0, 1), false, "the diagnostic is a new object");
    assert.equal(lintTooltipHideOn(undefined)(published[2], 0, 1), null, "CodeMirror decides");
  });

  it("obeys a linter that asks for the tooltip to go away", async function () {
    forceLinting(view);
    await publishes(1);
    late.answer([]);
    await publishes(2);

    assert.equal(
      lintTooltipHideOn(() => true)(published[1], 0, 1),
      true,
      "the rule of the linter comes first",
    );
  });
});
