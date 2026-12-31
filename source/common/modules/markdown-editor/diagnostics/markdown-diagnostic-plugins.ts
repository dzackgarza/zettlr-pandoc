import { ensureSyntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { flowmarkDiagnosticProvider } from "@common/diagnostics/providers/flowmark";
import { languageToolDiagnosticProvider } from "@common/diagnostics/providers/language-tool";
import { spellcheckDiagnosticProvider } from "@common/diagnostics/providers/spellcheck";
import { configField } from "../util/configuration";
import {
  type ExternalLinterPlugin,
  externalLinterPluginExtensions,
} from "./external-linter-adapter";
import { flowmarkRefresh } from "./flowmark-refresh";
import {
  languageToolCommand,
  languageToolContext,
  languageToolLintConfig,
  languageToolRunFailed,
  languageToolRunFinished,
  languageToolRunStarted,
  languageToolState,
  languageToolTheme,
} from "./language-tool-state";

type AnyDiagnosticPlugin = ExternalLinterPlugin<any, any>;

const MARKDOWN_DIAGNOSTIC_PLUGINS = new Map<string, AnyDiagnosticPlugin>();

export function registerMarkdownDiagnosticPlugin(plugin: AnyDiagnosticPlugin): void {
  const id = plugin.provider.id;
  if (MARKDOWN_DIAGNOSTIC_PLUGINS.has(id)) {
    throw new Error("Markdown diagnostic provider already registered: " + id);
  }
  MARKDOWN_DIAGNOSTIC_PLUGINS.set(id, plugin);
}

registerMarkdownDiagnosticPlugin({
  provider: flowmarkDiagnosticProvider,
  // The workspace service resolves the bibliographies and the project of the
  // document from its path, and says when one of them changed.
  context: (view) => ({
    sourcePath: view.state.field(configField, false)?.metadata.path || undefined,
    focused: view.hasFocus,
  }),
  extensions: [flowmarkRefresh],
});

registerMarkdownDiagnosticPlugin({
  provider: spellcheckDiagnosticProvider,
  context: (view) => ({
    autocorrectValues: view.state
      .field(configField)
      .autocorrect.replacements.map((item) => item.value),
    // The editor has parsed the document already.
    tree: ensureSyntaxTree(view.state, view.state.doc.length),
  }),
});

registerMarkdownDiagnosticPlugin({
  provider: languageToolDiagnosticProvider,
  context: languageToolContext,
  onStart: languageToolRunStarted,
  onResult: languageToolRunFinished,
  onFailure: languageToolRunFailed,
  onCommand: languageToolCommand,
  config: languageToolLintConfig,
  extensions: [languageToolState, languageToolTheme],
});

export function markdownDiagnosticExtensions(): Extension[] {
  return [...MARKDOWN_DIAGNOSTIC_PLUGINS.values()].flatMap((plugin) =>
    externalLinterPluginExtensions(plugin),
  );
}

export function registeredMarkdownDiagnosticProviders(): string[] {
  return [...MARKDOWN_DIAGNOSTIC_PLUGINS.keys()].sort();
}
