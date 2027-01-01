/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        File Preview tooltip
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This extension displays a file preview on Zettelkasten-link
 *                  hover.
 *
 * END HEADER
 */

import { EditorView, hoverTooltip, type Tooltip } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import formatDate from "@common/util/format-date";
import { mathJaxToHTML } from "@common/util/mathtex-to-html";
import { citationsOf } from "@common/util/rendered-citations";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { md2html } from "@dzack/pandoc-editor/markdown-utils/markdown-to-html";
import { pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import { unrenderedPreviewHtml } from "@dzack/pandoc-editor/util/unrendered-preview";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import type { FindFileAndReturnMetadataResult } from "source/app/service-providers/commands/file-find-and-return-meta-data";
import type { ForceOpenAPI } from "source/app/service-providers/commands/force-open";
import { documentCitationDatabase } from "source/common/util/document-citation-database";
import { imageSourceUri } from "source/common/util/image-source-uri";
import { modKeyLabel } from "../plugins/link-modifier";
import { configField } from "../util/configuration";
import { showPreviewHtml } from "../util/image-files";
import { linkGestureLine, linkGestureTheme } from "./link-gesture";

const ipcRenderer = window.ipc;

// Previews files with tooltips
async function filePreviewTooltip(
  view: EditorView,
  pos: number,
  side: 1 | -1,
): Promise<Tooltip | null> {
  const nodeAt = syntaxTree(view.state).resolve(pos, side);

  if (
    !["ZknLink", "ZknLinkContent", "ZknLinkTitle", "ZknLinkPipe", "ZknLinkMark"].includes(
      nodeAt.type.name,
    )
  ) {
    return null;
  }

  const wrapperNode = nodeAt.type.name === "ZknLink" ? nodeAt : nodeAt.parent;
  const contentNode = wrapperNode?.getChild("ZknLinkContent");

  if (wrapperNode === null || contentNode == null) {
    return null;
  }

  const fileToDisplay = view.state.sliceDoc(contentNode.from, contentNode.to);
  const { metadata, zknLinkFormat } = view.state.field(configField);
  const sourcePath = metadata.path;

  const res: FindFileAndReturnMetadataResult = await ipcRenderer.invoke("application", {
    command: "file-find-and-return-meta-data",
    payload: { linkContents: fileToDisplay, sourcePath },
  });

  const linkFrom = wrapperNode.from;

  // By annotating a range (providing `end`) the hover tooltip will stay as long
  // as the user is somewhere over the links
  return {
    pos: nodeAt.from,
    end: nodeAt.to,
    above: true,
    create(view) {
      if (res.status === "resolved") {
        const dom = getPreviewElement(res, fileToDisplay, sourcePath, zknLinkFormat);
        dom.appendChild(
          linkGestureLine(view, trans("%s+Click to open", modKeyLabel()), {
            selector: ".wikilink-chip",
            sourceFrom: linkFrom,
          }),
        );
        return { dom };
      }
      const dom = document.createElement("div");
      const { target } = splitWikilinkTarget(fileToDisplay);
      dom.textContent =
        res.status === "missing"
          ? trans("File %s does not exist.", target)
          : trans("%s names more than one document: %s", target, res.candidates.join(", "));
      return { dom };
    },
  };
}

/**
 * Generates the full wrapper element for displaying file information in a
 * tippy tooltip.
 *
 * @param   {FindFileAndReturnMetadataResult}  metadata      The note metadata
 * @param   {string}                           linkContents  The link contents
 *                                                        (used for navigation)
 *
 * @return  {Element}                                        The wrapper element
 */
function getPreviewElement(
  metadata: Extract<FindFileAndReturnMetadataResult, { status: "resolved" }>,
  linkContents: string,
  sourcePath: string,
  zknLinkFormat: "link|title" | "title|link",
): HTMLDivElement {
  const wrapper = document.createElement("div");
  wrapper.classList.add("editor-note-preview");

  const title = document.createElement("p");
  title.classList.add("filename");
  title.textContent = metadata.title;

  const content = document.createElement("div");
  content.classList.add("note-content");

  // basePath is needed to convert any relative URLs into absolute ones
  const basePath = pathDirname(metadata.filePath);
  content.textContent = trans("Generating preview…");

  // Start the MD->HTML conversion with the bibliography of the linked
  // document ...
  documentCitationDatabase(metadata.filePath)
    .then(
      async (library) =>
        await md2html(metadata.previewMarkdown, {
          zknLinkFormat,
          onCitation: citationsOf(library),
          mathToHTML: mathJaxToHTML,
          onImageSrc(src) {
            return imageSourceUri(src, basePath);
          },
        }),
    )
    .then(
      // ... and then apply it to the content element.
      (html) => showPreviewHtml(content, html),
      (failure: Error) => {
        reportError("Could not render the preview of the linked document", failure);
        setSanitizedHTML(
          content,
          unrenderedPreviewHtml(metadata.previewMarkdown, failure, trans),
          "document",
        );
      },
    );

  const meta = document.createElement("div");
  meta.classList.add("metadata");
  meta.append(
    `${trans("Word count")}: ${metadata.wordCount}`,
    document.createElement("br"),
    `${trans("Modified")}: ${formatDate(metadata.modtime, window.config.get("appLang") as string)}`,
  );

  const actions = document.createElement("div");
  actions.classList.add("actions");

  const openFunc = function (): void {
    changeDocuments(() =>
      ipcRenderer.invoke("application", {
        command: "force-open",
        payload: {
          linkContents,
          sourcePath,
          newTab: undefined, // let open-file command decide based on preferences
        } satisfies ForceOpenAPI,
      }),
    ).catch((err) => reportError(err));
  };

  const openButton = document.createElement("button");
  openButton.setAttribute("id", "open-note");
  openButton.textContent = trans("Open…").replace("\u2026", ""); // remove "...", if any
  openButton.addEventListener("click", openFunc);
  actions.appendChild(openButton);

  // Only if preference "Avoid New Tabs" is set,
  // offer an additional button on preview tooltip
  // to open the file in a new tab
  if (window.config.get("system.avoidNewTabs") === true) {
    const openFuncNewTab = function (): void {
      changeDocuments(() =>
        ipcRenderer.invoke("application", {
          command: "force-open",
          payload: {
            linkContents,
            sourcePath,
            newTab: true,
          } satisfies ForceOpenAPI,
        }),
      ).catch((err) => reportError(err));
    };

    const openButtonNT = document.createElement("button");
    openButtonNT.setAttribute("id", "open-note-new-tab");
    openButtonNT.textContent = trans("Open in a new tab");
    openButtonNT.addEventListener("click", openFuncNewTab);
    openButtonNT.style.marginLeft = "10px";
    actions.appendChild(openButtonNT);
  }

  wrapper.appendChild(title);
  wrapper.appendChild(document.createElement("hr"));
  wrapper.appendChild(content);
  wrapper.appendChild(document.createElement("hr"));
  wrapper.appendChild(meta);
  wrapper.appendChild(actions);

  return wrapper;
}

export const filePreview = [
  hoverTooltip(filePreviewTooltip, { hoverTime: 100 }),
  linkGestureTheme,
  // Provide basic styles for these tooltips
  EditorView.baseTheme({
    ".editor-note-preview": {
      maxWidth: "300px",
      padding: "5px",
      fontSize: "80%",
    },
    ".editor-note-preview pre": { whiteSpace: "pre-wrap" },
    ".editor-note-preview h1": { fontSize: "100%" },
    ".editor-note-preview h2": { fontSize: "95%" },
    ".editor-note-preview h3": { fontSize: "90%" },
    ".editor-note-preview h4": { fontSize: "80%" },
    ".editor-note-preview h5": { fontSize: "70%" },
    ".editor-note-preview h6": { fontSize: "70%" },
    ".editor-note-preview .note-content": { margin: "10px 0" },
    ".editor-note-preview .metadata": {
      color: "rgb(200, 200, 200)",
      fontSize: "80%",
    },
    ".editor-note-preview .actions": {
      margin: "5px 0",
    },
  }),
];
