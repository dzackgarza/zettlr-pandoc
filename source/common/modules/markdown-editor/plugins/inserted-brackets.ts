/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        insertedBrackets
 * CVM-Role:        Extension
 * License:         GNU GPL v3
 *
 * Description:     Closes brackets as they are opened, and gives way to the
 *                  bracket that is then typed. CodeMirror's `closeBrackets`
 *                  opens the pairs. It knows a bracket it inserted only while
 *                  the caret stays on that line and only by the same letter, so
 *                  a pair that spans lines, a half-open interval and a TeX
 *                  delimiter kept a bracket that nobody typed.
 *
 *                  An inserted bracket is remembered here until the caret
 *                  leaves the pair, as VS Code does it, and it is a guess, like
 *                  the grey bracket of MathQuill:
 *
 *                  - The same bracket typed takes its place, also across the
 *                    white space before it (`electric-pair-skip-whitespace` of
 *                    GNU Emacs).
 *                  - In text and TeX, `)` takes the place of an inserted `]` and
 *                    the reverse: `[a, b)`.
 *                  - `\[`, `\(` and `\{` close with `\]`, `\)` and `\}`.
 *                  - The closing tag that the HTML mode adds to `<div>` gives
 *                    way to a typed `</div>` in the same way.
 *
 * END HEADER
 */

import { closeBrackets } from "@codemirror/autocomplete";
import { autoCloseTags } from "@codemirror/lang-html";
import {
  type ChangeSpec,
  codePointSize,
  EditorSelection,
  type EditorState,
  type Extension,
  Facet,
  MapMode,
  type SelectionRange,
  StateField,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { withoutAmounts } from "../util/construct-at";
import { isMathPosition } from "../util/is-math-position";
import { nodeAtPos } from "../util/node-in-selection";

/** A bracket or a closing tag the editor inserted, and where the text between the pair starts. */
interface InsertedBracket {
  inside: number;
  from: number;
  to: number;
}

const CLOSERS: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "\\(": "\\)",
  "\\[": "\\]",
  "\\{": "\\}",
  '"': '"',
  "'": "'",
};

/** The opener that a closer of an interval belongs to. */
const INTERVAL_OPENERS: Readonly<Record<string, string>> = { ")": "(", "]": "[" };

/** The letters before which CodeMirror closes a bracket. */
const BEFORE = /^(?:$|[\s)\]}:;>])/u;

/** White space, and the quote marks that open the lines of a block quote. */
const BLANK = /^[ \t]*(?:\n[ \t>]*)*$/u;

/** The tag that a `>` closes, and the name in it that a closed tag before it repeats. */
const CLOSING_TAG = /<\/([^\s<>/]+)(?:>(\1))?$/u;

/** The delimiters of TeX that take any bracket or a point: `\left[ 0, 1 \right.` */
const LEFT = /\\(?:left|[bB]igg?l?)\s*\\?$/u;
const RIGHT = /\\(?:right|[bB]igg?r)$/u;

/** Nodes of Markdown whose brackets are those of another language. */
const CODE = ["InlineCode", "FencedCode", "CodeText", "CodeBlock", "YAMLFrontmatter", "HTMLBlock"];

/** Whether the brackets of the document are those of prose and TeX. */
const textBrackets = Facet.define<boolean, boolean>({ combine: (values) => values.includes(true) });

function isText(state: EditorState, pos: number): boolean {
  return (
    state.facet(textBrackets) &&
    (isMathPosition(state, pos) || nodeAtPos(pos, syntaxTree(state), CODE, -1) === null)
  );
}

/** Whether an odd number of backslashes ends the text before the position. */
function isEscaped(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  return (/\\*$/u.exec(line.text.slice(0, pos - line.from))?.[0].length ?? 0) % 2 === 1;
}

function mapped(bracket: InsertedBracket, { changes }: Transaction): InsertedBracket[] {
  const inside = changes.mapPos(bracket.inside, -1, MapMode.TrackBefore);
  const from = changes.mapPos(bracket.from, 1, MapMode.TrackAfter);
  const to = changes.mapPos(bracket.to, -1, MapMode.TrackBefore);
  return inside === null || from === null || to === null ? [] : [{ inside, from, to }];
}

/** The pairs a transaction inserted around its carets. */
function insertedPairs(tr: Transaction): InsertedBracket[] {
  // The HTML mode completes a tag once its `>` or `</` is typed.
  const tag = tr.isUserEvent("input.complete");
  if (!tr.docChanged || !(tag || tr.isUserEvent("input.type"))) {
    return [];
  }
  const pairs: InsertedBracket[] = [];
  tr.changes.iterChanges((_fromA, _toA, from, to, inserted) => {
    const text = inserted.toString();
    for (const { empty, head } of tr.newSelection.ranges) {
      if (tag) {
        if (empty && head === from && text.startsWith("</")) {
          pairs.push({ inside: head, from: head, to });
        }
      } else if (empty && head > from && head < to) {
        const closer = text.slice(head - from);
        const opener = closer.startsWith("\\")
          ? tr.newDoc.sliceString(head - 2, head)
          : text.slice(0, head - from);
        if (CLOSERS[opener] === closer) {
          pairs.push({ inside: head, from: head, to });
        }
      }
    }
  });
  return pairs;
}

