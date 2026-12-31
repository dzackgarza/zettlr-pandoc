/**
 * The only CodeMirror lint bridge.
 *
 * External linters return editor-neutral source diagnostics. This adapter maps
 * those diagnostics and their generic actions onto CodeMirror's presentation
 * surface. No lint rule semantics belong here.
 *
 * A provider that rejects gave no result. CodeMirror writes the rejection
 * of a lint source to the console and keeps the diagnostics of the run
 * before, so the adapter turns a rejection into one error diagnostic that
 * carries the cause.
 */

import {
  type Action,
  type Diagnostic,
  forEachDiagnostic,
  linter,
  setDiagnosticsEffect,
} from "@codemirror/lint";
import {
  type EditorState,
  type Extension,
  StateEffect,
  type Text,
  type Transaction,
} from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import type {
  ExternalDiagnostic,
  ExternalDiagnosticAction,
  ExternalLinter,
  ExternalLintResult,
} from "@common/diagnostics/external-linter";
import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import { documentOf, type EditorDocument } from "../plugins/editor-document";

/**
 * A transaction with this effect makes each external linter run again on
 * the same text. The author asks for it after a lint that did not run.
 */
export const externalLintAgain = StateEffect.define<null>();

function asksForLint(update: ViewUpdate): boolean {
  return update.transactions.some((transaction) =>
    transaction.effects.some((effect) => effect.is(externalLintAgain)),
  );
}

export type ExternalLinterPresentationConfig = NonNullable<Parameters<typeof linter>[1]>;

export interface ExternalLinterAdapter<Context, Metadata = undefined> {
  provider: ExternalLinter<Context, Metadata>;
  context: (view: EditorView) => Context;
  config?: ExternalLinterPresentationConfig;
  onStart?: (document: EditorDocument) => void;
  onResult?: (document: EditorDocument, result: ExternalLintResult<Metadata>) => void;
  /** The provider rejected: the run gave no result. */
  onFailure?: (document: EditorDocument, cause: string) => void;
  onCommand?: (
    view: EditorView,
    action: Extract<ExternalDiagnosticAction, { kind: "command" }>,
  ) => void;
}

export interface ExternalLinterPlugin<Context, Metadata = undefined>
  extends ExternalLinterAdapter<Context, Metadata> {
  extensions?: readonly Extension[];
}

function actionToCodeMirror<Context, Metadata>(
  action: ExternalDiagnosticAction,
  adapter: ExternalLinterAdapter<Context, Metadata>,
): Action {
  if (action.kind === "replace") {
    return {
      name: action.name,
      markClass: action.markClass,
      apply(view, from, to) {
        view.dispatch({ changes: { from, to, insert: action.replacement } });
      },
    };
  }

  return {
    name: action.name,
    markClass: action.markClass,
    apply(view) {
      adapter.onCommand?.(view, action);
    },
  };
}

export function externalDiagnosticToCodeMirror<Context, Metadata>(
  diagnostic: ExternalDiagnostic,
  adapter: ExternalLinterAdapter<Context, Metadata>,
): Diagnostic {
  return {
    from: diagnostic.from,
    to: diagnostic.to,
    severity: diagnostic.severity,
    message: diagnostic.message,
    source: diagnostic.source,
    markClass: diagnostic.markClass,
    actions: diagnostic.actions?.map((action) => actionToCodeMirror(action, adapter)),
  };
}

/** The diagnostics of a state that cover the range of a lint tooltip. */
function diagnosticsOver(state: EditorState, from: number, to: number): Set<Diagnostic> {
  const found = new Set<Diagnostic>();
  forEachDiagnostic(state, (diagnostic, start, end) => {
    if (start <= from && end >= to) {
      found.add(diagnostic);
    }
  });
  return found;
}

/**
 * Whether a transaction sets the diagnostics again and leaves the ones of a
 * lint tooltip as they are: the tooltip between `from` and `to` shows the
 * same diagnostic objects before and after it.
 *
 * CodeMirror runs each linter of the editor in one run and sets the
 * diagnostics when the last one answers. It does not wait for a late one:
 * 200 ms after an answer it sets the diagnostics that it has, and sets them
 * again when the next linter answers (`batchResults` of @codemirror/lint).
 * The diagnostics of a linter that answered are the same objects in each of
 * these sets. A diagnostic of a new run is a new object.
 */
