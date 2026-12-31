/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        proseText and the characters that stand for what is not prose
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The text of a document as a transformation sees it: the prose, and
 *                  one sign in the place of each character that is not prose.
 *
 * END HEADER
 */

import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNodeRef, Tree } from "@lezer/common";
import { MARKUP_NODES, SOURCE_NODES } from "../../util/not-prose";

/**
 * In the place of each character of a formula, code, raw TeX, a citation, an
 * address, a label, an attribute or the front matter.
 */
export const OBJECT = "\uFFFC";

/**
 * In the place of each character of a mark inside a line, such as that of an
 * emphasis. It is WORD JOINER, which divides no word: the word of
 * `un**believ**able` is one.
 */
export const INLINE_MARK = "\u2060";

/** In the place of a line break that Pandoc prints: one after `\\`, or beside a displayed formula. */
export const HARD_BREAK = "\u2028";

/** In the place of a line break between two blocks. */
export const BLOCK_BREAK = "\u2029";

/** In the place of each character of the mark of a block, such as that of a list or a table. */
export const BLOCK_MARK = "\f";

const INLINE_MARKS = new Set([
  "EmphasisMark",
  "HighlightMark",
  "HTMLTag",
  "LinkMark",
  "PandocSpanMark",
  "StrikethroughMark",
  "SubscriptMark",
  "SuperscriptMark",
  "ZknLinkMark",
  "ZknLinkPipe",
]);

const BLOCK_MARKS = new Set([
  "FootnoteRefLabel",
  "HeaderMark",
  "HorizontalRule",
  "ListMark",
  "PandocDivInfo",
  "PandocDivMark",
  "TaskMarker",
]);

/** Other text that Pandoc does not print as it stands. */
const OBJECTS = new Set(["Entity", "Escape", "LinkReference"]);

/** The blocks whose line breaks are spaces to Pandoc. */
const WRAPPED_BLOCKS = new Set(["Paragraph", "SetextHeading1", "SetextHeading2", "Task"]);

/**
 * A line that begins a block to Pandoc, though the syntax tree has it in the
 * paragraph before: an item of a list with letters, Roman numerals or `(@)`, a
 * definition, or a line of a line block.
 */
