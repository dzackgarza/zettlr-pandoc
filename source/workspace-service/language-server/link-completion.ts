/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        linkCompletion
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The documents that a wikilink can name, at a place where the
 *                  author types one. The settings say how a link is written.
 *
 * END HEADER
 */

import { wikilinkStart } from "@common/language-server/completion-start";
import { offsetAt, positionAt } from "@common/language-server/positions";
import { snippetOf } from "@common/language-server/snippet";
import type { ConfigOptions } from "@providers/config/get-config-template";
import {
  CompletionItemKind,
  type CompletionList,
  InsertTextFormat,
  type Position,
} from "vscode-languageserver";
import type { LinkTarget, WorkspaceLinks } from "../links";
import type { TextDocument } from "./text-document";

function linkSnippet(
  { target, name, id }: LinkTarget,
  { linkFormat, linkAddFileTitle, linkWithIDIfPossible }: ConfigOptions["zkn"],
): string {
  const written = linkWithIDIfPossible && id !== "" ? id : target;
  if (!linkAddFileTitle) {
    return snippetOf(`${written}]]`, "", "");
  }
  return linkFormat === "link|title"
    ? snippetOf(`${written}|`, name, "]]")
    : snippetOf("", name, `|${written}]]`);
}

/**
 * Each item replaces the text from the `[[` to the cursor, and the `]]` that
 * follows the cursor.
 */
export function linkCompletion(
  { text }: TextDocument,
  position: Position,
  links: Pick<WorkspaceLinks, "linkTargets">,
  zkn: ConfigOptions["zkn"],
): CompletionList | null {
  const offset = offsetAt(text, position);
  const line = text.lineAt(offset);
  const column = offset - line.from;
  const start = wikilinkStart(line.text.slice(0, column));
  if (start === null) {
    return null;
  }
  const closed = line.text.slice(column, column + 2) === "]]";
  return {
    isIncomplete: false,
    itemDefaults: {
      editRange: {
        start: positionAt(text, line.from + start),
        end: positionAt(text, closed ? offset + 2 : offset),
      },
      insertTextFormat: InsertTextFormat.Snippet,
    },
    items: links.linkTargets().map((linkTarget) => ({
      label: linkTarget.name,
      detail: linkTarget.id === "" ? undefined : linkTarget.id,
      kind: CompletionItemKind.File,
      textEditText: linkSnippet(linkTarget, zkn),
    })),
  };
}
