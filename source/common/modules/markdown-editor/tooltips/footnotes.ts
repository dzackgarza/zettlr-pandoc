/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Footnote Tooltips
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This extension displays previews of footnotes on hover.
 *
 * END HEADER
 */

import { EditorView, hoverTooltip, type Tooltip } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import { imageSourceUri } from "@common/util/image-source-uri";
import { mathJaxToHTML } from "@common/util/mathtex-to-html";
import { citationsOf } from "@common/util/rendered-citations";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { md2html } from "@dzack/pandoc-editor/markdown-utils/index";
import { texCommandsAt } from "@dzack/pandoc-editor/util/document-tex-commands";
import { pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import { unrenderedPreviewHtml } from "@dzack/pandoc-editor/util/unrendered-preview";
import { jumpTo } from "../plugins/jump";
import { citationSourceOf } from "../util/citation-source";
import { configField } from "../util/configuration";
import { showPreviewHtml } from "../util/image-files";
import { footnoteBody } from "../util/reference-navigation";

/**
 * If the user currently hovers over a footnote, this function returns the specs
 * to create a tooltip with the footnote ref's contents, else null.
 */
function footnotesTooltip(view: EditorView, pos: number, side: 1 | -1): Tooltip | null {
  const nodeAt = syntaxTree(view.state).resolve(pos, side);
  if (nodeAt.type.name !== "Footnote") {
    return null;
  }

  const fn = view.state.sliceDoc(nodeAt.from, nodeAt.to);

  if (fn.startsWith("^[")) {
    return null; // It's an inline footnote
  }

  const body = footnoteBody(view.state, nodeAt);
  const { zknLinkFormat } = view.state.field(configField);

  const { path } = view.state.field(configField).metadata;
  // An image of the footnote has a path relative to the folder of the document.
  const basePath = pathDirname(path);

  return {
    pos: nodeAt.from,
    end: nodeAt.to,
    above: true,
    create(view) {
      const dom = document.createElement("div");
      const content = document.createElement("div");
      content.classList.add("footnote-preview-container");
      dom.appendChild(content);

      const source =
        body === null ? trans("No footnote text found.") : view.state.sliceDoc(body.from, body.to);
      md2html(source, {
        onCitation: citationsOf(citationSourceOf(view.state)),
        mathToHTML: mathJaxToHTML,
        texCommands: texCommandsAt(view.state, nodeAt.from),
        zknLinkFormat,
        onImageSrc: (src) => imageSourceUri(src, basePath),
      }).then(
        (tooltipContent) => showPreviewHtml(content, tooltipContent),
        (failure: Error) => {
          reportError("Could not render the footnote", failure);
          setSanitizedHTML(content, unrenderedPreviewHtml(source, failure, trans), "document");
        },
      );

      if (body === null) {
        return { dom };
      }

      const editButton = document.createElement("button");
      editButton.textContent = trans("Edit");
      dom.appendChild(editButton);

      editButton.addEventListener("click", (_e) => {
        jumpTo(view, body, body.text);
        view.focus();
      });
      return { dom };
    },
  };
}

export const footnoteHover = [
  hoverTooltip(footnotesTooltip, { hoverTime: 100 }),
  EditorView.baseTheme({
    ".footnote-preview-container": {
      maxWidth: "340px",
      padding: "5px",
      fontSize: "80%",
      whiteSpace: "break-word",
      paddingLeft: "20px",
      textIndent: "-20px",
    },
    ".footnote-preview-container pre": {
      whiteSpace: "pre-wrap",
    },
    ".footnote-preview-container .footnote-ref-label": {
      float: "left",
      paddingRight: "20px",
      fontWeight: "bold",
      "& a": {
        color: "inherit",
        textDecoration: "none",
      },
    },
    // DEBUG: We need to find a way to just extract the children and turn those
    // to HTML. This also absolves us from having to monkey-patch this hr.
    ".footnote-preview-container > hr": {
      display: "none",
    },
  }),
];