export function keepsDiagnosticsOf(transaction: Transaction, from: number, to: number): boolean {
  if (transaction.docChanged) {
    return false;
  }
  if (!transaction.effects.some((effect) => effect.is(setDiagnosticsEffect))) {
    return false;
  }
  const before = diagnosticsOver(transaction.startState, from, to);
  const after = diagnosticsOver(transaction.state, from, to);
  if (before.size === 0 || before.size !== after.size) {
    return false;
  }
  for (const diagnostic of before) {
    if (!after.has(diagnostic)) {
      return false;
    }
  }
  return true;
}

type HideLintTooltip = NonNullable<ExternalLinterPresentationConfig["hideOn"]>;

/**
 * When the tooltip of a lint mark goes away. CodeMirror hides it on each
 * transaction that sets diagnostics, also when the diagnostics of the
 * tooltip stay: a pointer that rests on a mark then lost its tooltip when a
 * late linter answered, and no tooltip came back before the pointer moved
 * (#229). A tooltip whose diagnostics stay (`keepsDiagnosticsOf`) stays,
 * with its actions: they find their diagnostic by its object. A linter that
 * asks for the tooltip to go away (`hideOn` of its configuration) is
 * obeyed; each other transaction has the behavior of CodeMirror.
 */
export function lintTooltipHideOn(ofLinter: HideLintTooltip | undefined): HideLintTooltip {
  return (transaction, from, to) => {
    if (ofLinter !== undefined) {
      const asked = ofLinter(transaction, from, to);
      if (asked !== null) {
        return asked;
      }
    }
    if (keepsDiagnosticsOf(transaction, from, to)) {
      return false;
    }
    return null;
  };
}

export function externalLinterExtension<Context, Metadata = undefined>(
  adapter: ExternalLinterAdapter<Context, Metadata>,
): Extension {
  const needsRefresh = adapter.config?.needsRefresh;
  // The text that each view had at its last run, with what ends the runs of
  // it. A pane that shows another document keeps the runs of the last one:
  // their results are those of a document that stays open.
  const runs = new WeakMap<EditorView, { doc: Text; ended: AbortController }>();
  const signalOf = (view: EditorView): AbortSignal => {
    const { doc } = view.state;
    let present = runs.get(view);
    if (present?.doc !== doc) {
      present = { doc, ended: new AbortController() };
      runs.set(view, present);
    }
    return present.ended.signal;
  };
  const endRuns = EditorView.updateListener.of(({ docChanged, startState, view }) => {
    const last = runs.get(view);
    if (docChanged && last?.doc === startState.doc) {
      last.ended.abort(new Error("The editor has another text."));
    }
  });
  const lint = linter(
    async (view) => {
      const document = documentOf(view);
      adapter.onStart?.(document);
      const signal = signalOf(view);
      const { doc } = view.state;
      const run = async (): Promise<ExternalLintResult<Metadata>> =>
        await adapter.provider.run({
          // A linter in a process that has the document does not read this.
          get text() {
            return doc.toString();
          },
          context: adapter.context(view),
          signal,
        });
      return await run().then(
        (result) => {
          adapter.onResult?.(document, result);
          return result.diagnostics.map((diagnostic) =>
            externalDiagnosticToCodeMirror(diagnostic, adapter),
          );
        },
        (failure: Error) => {
          if (signal.aborted) {
            return []; // CodeMirror drops the answer for a text that the view no longer has.
          }
          reportError(`The check ${adapter.provider.id} did not run`, failure);
          adapter.onFailure?.(document, failure.message);
          return [checkDidNotRun(view, adapter.provider.id, failure.message)];
        },
      );
    },
    {
      ...adapter.config,
      needsRefresh: (update) => asksForLint(update) || needsRefresh?.(update) === true,
      hideOn: lintTooltipHideOn(adapter.config?.hideOn),
    },
  );
  return [endRuns, lint];
}

/** The diagnostic of a run that gave no result, at the start of the document. */
function checkDidNotRun(view: EditorView, providerId: string, cause: string): Diagnostic {
  return {
    from: 0,
    to: Math.min(1, view.state.doc.length),
    severity: "error",
    message: trans("This check did not run: %s", cause),
    source: providerId,
  };
}

export function externalLinterPluginExtensions<Context, Metadata = undefined>(
  plugin: ExternalLinterPlugin<Context, Metadata>,
): Extension[] {
  const lint = externalLinterExtension(plugin);
  // A plugin without presentation extensions contributes only its linter.
  if (plugin.extensions === undefined) {
    return [lint];
  }
  return [...plugin.extensions, lint];
}
