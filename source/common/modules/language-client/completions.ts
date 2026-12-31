/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        completionsOf, ServerCompletion
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The completions of the language server as those of the
 *                  editor. The library has a completion source of its own for
 *                  a view that one of its plugins follows; this editor gives
 *                  the server the text of a document without one.
 *
 * END HEADER
 */

import { type Completion, pickedCompletion } from "@codemirror/autocomplete";
import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { offsetAt } from "@common/language-server/positions";
import { readSnippet } from "@common/language-server/snippet";
import {
  type CompletionItem,
  CompletionItemKind,
  type CompletionList,
  Range,
} from "vscode-languageserver-protocol";

/** An option of the editor with the item of the server that it shows. */
export interface ServerCompletion extends Completion {
  item: CompletionItem;
  apply: (view: EditorView, completion: Completion, from: number, to: number) => void;
}

/**
 * Inserts the text of an item over the text that the author typed and over
 * `after` characters behind the cursor.
 */
function inserter(snippet: string, after: number): ServerCompletion["apply"] {
  return (view: EditorView, completion: Completion, from: number, to: number): void => {
    const { text, from: anchor, to: head } = readSnippet(snippet);
    view.dispatch({
      changes: { from, to: to + after, insert: text },
      selection: { anchor: from + anchor, head: from + head },
      annotations: pickedCompletion.of(completion),
      userEvent: "input.complete",
      scrollIntoView: true,
    });
  };
}

/** The options of an answer about the place `position` of the text. */
export function completionsOf(
  list: CompletionList | null,
  text: Text,
  position: number,
): ServerCompletion[] {
  if (list === null) {
    return [];
  }
  const range = list.itemDefaults?.editRange;
  const after = Range.is(range) ? offsetAt(text, range.end) - position : 0;
  return list.items.map((item) => {
    const { label, detail, documentation, kind, textEditText } = item;
    return {
      item,
      label,
      detail,
      info: typeof documentation === "string" ? documentation : undefined,
      type: kind === CompletionItemKind.Keyword ? "keyword" : undefined,
      apply: inserter(textEditText ?? label, after),
    };
  });
}
