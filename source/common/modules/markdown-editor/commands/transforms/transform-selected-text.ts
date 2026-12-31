/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        transformSelectedText function
 * CVM-Role:        Utility function
 * Maintainers:     Rich Douglas
 * License:         GNU GPL v3
 *
 * Description:     A builder of `Commands` for transforming selected text.
 *
 * END HEADER
 */

import { type ChangeSpec, type EditorState, type StateCommand } from "@codemirror/state";
import { proseText } from "./prose-text";

/** The text of a selection, as `proseText` gives it, and its place. */
export interface SelectedText {
  text: string;
  /** The text of the line before the selection. */
  before: string;
  /** The text of the line after the selection. */
  after: string;
  from: number;
  to: number;
  state: EditorState;
}

/** A replacement of a part of the document. */
export interface Edit {
  from: number;
  to: number;
  insert: string;
}

/**
 * Gives the edits of a transformation, such as another casing or other quotes.
 * An edit takes prose only: what `proseText` shows as a sign stays byte for byte.
 */
export type TransformText = (selected: SelectedText) => Iterable<Edit>;

/** One edit for each match of a pattern in the selection. The pattern sees the whole lines. */
export function* replaceMatches(
  { text, before, after, from }: Pick<SelectedText, "text" | "before" | "after" | "from">,
  pattern: RegExp,
  replacement: (match: string, index: number, lines: string) => string,
): Generator<Edit> {
  const lines = before + text + after;
  for (const { 0: match, index } of lines.matchAll(pattern)) {
    const start = index - before.length;
    const end = start + match.length;
    if (start >= 0 && end <= text.length) {
      yield { from: from + start, to: from + end, insert: replacement(match, index, lines) };
    }
  }
}

/**
 * Return a `Command` to transform selected text.
 *
 * @param   {TransformText} transform The transformation to be applied to the
 *                                    selected text.
 *
 * @return  {StateCommand}            A `Command` to transform selected text.
 */
export function transformSelectedText(transform: TransformText): StateCommand {
  return ({ state, dispatch }) => {
    const changes: ChangeSpec[] = [];
    for (const { from, to } of state.selection.ranges.filter((range) => !range.empty)) {
      const selected = {
        text: proseText(state, from, to),
        before: proseText(state, state.doc.lineAt(from).from, from),
        after: proseText(state, to, state.doc.lineAt(to).to),
        from,
        to,
        state,
      };
      for (const edit of transform(selected)) {
        if (state.sliceDoc(edit.from, edit.to) !== edit.insert) {
          changes.push(edit);
        }
      }
    }

    if (changes.length === 0) {
      return false;
    }
    dispatch(state.update({ changes }));
    return true;
  };
}
