/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        positionAt, offsetAt, rangeAt
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The positions of the language server protocol (a line and a
 *                  UTF-16 character, both from zero) in a text of CodeMirror.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import type { Position, Range } from "vscode-languageserver-protocol";

export function positionAt(text: Text, offset: number): Position {
  const line = text.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

/**
 * The offset of a position. As the protocol says, a character after the end
 * of the line is the end of the line; a line after the last one is the end of
 * the text.
 */
export function offsetAt(text: Text, { line, character }: Position): number {
  if (line >= text.lines) {
    return text.length;
  }
  const { from, to } = text.line(line + 1);
  return Math.min(from + character, to);
}

export function rangeAt(text: Text, from: number, to: number): Range {
  return { start: positionAt(text, from), end: positionAt(text, to) };
}
