/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The problems of a document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An ordinary paper has a remark about notation at most of
 *                  its formulas. These tests give an editor such a document
 *                  with one undefined reference, and look at what its author
 *                  sees: the counts, the panel, "Next problem" and the
 *                  tooltip of a mark (#287).
 *
 * END HEADER
 */

import assert from "node:assert/strict";
import { type Diagnostic, setDiagnostics } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { activateHover, EditorView } from "@codemirror/view";
import type { ExternalDiagnostic } from "@common/diagnostics/external-linter";
import { externalDiagnosticToCodeMirror } from "source/common/modules/markdown-editor/diagnostics/external-linter-adapter";
import {
  documentProblems,
  nextProblem,
  previousProblem,
  toggleProblemsPanel,
} from "source/common/modules/markdown-editor/diagnostics/problems-panel";
import {
  diagnosticCounts,
  diagnosticCountsField,
} from "source/common/modules/markdown-editor/statusbar/diagnostics";

const TEXT = Array.from({ length: 40 }, (_, index) => `Line ${index + 1} has $x$.`).join("\n");

const ADAPTER = {
  provider: { id: "test", run: async () => ({ diagnostics: [] }) },
  context: () => undefined,
};

describe("The problems of a document", function () {
  let view: EditorView;

  /** A finding of one word of a line. */
  function finding(
    line: number,
    severity: Diagnostic["severity"],
    message: string,
    actions: string[] = [],
  ): Diagnostic {
    const { from } = view.state.doc.line(line);
    const external: ExternalDiagnostic = {
      from,
      to: from + 4,
      severity,
      message,
      source: "flowmark",
      actions: actions.map((name) => ({ kind: "replace", name, replacement: name })),
    };
    return externalDiagnosticToCodeMirror(external, ADAPTER);
  }

  function find(...found: Diagnostic[]): void {
    view.dispatch(setDiagnostics(view.state, found));
  }

  const selectedLine = (): number => view.state.doc.lineAt(view.state.selection.main.from).number;
  const panel = (): HTMLElement | null => view.dom.querySelector(".cm-problems");
  const messages = (): string[] =>
    [...view.dom.querySelectorAll(".cm-problem-message")].map(({ textContent }) => textContent);
  const press = (key: string): void => {
    panel()
      ?.querySelector("ul")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  };

  beforeEach(function () {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: TEXT,
        extensions: [diagnosticCountsField, documentProblems()],
      }),
    });
  });

  afterEach(function () {
    view.destroy();
  });

  describe("with one undefined reference among many remarks", function () {
    beforeEach(function () {
      find(
        ...Array.from({ length: 30 }, (_, index) => finding(index + 1, "hint", "use a macro")),
        finding(5, "warning", "a second title", ["Remove"]),
        finding(20, "info", "an odd marker"),
        finding(35, "error", "undefined reference", ["@def:a", "@def:b"]),
      );
    });

    it("counts the problems and not the suggestions", function () {
      assert.deepEqual(diagnosticCounts(view.state), { error: 1, warning: 1, info: 1 });
    });

    it("lists the most severe problem first, and the suggestions on request", function () {
      toggleProblemsPanel(view);
      assert.deepEqual(messages(), ["undefined reference", "a second title", "an odd marker"]);
      const suggestions = panel()?.querySelector<HTMLButtonElement>("[aria-expanded]");
      assert.equal(suggestions?.textContent, "30 suggestions");
      suggestions?.click();
      assert.equal(messages().length, 33);
    });

    it("shows the actions of the chosen problem only, and goes to its place", function () {
      toggleProblemsPanel(view);
      const actions = (): string[] =>
        [...view.dom.querySelectorAll(".cm-problem-actions button")].map(
          ({ textContent }) => textContent,
        );
      assert.deepEqual(actions(), []);
      press("ArrowDown");
      assert.equal(selectedLine(), 35);
      assert.deepEqual(actions(), ["@def:a", "@def:b"]);
      view.dom.querySelectorAll<HTMLElement>(".cm-problem")[1].click();
      assert.equal(selectedLine(), 5);
      assert.deepEqual(actions(), ["Remove"]);
    });

    it("applies an action at the place where the edits moved the problem", function () {
      toggleProblemsPanel(view);
      press("ArrowDown");
      view.dispatch({ changes: { from: 0, insert: "New.\n" } });
      view.dom.querySelector<HTMLButtonElement>(".cm-problem-actions button")?.click();
      assert.equal(view.state.doc.line(36).text, "@def:a 35 has $x$.");
    });

    it("goes to the next problem in the order of the severity", function () {
      const stops = [1, 2, 3, 4].map(() => {
        nextProblem(view);
        return selectedLine();
      });
      assert.deepEqual(stops, [35, 5, 20, 35]);
      previousProblem(view);
      assert.equal(selectedLine(), 20);
      assert.ok(view.state.selection.main.empty, "the next letter must replace nothing");
    });

    it("starts with the problem that the author put the caret at", function () {
      view.dispatch({ selection: { anchor: view.state.doc.line(35).from } });
      nextProblem(view);
      assert.equal(selectedLine(), 35);
      nextProblem(view);
      assert.equal(selectedLine(), 5);
    });
  });

  it("goes past two problems of one place in one step", function () {
    find(finding(3, "error", "one"), finding(3, "warning", "two"), finding(4, "warning", "three"));
    nextProblem(view);
    nextProblem(view);
    assert.equal(selectedLine(), 4);
  });

  it("says when there is no problem, and closes with Escape", function () {
    toggleProblemsPanel(view);
    assert.match(panel()?.textContent ?? "", /No problems/);
    press("Escape");
    assert.equal(panel(), null);
    assert.equal(nextProblem(view), false, "there is no problem to go to");
  });

  it("keeps the list true when a linter answers while it is open", function () {
    toggleProblemsPanel(view);
    find(finding(2, "warning", "late"));
    assert.deepEqual(messages(), ["late"]);
  });

  it("shows the most severe message first in the tooltip of a mark", function () {
    find(finding(1, "hint", "use a macro", ["a"]), finding(1, "error", "undefined", ["b"]));
    activateHover(view, 1, 1);
    assert.deepEqual(
      [...document.querySelectorAll(".cm-tooltip-lint .cm-diagnosticText")].map(
        ({ textContent }) => textContent,
      ),
      ["undefined", "use a macro"],
    );
  });
});
