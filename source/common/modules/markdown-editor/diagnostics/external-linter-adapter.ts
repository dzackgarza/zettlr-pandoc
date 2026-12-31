/**
 * The only CodeMirror lint bridge.
 *
 * External linters return editor-neutral source diagnostics. This adapter maps
 * those diagnostics and their generic actions onto CodeMirror's presentation
 * surface. No lint rule semantics belong here.
 *
 * Each provider has its own runs, its own delay and its own diagnostics in the
 * editor, as each `DiagnosticCollection` of Visual Studio Code has. An answer
 * of one provider replaces the diagnostics of that provider only. CodeMirror's
 * own runner (`linter` with a source) has one run and one delay for all
 * sources, and an answer of a run replaces the diagnostics of each source, also
 * of one that did not answer yet. So this adapter uses the diagnostics,
 * the marks and the tooltips of CodeMirror, and not its runner.
 *
 * A provider that rejects gave no result. The adapter turns the rejection into
 * one error diagnostic that carries the cause.
 */

import {
  type Action,
  type Diagnostic,
  forEachDiagnostic,
  linter,
  setDiagnostics,
  setDiagnosticsEffect,
} from "@codemirror/lint";
import {
  type EditorState,
  type Extension,
  Facet,
  StateEffect,
  type Transaction,
} from "@codemirror/state";
import { type EditorView, type PluginValue, ViewPlugin, type ViewUpdate } from "@codemirror/view";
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
        // "Next problem" selects the text of the finding. A correction that
        // stayed selected would be overwritten by the next letter.
        const selected = view.state.selection.main;
        const corrected = selected.from < to && selected.to > from;
        view.dispatch({
          changes: { from, to, insert: action.replacement },
          selection: corrected ? { anchor: from + action.replacement.length } : undefined,
        });
        view.focus();
      },
    };
  }

  return {
    name: action.name,
    markClass: action.markClass,
    apply(view) {
      adapter.onCommand?.(view, action);
      view.focus();
    },
  };
}

/**
 * The message of a diagnostic with actions, which the author can choose. A
 * tooltip with more than one message shows the actions of the chosen one
 * (`problems-panel.ts`).
 */
function choosableMessage(message: string): HTMLElement {
  const dom = document.createElement("span");
  dom.className = "cm-problem-choose";
  dom.tabIndex = 0;
  dom.textContent = message;
  return dom;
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
    renderMessage: diagnostic.actions?.length
      ? () => choosableMessage(diagnostic.message)
      : undefined,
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
 * An answer of one linter sets the diagnostics of all linters again. The
 * diagnostics of the others stay the same objects (`currentDiagnostics`). A
 * diagnostic of a new run is a new object.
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

/** A diagnostic in the editor, with the linter that found it. */
interface OwnedDiagnostic extends Diagnostic {
  linter?: string;
}

/**
 * The diagnostics of a state, each at the place where the edits since its run
 * moved it. A diagnostic that did not move is the same object.
 */
export function currentDiagnostics(state: EditorState): Diagnostic[] {
  const found: Diagnostic[] = [];
  forEachDiagnostic(state, (diagnostic, from, to) => {
    found.push(
      diagnostic.from === from && diagnostic.to === to ? diagnostic : { ...diagnostic, from, to },
    );
  });
  return found;
}

/** The pause after an edit before a linter runs, if the linter names none. */
const DEFAULT_DELAY = 750;

interface InstalledLinter {
  id: string;
  runs: ViewPlugin<LinterRuns>;
}

/** The linters of an editor. */
const installedLinters = Facet.define<InstalledLinter>();

/**
 * Runs one linter: when the editor shows the document, and after a pause in the
 * edits. Only the answer of the last run for the shown text counts.
 */
class LinterRuns implements PluginValue {
  private timer: number | undefined;
  private lastRun = 0;

  constructor(
    private readonly view: EditorView,
    private readonly id: string,
    private readonly delay: number,
    private readonly lint: (view: EditorView) => Promise<Diagnostic[]>,
    private readonly needsRefresh: (update: ViewUpdate) => boolean,
  ) {
    this.schedule();
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || this.needsRefresh(update)) {
      this.schedule();
    }
  }

  destroy(): void {
    window.clearTimeout(this.timer);
    this.lastRun = -1;
  }

  /** Runs the linter now if a run waits. */
  runPending(): void {
    if (this.timer !== undefined) {
      this.run();
    }
  }

  private schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.run();
    }, this.delay);
  }

  private run(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    const run = ++this.lastRun;
    const { doc } = this.view.state;
    this.lint(this.view)
      .then((diagnostics) => {
        if (run === this.lastRun && this.view.state.doc === doc) {
          this.publish(diagnostics);
        }
      })
      .catch((err: unknown) => {
        reportError(`The diagnostics of ${this.id} cannot be shown`, err);
      });
  }

  /** Replaces the diagnostics of this linter and keeps those of the others. */
  private publish(diagnostics: Diagnostic[]): void {
    const { state } = this.view;
    const others = new Set(state.facet(installedLinters).map((linter) => linter.id));
    others.delete(this.id);
    const kept = currentDiagnostics(state).filter(({ linter }: OwnedDiagnostic) => {
      return linter !== undefined && others.has(linter);
    });
    const own = diagnostics.map(
      (diagnostic): OwnedDiagnostic => ({
        ...diagnostic,
        linter: this.id,
      }),
    );
    this.view.dispatch(setDiagnostics(state, [...kept, ...own]));
  }
}

/** Runs each linter of a view now that waits for a pause in the edits. */
export function lintNow(view: EditorView): void {
  for (const { runs } of view.state.facet(installedLinters)) {
    view.plugin(runs)?.runPending();
  }
}

export function externalLinterExtension<Context, Metadata = undefined>(
  adapter: ExternalLinterAdapter<Context, Metadata>,
): Extension {
  const { delay = DEFAULT_DELAY, needsRefresh, ...presentation } = adapter.config ?? {};
  const lint = async (view: EditorView): Promise<Diagnostic[]> => {
    const document = documentOf(view);
    adapter.onStart?.(document);
    const { doc } = view.state;
    const run = async (): Promise<ExternalLintResult<Metadata>> =>
      await adapter.provider.run({
        // A linter in a process that has the document does not read this.
        get text() {
          return doc.toString();
        },
        context: adapter.context(view),
      });
    return await run().then(
      (result) => {
        adapter.onResult?.(document, result);
        return result.diagnostics.map((diagnostic) =>
          externalDiagnosticToCodeMirror(diagnostic, adapter),
        );
      },
      (failure: Error) => {
        reportError(`The check ${adapter.provider.id} did not run`, failure);
        adapter.onFailure?.(document, failure.message);
        return [checkDidNotRun(view, adapter.provider.id, failure.message)];
      },
    );
  };
  const { id } = adapter.provider;
  const runs = ViewPlugin.define(
    (view) =>
      new LinterRuns(
        view,
        id,
        delay,
        lint,
        (update) => asksForLint(update) || needsRefresh?.(update) === true,
      ),
  );
  return [
    installedLinters.of({ id, runs }),
    runs,
    linter(null, { ...presentation, hideOn: lintTooltipHideOn(presentation.hideOn) }),
  ];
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
