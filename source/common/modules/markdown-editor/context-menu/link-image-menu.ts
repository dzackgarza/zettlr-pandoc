/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        linkImageMenu Function
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Contains a context menu appropriate for links and images
 *
 * END HEADER
 */

import { type EditorState } from "@codemirror/state";
import { type EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import showPopupMenu, {
  type AnyMenuItem,
} from "@common/modules/window-register/application-menu-helper";
import { reportError } from "@common/util/error-reporting";
import { revealInFileBrowser } from "@common/util/reveal-in-file-browser";
import { pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { shortenUrlVisually } from "@dzack/pandoc-editor/util/shorten-url-visually";
import { type SyntaxNode } from "@lezer/common";
import makeValidUri from "source/common/util/make-valid-uri";
import { wikilinkOpener } from "../plugins/wikilink-resolutions-field";
import { configField } from "../util/configuration";
import { keepNode } from "../util/kept-selection";
import { findReferenceForLinkLabel, removeMarkdownLink } from "../util/links";
import openMarkdownLink from "../util/open-markdown-link";
import { referenceLabelItems } from "./reference-label-item";

const ipcRenderer = window.ipc;

/**
 * Given a node, tries to find a URL node. This function expects that node is of
 * type URL or any node that can contain an URL node as a child.
 *
 * @param   {SyntaxNode}   node   The node
 * @param   {EditorState}  state  The editor state (for extracting the text)
 *
 * @return  {string}              The URL string, or undefined
 */
function getURLForNode(node: SyntaxNode, state: EditorState): string | undefined {
  if (node.type.name === "URL") {
    return state.sliceDoc(node.from, node.to);
  }

  const child = node.getChild("URL");

  if (child !== null) {
    return state.sliceDoc(child.from, child.to);
  }

  // No URL child, which might indicate a reference-style link. For reference
  // style links, URL nodes are in the reference, so above's construct will have
  // by now found it. If we're here, we might be dealing with a link ref, which
  // has the tree structure [text content][LinkLabel].
  const label = node.type.name === "Link" ? node.getChild("LinkLabel") : node;
  if (label === null || label.type.name !== "LinkLabel") {
    return undefined;
  }

  // We have the link label. Now we just have to scour the rest of the
  // document for the reference. We use a helper function for that.
  const labelString = state.sliceDoc(label.from, label.to); // e.g., `[link]`
  const ref = findReferenceForLinkLabel(state, labelString);

  if (ref !== null) {
    const url = ref.getChild("URL");
    if (url !== null) {
      return state.sliceDoc(url.from, url.to);
    }
  }

  return undefined;
}

/** What an author can do with a link, below its address. */
function linkItems(link: { address: string; open: () => void; remove: () => void }): AnyMenuItem[] {
  const isMail = link.address.startsWith("mailto:");
  return [
    { id: "none", label: shortenUrlVisually(link.address, 60), enabled: false, type: "normal" },
    { type: "separator" },
    { label: trans("Open link"), type: "normal", action: link.open },
    {
      label: isMail ? trans("Copy email address") : trans("Copy link"),
      type: "normal",
      action() {
        navigator.clipboard.writeText(link.address).catch((err) => reportError(err));
      },
    },
    { label: trans("Remove link"), type: "normal", action: link.remove },
  ];
}

/** Shows the menu of a wikilink. Without its link, its title or its target stays as text. */
export function wikilinkMenu(
  view: EditorView,
  node: SyntaxNode,
  coords: { x: number; y: number },
): void {
  const textOf = (name: string): string | undefined => {
    const child = node.getChild(name);
    return child === null ? undefined : view.state.sliceDoc(child.from, child.to);
  };
  const address = textOf("ZknLinkContent") ?? "";
  const text = textOf("ZknLinkTitle") ?? address;
  const link = keepNode(view, node);
  showPopupMenu(
    coords,
    linkItems({
      address,
      open: () => view.state.facet(wikilinkOpener)?.(address),
      remove: () =>
        link.act(({ from, to }) => view.dispatch({ changes: { from, to, insert: text } })),
    }),
    undefined,
    link.release,
  );
}

/**
 * Shows a context menu appropriate for a link or image using the given node
 *
 * @param   {EditorView}                view    The view
 * @param   {SyntaxNode}                node    The node
 * @param   {{ x: number, y: number }}  coords  The coordinates
 */
export function linkImageMenu(
  view: EditorView,
  node: SyntaxNode,
  coords: { x: number; y: number },
): void {
  const basePath = pathDirname(view.state.field(configField).metadata.path);
  const url = getURLForNode(node, view.state);

  if (url === undefined) {
    reportError("Could not show Link/Image context menu: No URL found!");
    return;
  }

  // The address in [text](url) stands for its link.
  const link = keepNode(
    view,
    node.type.name === "URL" && node.parent?.type.name === "Link" ? node.parent : node,
  );
  const linkTpl = linkItems({
    address: url.replace(/^<|>$/g, ""), // Remove markdown characters
    open: () => openMarkdownLink(url, view),
    remove: () => link.act((current) => removeMarkdownLink(current, view)),
  });

  const validAbsoluteURI = makeValidUri(url, basePath);
  const isFileLink =
    validAbsoluteURI.startsWith("safe-file://") || validAbsoluteURI.startsWith("file://");
  const isLink = node.type.name !== "Image";

  const imgTpl: AnyMenuItem[] = [
    {
      label: trans("Copy image to clipboard"),
      id: "copy-img-to-clipboard",
      enabled: isFileLink,
      type: "normal",
      action() {
        // The dispatcher shows a refusal in this window.
        ipcRenderer
          .invoke("application", { command: "copy-img-to-clipboard", payload: validAbsoluteURI })
          .catch((err: Error) => reportError(err));
      },
    },
    {
      label: trans("Open image"),
      id: "open-img-in-browser",
      type: "normal",
      action() {
        window.location.href = validAbsoluteURI;
      },
    },
    {
      label:
        process.platform === "darwin" ? trans("Reveal in Finder") : trans("Open in File Browser"),
      enabled: isFileLink,
      type: "normal",
      action() {
        revealInFileBrowser({ uri: validAbsoluteURI });
      },
    },
  ];

  if (isLink) {
    showPopupMenu(coords, linkTpl, undefined, link.release);
    return;
  }

  // An image is a figure: a position inside its source offers a label.
  const labelItems = referenceLabelItems(view, node.from + 1);
  const separator: AnyMenuItem[] = labelItems.length > 0 ? [{ type: "separator" }] : [];
  showPopupMenu(coords, [...labelItems, ...separator, ...imgTpl], undefined, link.release);
}
