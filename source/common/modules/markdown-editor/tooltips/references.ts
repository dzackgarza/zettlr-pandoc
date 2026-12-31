/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        referenceTooltips
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Hover tooltips for workspace reference occurrences
 *                  (issue #1 Phase 4), following the citation-tooltip
 *                  archetype (./citations.ts) with the file-preview DOM
 *                  pattern (./file-preview.ts).
 *
 *                  CONTRACT (locked by test/reference-hover.spec.ts):
 *
 *                  - referenceTooltip() is the hoverTooltip source and is
 *                    exported for direct headless driving. It answers only
 *                    for a position inside a supported-family `@key` token
 *                    that the language server finds one definition of; bibliography
 *                    citations stay owned by citationTooltips, plain prose
 *                    and unresolved (missing/duplicate) occurrences return
 *                    null — the tooltip never fabricates a target.
 *                  - The tooltip's pos/end span exactly the authored `@key`
 *                    token (including the `@` sigil).
 *                  - create() produces a DOM containing, each addressable by
 *                    a data attribute:
 *                      [data-reference-type]     the family display name
 *                      [data-reference-key]      the authored key
 *                      [data-reference-path]     the defining documentPath
 *                      [data-reference-section]  the enclosing section text
 *                      [data-reference-excerpt]  a bounded RENDERED excerpt
 *                                                of the definition's
 *                                                previewSource (rendered
 *                                                markdown: no raw fence
 *                                                markers, bounded to the
 *                                                definition's own preview,
 *                                                never the whole document)
 *                      [data-reference-expand]   the expand action indicator
 *                  - The definition and its Project status come from the
 *                    language server when the pointer rests on the token.
 *                  - The tooltip never displays any computed reference
 *                    number.
 *
 * END HEADER
 */

import { EditorView, hoverTooltip, type Tooltip } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import type { LocatedDefinition } from "@common/language-server/document-references";
import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import { reportError } from "@common/util/error-reporting";
import { projectStatusDisplayName } from "@dzack/pandoc-editor/references/project-reference-status";
import { referenceFamilyDisplayName } from "@dzack/pandoc-editor/references/types";
import { languageDocument } from "../plugins/language-document";
import { modKeyLabel } from "../plugins/link-modifier";
import { type CitedKey, citedKeys } from "../util/cited-labels";
import { configField } from "../util/configuration";
import { enclosingCitation } from "../util/reference-navigation";
import { renderReferencePreview } from "../util/reference-preview";
import { linkGestureLine, linkGestureTheme } from "./link-gesture";

/**
 * The hover source for workspace reference occurrences: the specs drive this
 * function directly against a real EditorView.
 *
 * @param   {EditorView}  view  The editor view
 * @param   {number}      pos   The hovered document position
 * @param   {1|-1}        side  The side of the position being hovered
 *
 * @return  {Promise<Tooltip|null>}  The tooltip spec, or null
 */
export async function referenceTooltip(
  view: EditorView,
  pos: number,
  side: 1 | -1,
): Promise<Tooltip | null> {
  const citation = enclosingCitation(view.state, pos, side);
  if (citation === null) {
    return null; // Plain prose is not ours.
  }
  const cited = citedKeys(view.state, citation).find(({ range: { from, to } }) => {
    return (pos > from && pos < to) || (pos === from && side === 1) || (pos === to && side === -1);
  });
  if (cited?.family === undefined) {
    return null; // The citation tooltip has the keys of a bibliography.
  }

  let located: LocatedDefinition | null | undefined;
  try {
    located = await view.state.facet(languageDocument)()?.referenceDefinition(cited.key);
  } catch (error) {
    // The next hover asks the next server.
    if (!(error instanceof LanguageServerEnded)) {
      reportError(`Could not find the definition of ${cited.key}`, error);
    }
    return null;
  }
  if (located == null) {
    return null; // A label with no definition, or several, has no target.
  }

  const definition = located;
  return {
    pos: cited.range.from,
    end: cited.range.to,
    above: true,
    create: (view) => ({ dom: getPreviewElement(view, cited, citation.from, definition) }),
  };
}

/**
 * Builds the hover DOM: type, key, defining path, enclosing section, the
 * Project-status row, the bounded rendered excerpt, and the expand action
 * indicator. A chip replaces the whole citation, brackets included, so the
 * gesture line finds the chip by the start of the citation.
 */
function getPreviewElement(
  view: EditorView,
  { key }: CitedKey,
  citationFrom: number,
  { definition, projectStatus }: LocatedDefinition,
): HTMLDivElement {
  const wrapper = document.createElement("div");
  wrapper.classList.add("reference-hover-preview");

  const header = document.createElement("p");
  header.classList.add("reference-hover-header");

  const type = document.createElement("span");
  type.dataset.referenceType = "true";
  type.textContent = referenceFamilyDisplayName(definition.family);
  header.appendChild(type);

  header.appendChild(document.createTextNode(" "));

  const keyElem = document.createElement("span");
  keyElem.dataset.referenceKey = "true";
  keyElem.textContent = key;
  header.appendChild(keyElem);

  const location = document.createElement("p");
  location.classList.add("reference-hover-location");

  const path = document.createElement("span");
  path.dataset.referencePath = "true";
  path.textContent = definition.documentPath;
  location.appendChild(path);

  if (definition.enclosingSection !== undefined) {
    location.appendChild(document.createTextNode(" § "));
    const section = document.createElement("span");
    section.dataset.referenceSection = "true";
    section.textContent = definition.enclosingSection;
    location.appendChild(section);
  }

  const excerpt = document.createElement("div");
  excerpt.classList.add("reference-hover-excerpt");
  excerpt.dataset.referenceExcerpt = "true";

  // The excerpt is available synchronously as fence-stripped source text and
  // upgrades in place to fully rendered markdown.
  renderReferencePreview(excerpt, definition, view.state.field(configField).zknLinkFormat);

  const expand = document.createElement("button");
  expand.classList.add("reference-hover-expand");
  expand.dataset.referenceExpand = "true";
  expand.textContent = "Expand";
  expand.addEventListener("click", () => {
    excerpt.classList.toggle("expanded");
    expand.textContent = excerpt.classList.contains("expanded") ? "Collapse" : "Expand";
  });

  wrapper.appendChild(header);
  wrapper.appendChild(location);

  const status = document.createElement("p");
  status.classList.add("reference-hover-project-status");
  status.setAttribute("data-reference-project-status", projectStatus);
  status.textContent = projectStatusDisplayName(projectStatus);
  wrapper.appendChild(status);

  wrapper.appendChild(excerpt);
  wrapper.appendChild(expand);
  wrapper.appendChild(
    linkGestureLine(view, trans("%s+Click to go to definition", modKeyLabel()), {
      selector: ".reference-chip-cluster",
      sourceFrom: citationFrom,
    }),
  );

  return wrapper;
}

export const referenceTooltips = [
  hoverTooltip(referenceTooltip, { hoverTime: 500 }),
  linkGestureTheme,
  // Provide basic styles for these tooltips
  EditorView.baseTheme({
    ".reference-hover-preview": {
      maxWidth: "360px",
      padding: "8px 10px",
      fontSize: "85%",
    },
    ".reference-hover-preview .reference-hover-header": {
      margin: "0 0 2px 0",
      fontWeight: "bold",
    },
    ".reference-hover-preview .reference-hover-header [data-reference-key]": {
      fontWeight: "normal",
      fontFamily: "monospace",
      marginLeft: "4px",
    },
    ".reference-hover-preview .reference-hover-location": {
      margin: "0 0 6px 0",
      opacity: "0.7",
      fontSize: "90%",
      overflowWrap: "anywhere",
    },
    ".reference-hover-preview .reference-hover-excerpt": {
      maxHeight: "10em",
      overflow: "hidden",
      margin: "0 0 6px 0",
    },
    ".reference-hover-preview .reference-hover-excerpt.expanded": {
      maxHeight: "none",
      overflow: "auto",
    },
    ".reference-hover-preview .reference-hover-expand": {
      fontSize: "90%",
    },
  }),
];
