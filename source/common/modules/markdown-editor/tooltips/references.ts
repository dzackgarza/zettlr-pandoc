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
 *                    whose workspace resolution is RESOLVED; bibliography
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
 *                  - The workspace view comes exclusively from
 *                    workspaceReferencesField; while the field is null the
 *                    tooltip answers null.
 *                  - The tooltip never displays any computed reference
 *                    number.
 *
 * END HEADER
 */

import { syntaxTree } from "@codemirror/language";
import { EditorView, hoverTooltip, type Tooltip } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { NODES } from "@dzack/pandoc-editor/parser/citation-parser";
import {
  computeProjectReferenceStatus,
  projectStatusDisplayName,
} from "@dzack/pandoc-editor/references/project-reference-status";
import {
  type ProjectRootSpec,
  type ReferenceDefinition,
  referenceFamilyDisplayName,
} from "@dzack/pandoc-editor/references/types";
import { type SyntaxNode } from "@lezer/common";
import { modKeyLabel } from "../plugins/link-modifier";
import { workspaceReferencesField } from "../plugins/workspace-references-field";
import { configField } from "../util/configuration";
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
 * @return  {Tooltip|null}      The tooltip spec, or null
 */
export function referenceTooltip(view: EditorView, pos: number, side: 1 | -1): Tooltip | null {
  const references = view.state.field(workspaceReferencesField);
  if (references === null) {
    return null; // No workspace view yet: never fabricate a target.
  }

  const occurrence = references.snapshot.occurrences.find((candidate) => {
    const { from, to } = candidate.range;
    return (pos > from && pos < to) || (pos === from && side === 1) || (pos === to && side === -1);
  });
  if (occurrence === undefined) {
    return null; // Plain prose and bibliography citations are not ours.
  }

  const resolution = references.resolutions.get(occurrence.key);
  if (resolution === undefined || resolution.status !== "resolved") {
    return null; // Missing/duplicate occurrences never fabricate a target.
  }

  const { definition } = resolution;

  // The active document is the snapshot's own documentPath; the Project
  // status is derivable only while the view carries projectRoots (issue #1
  // Phase 7) — an undefined root set never fabricates a membership.
  const activeDocumentPath = references.snapshot.documentPath;
  const projectRoots = references.projectRoots;

  return {
    pos: occurrence.range.from,
    end: occurrence.range.to,
    above: true,
    create(view) {
      return {
        dom: getPreviewElement(
          view,
          occurrence.key,
          occurrence.range.from,
          definition,
          activeDocumentPath,
          projectRoots,
        ),
      };
    },
  };
}

/**
 * Builds the hover DOM: type, key, defining path, enclosing section, the
 * Project-status row (only while projectRoots is present), the bounded
 * rendered excerpt, and the expand action indicator.
 *
 * @param   {EditorView}                     view                The editor view
 * @param   {string}                         key                 The authored key
 * @param   {number}                         keyFrom             The start of the `@key` token
 * @param   {ReferenceDefinition}            definition          The resolved definition
 * @param   {string}                         activeDocumentPath  The hovering document
 * @param   {ProjectRootSpec[]|undefined}    projectRoots        The visible Project roots
 *
 * @return  {HTMLDivElement}                                     The tooltip DOM
 */
function getPreviewElement(
  view: EditorView,
  key: string,
  keyFrom: number,
  definition: ReferenceDefinition,
  activeDocumentPath: string,
  projectRoots: ProjectRootSpec[] | undefined,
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
  // upgrades in place to fully rendered markdown. window.getCitationCallback
  // is the production preload bridge, present in every renderer window
  // (review B9: no existence probe — the headless specs provision the same
  // seam).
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

  // The Project-status row (issue #1 Phase 7): rendered only while the view
  // carries projectRoots — the tooltip never fabricates a membership.
  if (projectRoots !== undefined) {
    const projectStatus = computeProjectReferenceStatus(
      definition.documentPath,
      activeDocumentPath,
      projectRoots,
    );
    const status = document.createElement("p");
    status.classList.add("reference-hover-project-status");
    status.setAttribute("data-reference-project-status", projectStatus);
    status.textContent = projectStatusDisplayName(projectStatus);
    wrapper.appendChild(status);
  }

  wrapper.appendChild(excerpt);
  wrapper.appendChild(expand);
  wrapper.appendChild(
    linkGestureLine(view, trans("%s+Click to go to definition", modKeyLabel()), {
      selector: ".reference-chip-cluster",
      sourceFrom: clusterStart(view, keyFrom),
    }),
  );

  return wrapper;
}

/**
 * The start of the cluster of a `@key` token: a chip replaces the whole
 * cluster, brackets included.
 */
function clusterStart(view: EditorView, keyFrom: number): number {
  let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(keyFrom, 1);
  for (; node !== null; node = node.parent) {
    if (node.type.name === NODES.CITATION) {
      return node.from;
    }
  }
  return keyFrom;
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
