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
  { target, title, id }: LinkTarget,
  { linkFormat, linkAddFileTitle, linkWithIDIfPossible }: ConfigOptions["zkn"],
): string {
  const written = linkWithIDIfPossible && id !== "" ? id : target;
  if (!linkAddFileTitle) {
    return snippetOf(`${written}]]`, "", "");
  }
  return linkFormat === "link|title"
    ? snippetOf(`${written}|`, title, "]]")
    : snippetOf("", title, `|${written}]]`);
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
    items: links.linkTargets().map((linkTarget) => {
      const { name, target, addition, id } = linkTarget;
      // Two documents can have one name; the target tells them apart. The
      // author finds a document by each text that names it.
      const others = [...new Set([target, addition, id])].filter(
        (text) => text !== undefined && text !== "" && text !== name,
      );
      return {
        label: name,
        filterText: [name, ...others].join(" "),
        detail: others.length === 0 ? undefined : others.join(" · "),
        kind: CompletionItemKind.File,
        textEditText: linkSnippet(linkTarget, zkn),
      };
    }),
  };
}