/** The inserted brackets whose pair holds a caret, the innermost first. */
const insertedBracketsField = StateField.define<readonly InsertedBracket[]>({
  create: () => [],
  update(brackets, tr) {
    if (!tr.docChanged && tr.selection === undefined) {
      return brackets;
    }
    const { ranges } = tr.newSelection;
    return [
      ...insertedPairs(tr),
      ...brackets
        .flatMap((bracket) => mapped(bracket, tr))
        .filter(({ inside, from }) => ranges.some(({ head }) => head >= inside && head <= from)),
    ];
  },
});

interface Edit {
  range: SelectionRange;
  changes: ChangeSpec;
}

/** Puts the text over a part of the document, with the caret after `before`. */
function put(from: number, to: number, before: string, after = ""): Edit {
  return {
    range: EditorSelection.cursor(from + before.length),
    changes: { from, to, insert: before + after },
  };
}

function inserted(state: EditorState, bracket: InsertedBracket): string {
  return state.sliceDoc(bracket.from, bracket.to);
}

/** Whether an opener in the text still waits for a closer. */
function isOpen(text: string, opener: string, closer: string): boolean {
  let depth = 0;
  for (const letter of text) {
    if (letter === opener) {
      depth++;
    } else if (letter === closer && depth > 0) {
      depth--;
    }
  }
  return depth > 0;
}

/** Closes a delimiter of TeX, or a bracket right before a delimiter's closer. */
function open(state: EditorState, head: number, letter: string): Edit | null {
  const next = state.sliceDoc(head, head + 1);
  const beforeInserted = state
    .field(insertedBracketsField)
    .some((bracket) => bracket.from === head);
  if (!BEFORE.test(next) && !beforeInserted) {
    return null;
  }
  if (isEscaped(state, head)) {
    return put(head, head, letter, CLOSERS[`\\${letter}`]);
  }
  // CodeMirror has no pair before a backslash.
  return next === "\\" ? put(head, head, letter, CLOSERS[letter]) : null;
}

/** The text of the paragraph before the position. */
function paragraphBefore(state: EditorState, pos: number): string {
  let line = state.doc.lineAt(pos);
  while (line.number > 1 && line.text.trim() !== "") {
    line = state.doc.line(line.number - 1);
  }
  return state.sliceDoc(line.from, pos);
}

/**
 * The formula before the position, or `null` in prose. The dollar signs are not
 * closed while a formula is typed, so the parser does not know it yet.
 */
function formulaBefore(state: EditorState, pos: number): string | null {
  const parts = withoutAmounts(paragraphBefore(state, pos)).split(/(?<!\\)\$+/u);
  const open = state.facet(textBrackets) && parts.length % 2 === 0;
  return open || isMathPosition(state, pos) ? (parts.at(-1) ?? "") : null;
}

/** Whether a `]` opened an interval in this formula: `]a, b[`. */
function closesReversed(state: EditorState, head: number): boolean {
  let depth = 0;
  let reversed = false;
  for (const letter of formulaBefore(state, head) ?? "") {
    if (letter === "]") {
      reversed = depth === 0;
      depth = Math.max(0, depth - 1);
    } else if (letter === "[" && reversed) {
      reversed = false;
    } else if (letter === "[") {
      depth++;
    }
  }
  return reversed;
}

/** Lets a typed closing tag take the place of the one the editor added. */
function closeTag(state: EditorState, head: number): Edit | null {
  const line = state.doc.lineAt(head);
  const tag = CLOSING_TAG.exec(line.text.slice(0, head - line.from));
  if (tag === null) {
    return null;
  }
  // The editor completed `</`, and the author typed the name as well.
  if (tag[2] !== undefined) {
    return put(head - tag[2].length, head, "");
  }
  let end = head;
  for (const bracket of state.field(insertedBracketsField)) {
    if (head < bracket.inside || !BLANK.test(state.sliceDoc(end, bracket.from))) {
      return null;
    }
    if (inserted(state, bracket) === `${tag[0]}>`) {
      return put(head, bracket.to, ">");
    }
    end = bracket.to;
  }
  return null;
}