const PANDOC_BLOCK_LINE =
  /^[ \t]*(?:\((?:[a-z]+|\d+|#|@[\w-]*)\)|(?:[a-z]|(?=[ivxlc])(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})|\d+|#)[.)]|[:~|])\s/i;

/** The line under the head of a table without bars, which the syntax tree has in a paragraph. */
const PANDOC_TABLE_LINE = /^[ \t]*-+(?: +-+)+[ \t]*$/m;

/** The syntax tree of the document up to a place. A command of the author waits for it. */
export function syntaxTreeTo(state: EditorState, upTo = state.doc.length): Tree {
  const tree = ensureSyntaxTree(state, upTo, Number.POSITIVE_INFINITY);
  if (tree === null) {
    throw new Error("The editor has no parser for its document.");
  }
  return tree;
}

/** The labels, in lower case, that the document gives an address with `[label]: address`. */
function definedLabels(state: EditorState): Set<string> {
  const labels = new Set<string>();
  syntaxTreeTo(state).iterate({
    enter({ name, node }) {
      const label = name === "LinkReference" ? node.getChild("LinkLabel") : null;
      if (label !== null) {
        labels.add(state.sliceDoc(label.from, label.to).toLowerCase());
      }
    },
  });
  return labels;
}

/**
 * The text of a range, with one of the signs above in the place of each
 * character that is not prose. Each other character stands at its place in the
 * document, so a place in this text is one in the document.
 */
export function proseText(state: EditorState, from: number, to: number): string {
  const tree = syntaxTreeTo(state, state.doc.lineAt(to).to);
  const text = state.sliceDoc(from, to).split("");
  let labels: Set<string> | undefined;

  const put = (sign: string, start: number, end: number): void => {
    text.fill(sign, Math.max(0, start - from), Math.max(0, end - from));
  };
  const restore = ({ from: start, to: end }: { from: number; to: number }): void => {
    for (let pos = Math.max(from, start); pos < Math.min(to, end); pos++) {
      text[pos - from] = state.sliceDoc(pos, pos + 1);
    }
  };
  const putBreaks = (sign: string, start: number, end: number): void => {
    for (let pos = Math.max(from, start); pos < Math.min(to, end); pos++) {
      if (text[pos - from] === "\n") {
        text[pos - from] = sign;
      }
    }
  };

  putBreaks(BLOCK_BREAK, from, to);
  tree.iterate({ from, to, enter: read });
  return text.join("");

  function read(ref: SyntaxNodeRef): boolean {
    const { name, from: start, to: end } = ref;
    if (BLOCK_MARKS.has(name)) {
      put(BLOCK_MARK, start, end);
      return false;
    }
    if (INLINE_MARKS.has(name)) {
      if (text[start - from] !== OBJECT) {
        put(INLINE_MARK, start, end);
      }
      return false;
    }
    if (OBJECTS.has(name) || SOURCE_NODES.has(name) || MARKUP_NODES.has(name)) {
      put(OBJECT, start, end);
      if (isDisplayed(ref)) {
        readBreaksAround(ref);
      }
      return false;
    }
    if (WRAPPED_BLOCKS.has(name)) {
      readLines(start, end);
    } else if (name === "HardBreak" && state.sliceDoc(start, start + 1) === "\\") {
      put(OBJECT, start, end);
      putBreaks(HARD_BREAK, end - 1, end);
    } else if (name === "QuoteMark") {
      put(" ", start, end);
    } else if (name === "Table") {
      // The spaces and the bars are of the form of the table.
      put(BLOCK_MARK, start, end);
    } else if (name === "TableCellLine" || (name === "TableCell" && !hasLines(ref))) {
      restore(ref);
    } else if (name === "Footnote" && state.sliceDoc(start, start + 2) === "[^") {
      put(OBJECT, start, end);
      return false;
    } else if (name === "Link" || name === "Image") {
      readLink(ref);
    }
    return true;
  }

  function hasLines({ node }: SyntaxNodeRef): boolean {
    return node.getChild("TableCellLine") !== null;
  }

  /** The line breaks of a paragraph, except those that divide blocks to Pandoc. */
  function readLines(start: number, end: number): void {
    if (PANDOC_TABLE_LINE.test(state.sliceDoc(start, end))) {
      return;
    }
    for (let line = state.doc.lineAt(start); line.to < end; line = state.doc.lineAt(line.to + 1)) {
      const next = state.doc.lineAt(line.to + 1);
      if (line.to >= from && line.to < to && !PANDOC_BLOCK_LINE.test(next.text)) {
        text[line.to - from] = "\n";
      }
    }
  }

  /** A link without its address, its title and the label that finds them. */
  function readLink({ node, from: start, to: end }: SyntaxNodeRef): void {
    const close = node.getChildren("LinkMark").at(1);
    const label = node.getChild("LinkLabel");
    const isShort = label === null || label.to - label.from === "[]".length;
    if (close === undefined) {
      return;
    }
    if (isShort && node.getChild("URL") === null) {
      const written = state.sliceDoc(node.name === "Image" ? start + 1 : start, close.to);
      labels ??= definedLabels(state);
      if (labels.has(written.toLowerCase())) {
        put(OBJECT, start, end);
        return;
      }
    }
    put(OBJECT, close.from, end);
  }

  /** Whether an object stands in lines of its own in the output. */
  function isDisplayed({ name, from: start, to: end }: SyntaxNodeRef): boolean {
    return (
      (name === "InlineCode" && state.sliceDoc(start, start + 2) === "$$") ||
      (name === "RawInline" && state.doc.lineAt(start).to < end)
    );
  }

  /** The line breaks beside a displayed formula, and after its label. */
  function readBreaksAround({ node, from: start, to: end }: SyntaxNodeRef): void {
    const label = node.nextSibling?.name === "PandocAttribute" ? node.nextSibling.to : end;
    const before = state.doc.lineAt(start);
    const after = state.doc.lineAt(label);
    if (/^[\s>]*$/.test(state.sliceDoc(before.from, start))) {
      putBreaks(HARD_BREAK, before.from - 1, before.from);
    }
    if (state.sliceDoc(label, after.to).trim() === "") {
      putBreaks(HARD_BREAK, after.to, after.to + 1);
    }
  }
}
