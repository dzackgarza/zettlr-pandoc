import { markdownKeymap } from "@codemirror/lang-markdown";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { type EditorHost, editorHost } from "./host";
import markdownParser from "./parser/markdown-parser";
import { backgroundLayers } from "./plugins/code-background";
import { softwrapVisualIndent } from "./plugins/visual-indent";
import { markdownRenderers, type RendererSet, switchedRenderers } from "./renderers";
import { headingGutter } from "./renderers/render-headings";
import { type EditorSettings, renderingConfiguration } from "./settings";
import { themed } from "./theme";
import { markdownSyntaxHighlighter } from "./theme/syntax";
import { renderingField } from "./util/configuration";
import type { ViewModeState } from "./view-mode";

export type { EditorHost } from "./host";
export { default as markdownParser } from "./parser/markdown-parser";
export {
  type PreviewSuppression,
  previewSuppression,
  type SourceRange,
} from "./util/range-in-preview-suppression";

export interface MarkdownEditorOptions {
  host: EditorHost;
  settings: EditorSettings;
  view: ViewModeState;
  /** The renderers that Zettlr has outside the package until each one moves. */
  hostRenderers?: RendererSet;
}

export function markdownEditor({
  host,
  settings,
  view,
  hostRenderers,
}: MarkdownEditorOptions): Extension[] {
  const rendering = {
    ...renderingConfiguration(settings),
    renderingMode: view.renderingMode,
  };
  return [
    editorHost.of(host),
    renderingField.init(() => rendering),
    themed(rendering.theme, view.dark),
    markdownParser({ zknLinkParserConfig: { format: settings.zkn.linkFormat } }),
    markdownSyntaxHighlighter(),
    EditorView.lineWrapping,
    keymap.of(markdownKeymap),
    backgroundLayers,
    softwrapVisualIndent,
    headingGutter,
    switchedRenderers(rendering, (configuration) => [
      ...markdownRenderers(configuration),
      ...(hostRenderers?.(configuration) ?? []),
    ]),
  ];
}
