import type { Extension } from "@codemirror/state";
import { languageServerDiagnosticProvider } from "@common/diagnostics/providers/language-server";
import { languageToolDiagnosticProvider } from "@common/diagnostics/providers/language-tool";
import { DiagnosticSource } from "@common/language-server/diagnostics";
import { languageDocument } from "../plugins/language-document";
import {
  type ExternalLinterPlugin,
  externalLinterPluginExtensions,
} from "./external-linter-adapter";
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

for (const source of Object.values(DiagnosticSource)) {
  registerMarkdownDiagnosticPlugin({
    provider: languageServerDiagnosticProvider(source),
    context: (view) => ({ document: view.state.facet(languageDocument)() }),
  });
}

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