/** Lets a typed closer take the place of the inserted one it answers. */
function close(state: EditorState, head: number, letter: string): Edit | null {
  const brackets = state
    .field(insertedBracketsField)
    .filter(({ inside, from }) => head >= inside && head <= from);
  const text = isText(state, head);
  const escaped = text && isEscaped(state, head);
  const typed = escaped ? `\\${letter}` : letter;
  const from = escaped ? head - 1 : head;

  let end = head;
  for (const [index, bracket] of brackets.entries()) {
    if (!BLANK.test(state.sliceDoc(end, bracket.from))) {
      break;
    }
    const closer = inserted(state, bracket);
    const opener = INTERVAL_OPENERS[letter];
    if (closer === typed) {
      return put(from, bracket.to, typed);
    }
    if (!text) {
      break;
    }
    // `[a, b)`
    if (
      index === 0 &&
      !escaped &&
      opener !== undefined &&
      INTERVAL_OPENERS[closer] !== undefined &&
      !isOpen(state.sliceDoc(bracket.inside, head), opener, letter)
    ) {
      return put(head, bracket.to, letter);
    }
    end = bracket.to;
  }
  // An escaped letter is no closer of a plain bracket: `[a\]b]`.
  return escaped && brackets.length > 0 ? put(head, head, letter) : null;
}

/** Drops the closer of `\left[` once `\right` has something else after it. */
function closeDelimiter(state: EditorState, head: number, letter: string): Edit | null {
  if (
    /[a-z]/iu.test(letter) ||
    !RIGHT.test(state.sliceDoc(Math.max(0, head - 6), head)) ||
    !isText(state, head)
  ) {
    return null;
  }
  const bracket = state
    .field(insertedBracketsField)
    .find(({ inside, from }) => head >= inside && head <= from);
  if (
    bracket === undefined ||
    !BLANK.test(state.sliceDoc(head, bracket.from)) ||
    !LEFT.test(state.sliceDoc(Math.max(0, bracket.inside - 12), bracket.inside - 1))
  ) {
    return null;
  }
  return put(head, bracket.to, letter);
}

function typeBracket(state: EditorState, head: number, letter: string): Edit | null {
  const edit = closeDelimiter(state, head, letter);
  if (edit !== null) {
    return edit;
  }
  switch (letter) {
    case ">":
      return closeTag(state, head);
    case ")":
    case "]":
    case "}":
      return close(state, head, letter);
    case "[":
    case "(":
    case "{":
      if (!isText(state, head)) {
        return null;
      }
      return letter === "[" && closesReversed(state, head)
        ? put(head, head, letter)
        : open(state, head, letter);
    case "'":
    case '"':
      // A prime, not a quotation
      return formulaBefore(state, head) !== null
        ? put(head, head, letter)
        : close(state, head, letter);
    default:
      return null;
  }
}

function edited(
  state: EditorState,
  edit: (state: EditorState, head: number) => Edit | null,
): TransactionSpec | null {
  let missing = false;
  const spec = state.changeByRange((range) => {
    const change = range.empty ? edit(state, range.head) : null;
    missing ||= change === null;
    return change ?? { range };
  });
  return missing ? null : { ...spec, scrollIntoView: true };
}

const typedBrackets = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  const { main } = state.selection;
  if (
    view.compositionStarted ||
    state.readOnly ||
    from !== main.from ||
    to !== main.to ||
    text.length === 0 ||
    text.length !== codePointSize(text.codePointAt(0) ?? 0)
  ) {
    return false;
  }
  const spec = edited(state, (current, head) => typeBracket(current, head, text));
  if (spec === null) {
    return false;
  }
  view.dispatch({ ...spec, userEvent: "input.type" });
  return true;
});

/** The TeX delimiter whose empty pair is around the position. */
function emptyDelimiter(state: EditorState, head: number): InsertedBracket | undefined {
  return state
    .field(insertedBracketsField, false)
    ?.find(
      (bracket) =>
        bracket.inside === head &&
        bracket.from === head &&
        inserted(state, bracket).startsWith("\\"),
    );
}

/** Deletes the bracket before the caret together with the one it inserted. */
export const deleteInsertedDelimiter: Command = (view) => {
  const spec = edited(view.state, (state, head) => {
    const bracket = emptyDelimiter(state, head);
    return bracket === undefined ? null : put(head - 1, bracket.to, "");
  });
  if (spec === null || view.state.readOnly) {
    return false;
  }
  view.dispatch({ ...spec, userEvent: "delete.backward" });
  return true;
};

/**
 * Opens a line between the delimiters of an empty formula, as CodeMirror does
 * between brackets. The lines start as the text of their list item or quotation
 * does.
 */
export const openLineInDelimiter: Command = (view) => {
  const spec = edited(view.state, (state, head) => {
    if (emptyDelimiter(state, head) === undefined) {
      return null;
    }
    const line = state.doc.lineAt(head);
    const [, quote, marker] = /^([\s>]*)((?:[-+*]|\d+[.)])\s+)?/u.exec(line.text) ?? [];
    const start = `\n${quote ?? ""}${" ".repeat(marker?.length ?? 0)}`;
    return put(head, head, start, start);
  });
  if (spec === null || view.state.readOnly) {
    return false;
  }
  view.dispatch({ ...spec, userEvent: "input" });
  return true;
};

/** Closes brackets and tags in every document, as the text of a language asks for it. */
export function insertedBrackets(): Extension {
  return [insertedBracketsField, typedBrackets, autoCloseTags, closeBrackets()];
}

/** The brackets of this document are those of prose and TeX. */
export const bracketsOfText = textBrackets.of(true);
