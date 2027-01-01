/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        citationCompletion, withWorks
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The completions of a citation that the author types: the
 *                  works of the bibliography of the document. The works that
 *                  the document cites most come first.
 *
 * END HEADER
 */

import { citationStart } from "@common/language-server/completion-start";
import { offsetAt, positionAt } from "@common/language-server/positions";
import { usedSortText } from "@common/language-server/used-first";
import { extractASTNodes, type WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import type { CitationNode } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import {
  type CompletionItem,
  type CompletionList,
  InsertTextFormat,
  type Position,
} from "vscode-languageserver-protocol";
import type { DocumentBibliographies } from "../citations/document-bibliographies";
import type { TextDocument } from "./text-document";

/** A CSL name field: persons carry family names, institutions a literal. */
interface CSLNameField {
  family?: unknown;
  literal?: unknown;
}

/** Narrows the author or editor field of a CSL item to a list of names. */
function isNameList(value: unknown): value is CSLNameField[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === "object" && entry !== null)
  );
}

/** The year (or literal date) of the issued field of a CSL item, if it has one. */
function issued(date: unknown): string {
  if (typeof date !== "object" || date === null) {
    return "";
  }
  const dateParts = (date as { "date-parts"?: unknown })["date-parts"];
  if (Array.isArray(dateParts)) {
    // A range with an open start has the year 0 there: its end is its date.
    const year: unknown = dateParts
      .map((part: unknown): unknown => (Array.isArray(part) ? part[0] : undefined))
      .find((start) => Number(start ?? 0) !== 0);
    if (typeof year === "number" || typeof year === "string") {
      return ` (${year})`;
    }
  }
  const { literal } = date as { literal?: unknown };
  return typeof literal === "string" || typeof literal === "number" ? ` (${literal})` : "";
}

/** The authors, else the editors, else the container; the date; and the title of a work. */
function workText(item: CSLItem): string {
  const container = typeof item["container-title"] === "string" ? item["container-title"] : "";
  const names = [item.author, item.editor].find(isNameList) ?? [];
  const authors =
    names.length === 0
      ? container
      : names
          .map(({ family, literal }) => (typeof family === "string" ? family : literal))
          .filter((name) => typeof name === "string")
          .join(", ");
  const title = typeof item.title === "string" ? item.title : container;
  return `${authors}${issued(item.issued)} - ${title}`;
}

/** How many times the document cites each key. */
function uses(document: TextDocument, linkFormat: WikilinkFormat): Map<string, number> {
  const counts = new Map<string, number>();
  const citations = extractASTNodes(document.ast(linkFormat), "Citation") as CitationNode[];
  for (const { id } of citations.flatMap(({ parsedCitation }) => parsedCitation.items)) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** The works of the bibliography, or null where the author types no citation. */
export async function citationCompletion(
  document: TextDocument,
  position: Position,
  bibliographies: Pick<DocumentBibliographies, "worksOf">,
  linkFormat: WikilinkFormat,
): Promise<CompletionItem[] | null> {
  const { text } = document;
  const offset = offsetAt(text, position);
  const line = text.lineAt(offset);
  const start = citationStart(line.text.slice(0, offset - line.from));
  if (start === null) {
    return null;
  }
  const range = { start: positionAt(text, line.from + start), end: position };
  const cited = uses(document, linkFormat);
  return (await bibliographies.worksOf(document)).map((item) => {
    return {
      label: item.id,
      labelDetails: { description: "Cite" },
      documentation: workText(item),
      insertTextFormat: InsertTextFormat.PlainText,
      sortText: usedSortText(item.id, cited.get(item.id)),
      textEdit: { range, newText: item.id },
    };
  });
}

/**
 * The other entries at a place with the works. An `@` starts a citation or a
 * cross-reference, and it can start a citation in the target of a wikilink.
 */
export function withWorks(
  list: CompletionList | null,
  works: CompletionItem[] | null,
): CompletionList | null {
  return works === null
    ? list
    : { ...list, isIncomplete: false, items: [...(list?.items ?? []), ...works] };
}
