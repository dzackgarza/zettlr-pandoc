/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        defaultContextMenu
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Shows the context menu of the element at a position: a link,
 *                  an image, a wikilink, a citation or a reference has a menu
 *                  of its own, drawn or not, and any other text has the
 *                  default menu. A widget with its own menu shows it and
 *                  prevents the default of the event.
 *
 * END HEADER
 */

import { type EditorView, ViewPlugin } from "@codemirror/view";
import { type AnyMenuItem } from "@common/modules/window-register/application-menu-helper";
import { reportError } from "@common/util/error-reporting";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { NODES } from "@dzack/pandoc-editor/parser/citation-parser";
import { citationMenu } from "../context-menu/citation-menu";
import { defaultMenu, type PointedRange } from "../context-menu/default-menu";
import { linkImageMenu, wikilinkMenu } from "../context-menu/link-image-menu";
import { referenceLabelItems } from "../context-menu/reference-label-item";
import { nodeAtPos } from "../util/node-in-selection";
import { resolveAnnotateSelectionMenuItem } from "./annotate-selection";

/** The range of the text that the drawn element under the pointer stands for. */
function drawnRangeAt(view: EditorView, event: MouseEvent): { from: number; to: number } | null {
  const drawn =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-preview-source-length]")
      : null;
  if (drawn === null || !view.contentDOM.contains(drawn)) {
    return null;
  }
  const from = view.posAtDOM(drawn);
  return { from, to: from + Number(drawn.dataset.previewSourceLength) };
}

/** Whether the event is of the text of the editor, and not of an editor or a field inside it. */
function isOwn(view: EditorView, { target }: MouseEvent): boolean {
  return (
    target instanceof Element && target.closest(".cm-content, input, textarea") === view.contentDOM
  );
}

function showContextMenu(view: EditorView, event: MouseEvent): boolean {
  const coords = { x: event.clientX, y: event.clientY };
  const drawn = drawnRangeAt(view, event);
  // The place of a drawn element is the one before its text.
  const pos = drawn === null ? view.posAtCoords(coords) : drawn.from;
  if (pos === null) {
    return false; // No context menu to show
  }

  const tree = syntaxTree(view.state);
  const side = drawn === null ? 0 : 1;

  const maybeLinkNode = nodeAtPos(pos, tree, ["URL", "Link", "Image", "LinkReference"], side);
  if (maybeLinkNode !== null) {
    // We can show a Link/Image context menu!
    linkImageMenu(view, maybeLinkNode, coords);
    return true;
  }

  const wikilinkNode = nodeAtPos(pos, tree, ["ZknLink"], side);
  if (wikilinkNode !== null) {
    wikilinkMenu(view, wikilinkNode, coords);
    return true;
  }

  const citationNode = nodeAtPos(pos, tree, [NODES.CITATION], side);
  if (citationNode !== null) {
    // We can show a citation menu
    citationMenu(view, coords, citationNode);
    return true;
  }

  // A press outside the selection ends it, as in every editor: the commands of
  // the menu are about what the author points at.
  const { ranges } = view.state.selection;
  const isSelected = ranges.some(({ empty, from, to }) => !empty && from <= pos && pos <= to);
  const extraItems: AnyMenuItem[] = [];

  // Selection-anchored annotation composer (M6): the author's own selection
  // only, never the word that the menu selects.
  const annotateItem = isSelected ? resolveAnnotateSelectionMenuItem(view) : null;
  if (annotateItem !== null) {
    extraItems.unshift(annotateItem);
  }

  // A supported, still-unlabeled reference target (theorem-like div,
  // heading, figure image, listing, display math) offers "Create
  // reference label…" on top of the default menu.
  extraItems.push(...referenceLabelItems(view, pos));

  // The drawn element or the word at the coords is what the commands change
  let pointed: PointedRange | null = null;
  if (!isSelected) {
    const range = drawn ?? view.state.wordAt(pos);
    pointed = range === null ? null : { from: range.from, to: range.to, pos };
    view.dispatch({
      selection: { anchor: range?.from ?? pos, head: range?.to ?? pos },
    });
  }

  const node = tree.resolveInner(pos, side);
  defaultMenu(view, node, coords, pointed, extraItems).catch((err) => reportError(err));
  return true;
}

/**
 * The listeners are of the content element and not of
 * `EditorView.domEventHandlers`: CodeMirror gives those no event of a widget
 * that ignores the mouse, and an author right-clicks a drawn link too.
 */
export const defaultContextMenu = ViewPlugin.define((view) => {
  const onMousedown = (event: MouseEvent): void => {
    // The default moves the caret beside the drawn element, whose source then
    // takes its place under the open menu.
    if (event.button === 2 && isOwn(view, event) && drawnRangeAt(view, event) !== null) {
      event.preventDefault();
    }
  };
  const onContextmenu = (event: MouseEvent): void => {
    if (!event.defaultPrevented && isOwn(view, event) && showContextMenu(view, event)) {
      event.preventDefault();
    }
  };
  view.contentDOM.addEventListener("mousedown", onMousedown);
  view.contentDOM.addEventListener("contextmenu", onContextmenu);
  return {
    destroy() {
      view.contentDOM.removeEventListener("mousedown", onMousedown);
      view.contentDOM.removeEventListener("contextmenu", onContextmenu);
    },
  };
});
