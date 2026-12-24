/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Renderer Entry Point
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This module defines an extension that provides configurable
 *                  renderers for Markdown files.
 *
 * END HEADER
 */

import type { Extension } from "@codemirror/state";
import {
  markdownRenderers,
  type RendererSet,
  switchedRenderers,
} from "@dzack/pandoc-editor/renderers/index";
import { renderTables } from "../table-editor";
import type { EditorConfiguration } from "../util/configuration";
import { renderCitations } from "./render-citations";
import { renderIframes } from "./render-iframes";
import { renderImages } from "./render-images";
import { renderMermaid } from "./render-mermaid";
import { renderPandocAttributes } from "./render-pandoc-attributes";
import { renderPandoc } from "./render-pandoc-div-span";
import { renderReferenceChips } from "./render-reference-chips";
import { renderReferenceDefinitions } from "./render-reference-definitions";
import { renderTikzFigures } from "./render-tikz";
import { renderWikilinks } from "./render-wikilinks";
import { renderYamlFrontmatter } from "./render-yaml-frontmatter";

/** The renderers that are not in the shared editor yet. */
export const zettlrRenderers: RendererSet = (config) => {
  if (config.renderingMode === "raw") {
    return [];
  }
  return [
    renderYamlFrontmatter,
    renderMermaid,
    renderTikzFigures,
    ...(config.renderImages ? [renderImages] : []),
    ...(config.renderLinks ? [renderWikilinks] : []),
    // The reference chips and definition badges (issue #1 Phase 4) follow the
    // citation-rendering toggle: they present the same `@`-cluster surface.
    ...(config.renderCitations
      ? [renderCitations, renderReferenceChips, renderReferenceDefinitions]
      : []),
    ...(config.renderTables ? [renderTables] : []),
    ...(config.renderIframes ? [renderIframes] : []),
    // Attribute blocks on non-div carriers (headings, captions, images…)
    // follow the same toggle as the div/span renderer: both present Pandoc
    // attribute machinery.
    ...(config.renderPandoc ? [renderPandoc, renderPandocAttributes] : []),
  ];
};

/**
 * All renderers of a Markdown state that is made without `markdownEditor`.
 *
 * @param   {EditorConfiguration}  config  The initial configuration
 *
 * @return  {Extension}                    The extension set
 */
export function renderers(config: EditorConfiguration): Extension {
  return switchedRenderers(config, (current) => [
    ...markdownRenderers(current),
    ...zettlrRenderers(current),
  ]);
}
