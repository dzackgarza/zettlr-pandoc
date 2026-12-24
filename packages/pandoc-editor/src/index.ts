import { markdownKeymap } from "@codemirror/lang-markdown";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { type EditorHost, editorHost } from "./host";
import markdownParser, { type MarkdownParserConfig } from "./parser/markdown-parser";
import { backgroundLayers } from "./plugins/code-background";
import { softwrapVisualIndent } from "./plugins/visual-indent";
import { renderBlockquotes } from "./renderers/render-blockquotes";
import { renderCode } from "./renderers/render-code";
import { renderEmphasis } from "./renderers/render-emphasis";
import { renderHeadings } from "./renderers/render-headings";
import { renderHorizontalRules } from "./renderers/render-hr";
import { renderLinks } from "./renderers/render-links";
import { renderMath } from "./renderers/render-math";
import { renderTasks } from "./renderers/render-tasks";
import { mainThemes, themeBerlinLight } from "./theme";
import { markdownSyntaxHighlighter } from "./theme/syntax";

export type { EditorHost } from "./host";
export { default as markdownParser } from "./parser/markdown-parser";
export { previewConfig } from "./util/configuration";
export {
  type PreviewSuppression,
  previewSuppression,
  type SourceRange,
} from "./util/range-in-preview-suppression";

export interface MarkdownRendering {
  renderingMode: "preview" | "raw";
  renderLinks: boolean;
  renderTasks: boolean;
  renderHeadings: boolean;
  renderEmphasis: boolean;
  renderHorizontalRules: boolean;
}

export const defaultRendering: MarkdownRendering = {
  renderingMode: "preview",
  renderLinks: true,
  renderTasks: true,
  renderHeadings: true,
  renderEmphasis: true,
  renderHorizontalRules: true,
};

/** The standard renderers shared by document editors and embedded fields. */
export function markdownRenderers(config: MarkdownRendering = defaultRendering): Extension[] {
  const extensions: Extension[] = [renderCode];
  if (config.renderingMode === "raw") return extensions;
  if (config.renderLinks) extensions.push(renderLinks);
  if (config.renderTasks) extensions.push(renderTasks);
  if (config.renderHeadings) extensions.push(renderHeadings);
  if (config.renderEmphasis) extensions.push(renderEmphasis, renderBlockquotes);
  if (config.renderHorizontalRules) extensions.push(renderHorizontalRules);
  return extensions;
}

export interface MarkdownEditorOptions {
  host: EditorHost;
  language?: MarkdownParserConfig;
  renderers?: Extension;
  theme?: Extension;
}

/** The host gives the services; parsing and editor presentation stay shared. */
export function markdownEditor(options: MarkdownEditorOptions): Extension[] {
  return [
    editorHost.of(options.host),
    markdownParser(options.language),
    markdownSyntaxHighlighter(),
    mainThemes,
    options.theme ?? themeBerlinLight,
    EditorView.lineWrapping,
    keymap.of(markdownKeymap),
    backgroundLayers,
    softwrapVisualIndent,
    options.renderers ?? [markdownRenderers(), renderMath],
  ];
}
