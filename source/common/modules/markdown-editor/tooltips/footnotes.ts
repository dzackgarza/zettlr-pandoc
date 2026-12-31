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

import { type EditorState } from "@codemirror/state";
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
import { configField } from "../util/configuration";

/**
 * Given fn in the format [^some-identifier], this function attempts to find a
 * footnote's body in the document.
 *
 * @param   {EditorState}       state  The state
 * @param   {string}            fn     The footnote to match with a ref
 *
 * @return  {{ from: number, to: number, text: string }|undefined}         Either the body, or undefined
 */
function findRefForFootnote(
  state: EditorState,
  fn: string,
): { from: number; to: number; text: string } | undefined {
  let text: { from: number; to: number; text: string } | undefined;
  // Find the corresponding ref
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "FootnoteRef") {
        return;
      }

      const label = node.node.getChild("FootnoteRefLabel");
      if (!label) {
        return false;
      }

      // Check the contents
      const ref = state.sliceDoc(label.from, label.to);

      if (ref !== fn + ":") {
        return false; // Not the right one
      }

      text = {
        from: node.from,
        to: node.to,
        text: state.sliceDoc(node.from, node.to),
      };
    },
  });

  return text;
}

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

  const fnBody = findRefForFootnote(view.state, fn);
  const { zknLinkFormat } = view.state.field(configField);

  const { library, path } = view.state.field(configField).metadata;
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
        fnBody === undefined || fnBody.text === "" ? trans("No footnote text found.") : fnBody.text;
      md2html(source, {
        onCitation: citationsOf(library),
        mathToHTML: mathJaxToHTML,
        texCommands: texCommandsAt(view.state, nodeAt.from),
        zknLinkFormat,
        onImageSrc: (src) => imageSourceUri(src, basePath),
      }).then(
        (tooltipContent) => setSanitizedHTML(content, tooltipContent, "document"),
        (failure: Error) => {
          reportError("Could not render the footnote", failure);
          setSanitizedHTML(content, unrenderedPreviewHtml(source, failure, trans), "document");
        },
      );

      if (fnBody === undefined) {
        return { dom };
      }

      const editButton = document.createElement("button");
      editButton.textContent = trans("Edit");
      dom.appendChild(editButton);

      editButton.addEventListener("click", (_e) => {
        view.dispatch({
          selection: { anchor: fnBody.from, head: fnBody.to },
          scrollIntoView: true,
        });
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
