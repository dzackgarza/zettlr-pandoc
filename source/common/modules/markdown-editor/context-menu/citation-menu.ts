/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        citationMenu
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Displays a context menu for a given citation
 *
 * END HEADER
 */

import { type EditorView } from "@codemirror/view";
import showPopupMenu, {
  type AnyMenuItem,
} from "@common/modules/window-register/application-menu-helper";
import { reportError } from "@common/util/error-reporting";
import { citationsOf } from "@common/util/rendered-citations";
import { nodeToCiteItem } from "@dzack/pandoc-editor/parser/citation-parser";
import type { SyntaxNode } from "@lezer/common";
import { trans } from "source/common/i18n-renderer";
import { configField } from "../util/configuration";

const ipcRenderer = window.ipc;

/**
 * Displays a context menu appropriate for citations
 *
 * @param   {EditorView}                view    The view
 * @param   {{ x: number, y: number }}  coords  Where to display it
 * @param   {string[]}                  keys    The citation keys
 * @param   {string}                    label   An optional label
 */
export function citationMenu(
  view: EditorView,
  coords: { x: number; y: number },
  citationNode: SyntaxNode,
): void {
  const { library, path: filePath } = view.state.field(configField).metadata;
  const source = view.state.sliceDoc(citationNode.from, citationNode.to);
  const citation = nodeToCiteItem(citationNode.node, source, citationNode.from);
  const render = citationsOf(library);

  const keys = [...new Set(citation.items.map(({ id }) => id))];
  Promise.all([
    render(citation.items, citation.composite),
    ...keys.map(async (id) => ({ id, label: (await render([{ id }], true)) ?? id })),
  ]).then(
    ([label, ...items]) => showCitationMenu(coords, label ?? source, items, filePath),
    (error: unknown) => reportError("Could not render citation context menu", error),
  );
}

/** Shows the menu of a citation: its rendered form, and its items to open. */
function showCitationMenu(
  coords: { x: number; y: number },
  label: string,
  items: Array<{ id: string; label: string }>,
  filePath: string,
): void {
  const tpl: AnyMenuItem[] = [];

  if (label.trim() !== "") {
    tpl.push(
      {
        label,
        type: "normal",
        enabled: false,
        id: label,
      },
      { type: "separator" },
    );
  }

  for (const { id, label } of items) {
    tpl.push({
      label,
      sublabel: process.platform === "darwin" ? trans("Open PDF for %s", label) : undefined,
      type: "normal",
      action() {
        ipcRenderer
          .invoke("application", {
            command: "open-attachment",
            payload: { citekey: id, filePath },
          })
          .catch((err: unknown) => reportError(err));
      },
    });
  }

  showPopupMenu(coords, tpl);
}
