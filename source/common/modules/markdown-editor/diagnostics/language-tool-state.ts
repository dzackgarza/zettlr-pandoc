/**
 * LanguageTool editor state and adapter hooks.
 *
 * The workspace service checks the text. This module keeps the state that the
 * status bar shows and does what the actions of the findings ask for.
 */

import { type Diagnostic } from "@codemirror/lint";
import { StateEffect, StateField } from "@codemirror/state";
import { closeHoverTooltips, EditorView } from "@codemirror/view";
import type {
  ExternalDiagnosticAction,
  ExternalLintResult,
} from "@common/diagnostics/external-linter";
import type {
  LanguageToolDiagnosticContext,
  LanguageToolDiagnosticMetadata,
} from "@common/diagnostics/providers/language-tool";
import { reportError } from "@common/util/error-reporting";
import type { LanguageToolIgnoredRuleEntry } from "@providers/config/get-config-template";
import extractYamlFrontmatter from "source/common/util/extract-yaml-frontmatter";
import type { EditorDocument } from "../plugins/editor-document";
import { languageDocument } from "../plugins/language-document";
import { configField } from "../util/configuration";
import type { ExternalLinterPresentationConfig } from "./external-linter-adapter";

const ipcRenderer = window.ipc;

export function extractLTSpellcheckSuggestionsFrom(diag: Diagnostic): string[] | null {
  if (!isLanguageToolMisspelling(diag) || diag.actions === undefined) {
    return null;
  }
  return diag.actions
    .filter((action) => action.markClass === "cm-ltSuggestAction")
    .map((action) => action.name);
}

export function isLanguageToolMisspelling(diag: Diagnostic): boolean {
  return diag.source === "language-tool(misspelling)";
}

export interface LanguageToolStateField {
  running: boolean;
  lastDetectedLanguage: string;
  supportedLanguages: string[];
  overrideLanguage: "auto" | string;
  lastError: string | undefined;
}

export const updateLTState = StateEffect.define<Partial<LanguageToolStateField>>();

export const languageToolState = StateField.define<LanguageToolStateField>({
  create: (state) => {
    let overrideLanguage = "auto";
    const { frontmatter } = extractYamlFrontmatter(state.sliceDoc());
    if (
      typeof frontmatter?.lang === "string" &&
      /^[a-z]{2,3}(-[A-Z]{2,})?/.test(frontmatter.lang)
    ) {
      overrideLanguage = frontmatter.lang;
    }
    return {
      running: false,
      lastDetectedLanguage: "auto",
      lastError: undefined,
      overrideLanguage,
      supportedLanguages: [],
    };
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (!effect.is(updateLTState)) {
        continue;
      }
      value.running = effect.value.running ?? value.running;
      value.lastDetectedLanguage = effect.value.lastDetectedLanguage ?? value.lastDetectedLanguage;
      value.lastError = effect.value.lastError;
      value.supportedLanguages = effect.value.supportedLanguages ?? value.supportedLanguages;
      value.overrideLanguage = effect.value.overrideLanguage ?? value.overrideLanguage;
    }
    return value;
  },
});

export const languageToolLintConfig: ExternalLinterPresentationConfig = {
  delay: 2000,
  needsRefresh: ({ transactions }) =>
    transactions.some(({ effects }) =>
      effects.some(
        (effect) => effect.is(updateLTState) && effect.value.overrideLanguage !== undefined,
      ),
    ),
};

export function languageToolContext({ state }: EditorView): LanguageToolDiagnosticContext {
  return {
    document: state.facet(languageDocument)(),
    language: state.field(languageToolState).overrideLanguage,
  };
}

export function languageToolRunStarted(document: EditorDocument): void {
  if (document.state.field(configField).lintLanguageTool) {
    document.dispatch({ effects: updateLTState.of({ running: true, lastError: undefined }) });
  }
}

export function languageToolRunFinished(
  document: EditorDocument,
  result: ExternalLintResult<LanguageToolDiagnosticMetadata>,
): void {
  const metadata = result.metadata;
  document.dispatch({
    effects: updateLTState.of({
      running: false,
      lastError: metadata?.lastError,
      lastDetectedLanguage: metadata?.lastDetectedLanguage,
      supportedLanguages: metadata?.supportedLanguages,
    }),
  });
}

export function languageToolCommand(
  view: EditorView,
  action: Extract<ExternalDiagnosticAction, { kind: "command" }>,
): void {
  if (action.command !== "language-tool:disable-rule") {
    return;
  }
  // The check runs again when the configuration has the rule.
  ipcRenderer
    .invoke("application", {
      command: "add-language-tool-ignore-rule",
      payload: action.payload as LanguageToolIgnoredRuleEntry,
    })
    .catch((err) => reportError(err));
  view.dispatch({ effects: closeHoverTooltips });
}

export const languageToolTheme = EditorView.theme({
  ".cm-diagnosticAction.cm-ltDisableAction": {
    backgroundColor: "#af5151",
  },
});
