/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        tagCompletion
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The completions of a tag that the author types: the tags of
 *                  the workspaces, with the description that the author gave.
 *
 * END HEADER
 */

import { tagStart } from "@common/language-server/completion-start";
import { offsetAt, positionAt } from "@common/language-server/positions";
import { CompletionItemKind, type CompletionList, type Position } from "vscode-languageserver";
import type { WorkspaceTags } from "../tags";
import type { TextDocument } from "./text-document";

export function tagCompletion(
  { text }: TextDocument,
  position: Position,
  tags: Pick<WorkspaceTags, "tags" | "coloredTag">,
): CompletionList | null {
  const offset = offsetAt(text, position);
  const line = text.lineAt(offset);
  const start = tagStart(line.text.slice(0, offset - line.from));
  if (start === null) {
    return null;
  }
  return {
    isIncomplete: false,
    itemDefaults: {
      editRange: { start: positionAt(text, line.from + start), end: position },
    },
    items: tags
      .tags()
      // A keyword of the front matter can have a space, and a tag of the text cannot.
      .filter(({ name }) => !name.includes(" "))
      .map(({ name }) => {
        const colored = tags.coloredTag(name);
        return {
          label: name,
          documentation: colored?.desc,
          kind: colored === undefined ? undefined : CompletionItemKind.Keyword,
        };
      }),
  };
}
