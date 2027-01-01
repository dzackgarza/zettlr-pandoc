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
import { documentReferencesField } from "../plugins/document-references-field";
import { citationSourceOf } from "../util/citation-source";
import { citedKeys } from "../util/cited-labels";
import { configField } from "../util/configuration";
import { keepNode } from "../util/kept-selection";
import { followLabel } from "../util/reference-navigation";

const ipcRenderer = window.ipc;

/**
 * Displays the context menu of a citation: the definition of each label that
 * it cites, and the PDF of each work.
 *
 * @param   {EditorView}                view          The view
 * @param   {{ x: number, y: number }}  coords        Where to display it
 * @param   {SyntaxNode}                citationNode  The citation
 */
export function citationMenu(
  view: EditorView,
  coords: { x: number; y: number },
  citationNode: SyntaxNode,
): void {
  const { state } = view;
  const { from, to } = citationNode;
  const { path: filePath } = state.field(configField).metadata;
  const source = state.sliceDoc(from, to);
  const cited = [...new Map(citedKeys(state, citationNode).map((key) => [key.key, key])).values()];

  if (cited.every(({ family }) => family !== undefined)) {
    const reference = keepNode(view, citationNode);
    showPopupMenu(
      coords,
      [
        ...titleItems(source),
        ...cited.map(({ key }) => definitionItem(view, key, cited.length > 1)),
        {
          label: trans("Copy reference"),
          type: "normal",
          action() {
            navigator.clipboard.writeText(source).catch((err) => reportError(err));
          },
        },
        {
          label: trans("Remove reference"),
          type: "normal",
          action: () => reference.act(({ from, to }) => view.dispatch({ changes: { from, to } })),
        },
      ],
      undefined,
      reference.release,
    );
    return;
  }

  const citation = nodeToCiteItem(citationNode.node, source, from);
  const render = citationsOf(citationSourceOf(view.state));
  Promise.all([
    render(citation.items, citation.composite),
    ...cited.map(async ({ key, family }) =>
      family === undefined
        ? pdfItem(key, (await render([{ id: key }], true)) ?? key, filePath)
        : definitionItem(view, key, true),
    ),
  ]).then(
    ([label, ...items]) => showPopupMenu(coords, [...titleItems(label ?? source), ...items]),
    (error: unknown) => reportError("Could not render citation context menu", error),
  );
}

/** What the citation shows, above what can be done with it. */
function titleItems(label: string): AnyMenuItem[] {
  return label.trim() === ""
    ? []
    : [{ label, type: "normal", enabled: false, id: label }, { type: "separator" }];
}

/** Only a label with one definition has a number, and a place to go to. */
function definitionItem(view: EditorView, key: string, named: boolean): AnyMenuItem {
  return {
    label: named ? trans("Go to definition of %s", key) : trans("Go to definition"),
    type: "normal",
    enabled: view.state.field(documentReferencesField, false)?.numbers.has(key) ?? false,
    action: () => followLabel(view, key),
  };
}

function pdfItem(citekey: string, label: string, filePath: string): AnyMenuItem {
  return {
    label,
    sublabel: process.platform === "darwin" ? trans("Open PDF for %s", label) : undefined,
    type: "normal",
    action() {
      ipcRenderer
        .invoke("application", {
          command: "open-attachment",
          payload: { citekey, filePath },
        })
        .catch((err: unknown) => reportError(err));
    },
  };
}
