/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        headingSymbols, symbolHeadings
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The headings of a document as the document symbols of the
 *                  language server protocol, and back. A symbol has the form that
 *                  the Markdown language server of VS Code gives it: the name holds
 *                  the marks of the level, the range is the section, the selection
 *                  range is the heading, and the children are the subsections. The
 *                  detail is the identifier that a link names.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import type { DocumentHeading } from "@dzack/pandoc-editor/util/document-headings";
import { type DocumentSymbol, SymbolKind } from "vscode-languageserver-protocol";
import { offsetAt, positionAt, rangeAt } from "./positions";

export function headingSymbols(text: Text, headings: readonly DocumentHeading[]): DocumentSymbol[] {
  const roots: DocumentSymbol[] = [];
  /** The sections that the next heading can be in, the outermost first. */
  const open: Array<{ level: number; symbol: DocumentSymbol; children: DocumentSymbol[] }> = [];
  for (const { from, to, text: title, level, id } of headings) {
    for (let last = open.at(-1); last !== undefined && last.level >= level; last = open.at(-1)) {
      last.symbol.range.end = positionAt(text, from);
      open.pop();
    }
    const children: DocumentSymbol[] = [];
    const symbol: DocumentSymbol = {
      name: `${"#".repeat(level)} ${title}`,
      detail: id,
      kind: SymbolKind.String,
      range: rangeAt(text, from, text.length),
      selectionRange: rangeAt(text, from, to),
      children,
    };
    (open.at(-1)?.children ?? roots).push(symbol);
    open.push({ level, symbol, children });
  }
  return roots;
}

/** The headings that `headingSymbols` made the symbols of, in the order of the text. */
export function symbolHeadings(text: Text, symbols: readonly DocumentSymbol[]): DocumentHeading[] {
  return symbols.flatMap(({ name, detail = "", selectionRange, children = [] }) => {
    const level = name.indexOf(" ");
    return [
      {
        from: offsetAt(text, selectionRange.start),
        to: offsetAt(text, selectionRange.end),
        text: name.slice(level + 1),
        level,
        id: detail,
      },
      ...symbolHeadings(text, children),
    ];
  });
}
