/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        citationTooltips
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Implements a tooltip extension that displays tooltips with
 *                  pre-rendered citations upon hovering with the mouse over a
 *                  citation cluster in the text. A cluster with a key of a
 *                  reference family (`@fig-x`, `@thm:x`) is no bibliography
 *                  citation, as for the citation renderer: the reference
 *                  tooltip shows a resolved reference, and a mixed cluster
 *                  has no tooltip. Nor is the label of a block with a prefix
 *                  that is no family (`@q:x`): the lint names the block.
 *
 * END HEADER
 */

import { type EditorView, hoverTooltip, type Tooltip } from "@codemirror/view";
import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { withLabelSuffixes } from "@common/util/rendered-citations";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { NODES, nodeToCiteItem } from "@dzack/pandoc-editor/parser/citation-parser";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import { semanticTerm } from "@dzack/pandoc-editor/references/semantic-term";
import { referenceFamilyOf } from "@dzack/pandoc-editor/references/types";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import type { SyntaxNode } from "@lezer/common";
import { trans } from "source/common/i18n-renderer";
import { documentReferencesField } from "../plugins/document-references-field";
import { citationSourceOf } from "../util/citation-source";

/**
 * Fetches a bibliography for the provided citekeys from the workspace service
 *
 * @param   {CiteItem[]}  items     The items of the citation
 * @param   {string}      database  The library to use
 *
 * @return  The bibliography, or undefined when the library holds no key of
 *          the citation or is not loaded
 */
async function fetchBibliography(items: CiteItem[], database: CitationDatabase) {
  return await workspaceService.invoke("citeproc-provider", {
    command: "get-citation-preview",
    payload: {
      database,
      citations: [...new Map(items.map((item) => [item.id, item])).values()],
    },
  });
}

/**
 * If the user currently hovers over a bibliography citation, this function
 * returns the specs to create a tooltip with its bibliography, else null.
 */
export function citationTooltip(view: EditorView, pos: number, side: 1 | -1): Tooltip | null {
  let nodeAt: SyntaxNode | null = syntaxTree(view.state).resolve(pos, side);

  while (nodeAt !== null && nodeAt.type.name !== NODES.CITATION) {
    nodeAt = nodeAt.parent;
  }

  if (nodeAt === null || nodeAt.type.name !== NODES.CITATION) {
    return null;
  }

  const source = view.state.sliceDoc(nodeAt.from, nodeAt.to);
  const citation = nodeToCiteItem(nodeAt, source, nodeAt.from);
  const misnamed = view.state.field(documentReferencesField, false)?.misnamed;
  if (
    semanticTerm(source) ||
    citation.items.some(
      ({ id }) =>
        semanticTerm(id) || referenceFamilyOf(id) !== undefined || misnamed?.has(id) === true,
    )
  ) {
    return null;
  }

  return {
    pos: nodeAt.from,
    end: nodeAt.to,
    above: true,
    create(view) {
      const dom = document.createElement("div");
      const content = document.createElement("div");
      content.textContent = trans("Loading…");
      dom.appendChild(content);

      const { library, labelSuffixes } = citationSourceOf(view.state);
      const database = library === "" ? CITEPROC_MAIN_DB : library;

      fetchBibliography(withLabelSuffixes(citation.items, labelSuffixes), database)
        .then((preview) => {
          if (preview === undefined) {
            content.textContent = trans(
              "The library holds no entry of this citation, or the library is not loaded.",
            );
            return;
          }
          // Render bibliography into the content dom.
          const { bibliography, sources } = preview;
          const options = bibliography[0];

          setSanitizedHTML(
            content,
            [options.bibstart, ...bibliography[1], options.bibend].join("\n"),
            "document",
          );

          // File names are plain local text, separate from the CSL markup.
          for (const { work, selected, alternatives } of sources) {
            const source = document.createElement("small");
            source.style.display = "block";
            source.style.overflowWrap = "anywhere";
            source.textContent = `@${work} · ${selected}`;
            for (const file of alternatives) {
              source.append(document.createElement("br"), trans("Also found in %s", file));
            }
            dom.appendChild(source);
          }
          const entries = content.querySelectorAll<HTMLDivElement>(".csl-entry");
          entries.forEach((entry) => {
            entry.style.marginBottom = `${options.entryspacing}em`;
            // Ensure we have a 1.1em minimum line height to avoid the lines
            // being glued together (which looks ugly depending on font).
            entry.style.lineHeight = `max(${options.linespacing}em, 1.1em)`;
            if (options.hangingindent) {
              entry.style.textIndent = "-1em";
              entry.style.paddingLeft = "1em";
            }
          });
        })
        .catch((err) => {
          reportError(err);
          content.textContent = trans("Could not fetch bibliography for citation.");
        });

      return { dom };
    },
  };
}

export const citationTooltips = hoverTooltip(citationTooltip, { hoverTime: 500 });
