/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        toggleInlineMarkup
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Puts marks such as `**` around a text, or takes them away,
 *                  by the syntax tree of the document.
 *
 * END HEADER
 */

import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type StateCommand,
} from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { MARKUP_NODES, SOURCE_NODES } from "../util/not-prose";
import {
  BLOCK_BREAK,
  BLOCK_MARK,
  INLINE_MARK,
  OBJECT,
  proseText,
  syntaxTreeTo,
} from "./transforms/prose-text";

/** A kind of formatting: its marks, and its node in the syntax tree. */
export interface InlineMarkup {
  node:
    | "Comment"
    | "Emphasis"
    | "HighlightContent"
    | "InlineCode"
    | "PandocSpan"
    | "Strikethrough"
    | "StrongEmphasis";
  start: string;
  end: string;
}

interface Range {
  from: number;
  to: number;
}

/** A text that has the formatting, with the place of its content. */
interface FormattedText extends Range {
  content: Range;
}

interface Toggled {
  changes: ChangeSpec;
  range: SelectionRange;
}

/** The blocks that hold no formatted text. */
const PLAIN_BLOCKS = new Set([
  "CodeBlock",
  "CommentBlock",
  "FencedCode",
  "HTMLBlock",
  "RawBlock",
  "YAMLFrontmatter",
]);

/** The nodes that take their marks as a whole. */
const OBJECTS = new Set([...SOURCE_NODES, ...MARKUP_NODES, "Footnote", "Image", "Link"]);

/**
 * Gives the selected text a formatting, or takes it away when all of the text
 * has it, as LibreOffice Writer does.
 *
 * - A caret inside a word stands for the word, and stays at its letter. A
 *   formula, a citation or another such object counts as one word.
 * - A caret elsewhere gets a pair of marks for the text that comes next. At an
 *   end of a formatted text it goes to the other side of the marks.
 * - Text in the middle of a formatted one loses its formatting alone.
 * - Marks stand within one block, beside a letter, and do not cross other
 *   marks, because Pandoc reads them nowhere else.
 */
export function toggleInlineMarkup(markup: InlineMarkup): StateCommand {
  return ({ state, dispatch }) => {
    const document = new MarkedDocument(state, markup);
    const toggled = state.changeByRange((range) =>
      range.empty ? document.toggleAtCaret(range.head) : document.toggleSelection(range),
    );
    dispatch(state.update(toggled));
    return true;
  };
}

/** The document, as one kind of formatting sees it. */
class MarkedDocument {
  private readonly tree: Tree;

  constructor(
    private readonly state: EditorState,
    private readonly markup: InlineMarkup,
  ) {
    const end = Math.max(...state.selection.ranges.map(({ to }) => to));
    this.tree = syntaxTreeTo(state, state.doc.lineAt(end).to);
  }

  toggleAtCaret(caret: number): Toggled {
    const { start, end } = this.markup;
    const place = { from: caret, to: caret };
    const texts = this.formattedTexts(place);
    for (const { from, to, content } of texts) {
      for (const [side, other] of [
        [from, content.from],
        [content.from, from],
        [content.to, to],
        [to, content.to],
      ]) {
        if (caret === side) {
          return { changes: [], range: EditorSelection.cursor(other) };
        }
      }
    }
    // An empty pair is no node of the syntax tree.
    const pair = { from: caret - start.length, to: caret + end.length };
    if (pair.from >= 0 && this.state.sliceDoc(pair.from, pair.to) === start + end) {
      return { changes: pair, range: EditorSelection.cursor(pair.from) };
    }

    const word = this.wordAround(caret);
    if (word === null && texts.length === 0) {
      return {
        changes: { from: caret, insert: start + end },
        range: EditorSelection.cursor(caret + start.length),
      };
    }
    const changes = texts.length > 0 ? this.unformat(word ?? place) : this.format(word ?? place);
    // Without a word, the caret stands between the two parts that stay formatted.
    const isAfterPart = /\S/.test(this.state.sliceDoc(caret - 1, caret));
    return {
      changes,
      range: EditorSelection.cursor(
        this.state.changes(changes).mapPos(caret, word === null && isAfterPart ? 1 : -1),
      ),
    };
  }

  toggleSelection(range: SelectionRange): Toggled {
    const parts = this.selectedParts(range);
    const isFormatted = parts.every((part) => this.isFormatted(part));
    const changes = parts.flatMap((part) =>
      isFormatted ? this.unformat(part) : this.format(part),
    );
    const changeSet = this.state.changes(changes);
    const from = changeSet.mapPos(parts[0].from, 1);
    const to = changeSet.mapPos(parts[parts.length - 1].to, -1);
    return { changes, range: EditorSelection.range(from, Math.max(from, to)) };
  }

  /** The marks go around the text, and the marks inside of it go away. */
  private format(part: Range): ChangeSpec[] {
    const whole = this.withWholeNodes(part);
    const texts = this.formattedTexts(whole);
    return [
      ...texts.flatMap(marksOf),
      ...this.marksAround(
        {
          from: Math.min(whole.from, ...texts.map(({ from }) => from)),
          to: Math.max(whole.to, ...texts.map(({ to }) => to)),
        },
        this.markup.start,
        this.markup.end,
      ),
    ];
  }

  /** The text loses the marks, and what else stood in the same marks keeps them. */
  private unformat(part: Range): ChangeSpec[] {
    return this.formattedTexts(part).flatMap((text) => {
      const { content } = text;
      const whole = this.withWholeNodes(part, content);
      const [opening, closing] = marksOf(text).map(({ from, to }) => this.state.sliceDoc(from, to));
      const rests = [
        { from: content.from, to: clamp(whole.from, content) },
        { from: clamp(whole.to, content), to: content.to },
      ];
      return [
        ...marksOf(text),
        ...rests
          .filter((rest) => this.hasText(rest))
          .flatMap((rest) => this.marksAround(this.trimmed(rest), opening, closing)),
      ];
    });
  }

  private marksAround({ from, to }: Range, opening: string, closing: string): ChangeSpec[] {
    // Pandoc reads `_` beside a letter as a part of the word.
    const beside = this.state.sliceDoc(Math.max(0, from - 1), from) + this.state.sliceDoc(to, to + 1);
    const mark = (text: string): string =>
      /^_+$/.test(text) && /[\p{L}\p{N}]/u.test(beside) ? "*".repeat(text.length) : text;
    return [
      { from, insert: mark(opening) },
      { from: to, insert: mark(closing) },
    ];
  }

  /** The texts with this formatting that hold or touch a range. */
  private formattedTexts({ from, to }: Range): FormattedText[] {
    const texts: FormattedText[] = [];
    this.tree.iterate({
      from: Math.max(0, from - 1),
      to: Math.min(this.tree.length, to + 1),
      enter: ({ node }) => {
        const content = this.contentOf(node);
        if (content !== null && node.from <= to && node.to >= from) {
          texts.push({ from: node.from, to: node.to, content });
        }
      },
    });
    return texts;
  }

  /** The content of a node that has this formatting. Another node has none. */
  private contentOf({ name, from, to, firstChild, lastChild }: SyntaxNode): Range | null {
    const { node, end } = this.markup;
    const source = this.state.sliceDoc(from, to);
    if (node === "Comment" && (name === "Comment" || name === "CommentBlock")) {
      const [, opening, closing] = /^(<!--\s*).*?(\s*-->)$/s.exec(source) ?? ["", "", ""];
      return { from: from + opening.length, to: to - closing.length };
    }
    if (name !== node) {
      return null;
    }
    if (node === "PandocSpan") {
      return source.endsWith(end) ? { from: from + "[".length, to: to - end.length } : null;
    }
    // A formula is a node of code, too.
    if (firstChild === null || lastChild === null || (node === "InlineCode" && source[0] !== "`")) {
      return null;
    }
    return { from: firstChild.to, to: lastChild.from };
  }

  /** Whether all text of a range has this formatting. */
  private isFormatted(part: Range): boolean {
    let at = part.from;
    let isPlain = this.formattedTexts(part).every(({ from, to }) => to <= part.from || from >= part.to);
    for (const { from, to } of this.formattedTexts(part)) {
      isPlain ||= this.hasText({ from: at, to: clamp(from, { from: at, to: part.to }) });
      at = Math.max(at, to);
    }
    return !isPlain && !this.hasText({ from: at, to: part.to });
  }

  /** The word or the object around a caret. A word that begins or ends there is not around it. */
  private wordAround(caret: number): Range | null {
    const line = this.state.doc.lineAt(caret);
    const text = this.read(line, caret);
    const at = caret - line.from;
    if (text[at - 1] === OBJECT && text[at] === OBJECT) {
      return this.objectAround(caret);
    }
    const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
    const word = at < text.length ? segmenter.segment(text).containing(at) : undefined;
    if (word?.isWordLike !== true) {
      return null;
    }
    // The segment can begin or end with marks.
    const start = word.segment.search(NO_INLINE_MARK);
    const from = line.from + word.index + start;
    const to = from + word.segment.slice(start).replace(INLINE_MARKS_AT_END, "").length;
    return from < caret && caret < to ? { from, to } : null;
  }

  /** The formula, the citation or the link whose source holds a caret. */
  private objectAround(caret: number): Range {
    let object = this.tree.resolveInner(caret);
    for (let { parent } = object; parent !== null; { parent } = parent) {
      if (OBJECTS.has(parent.name)) {
        object = parent;
      }
    }
    return { from: object.from, to: object.to };
  }

  /** The parts of a selection that can have marks around them: one for each block. */
  private selectedParts(range: SelectionRange): Range[] {
    if (this.isVerbatim(range.from)) {
      return [this.trimmed(range)];
    }
    const text = proseText(this.state, range.from, range.to);
    const parts = Array.from(text.matchAll(TEXT_OF_BLOCK), ({ 0: { length }, index }) => ({
      from: range.from + index,
      to: range.from + index + length,
    })).filter((part) => this.hasText(part) && !this.isInPlainBlock(part.from));
    return parts.length === 0 ? [range] : parts.map((part) => this.trimmed(part));
  }

  /** The smallest range that holds a part and crosses no node, in a formatted text. */
  private withWholeNodes(part: Range, content?: Range): Range {
    let { from, to } = part;
    this.tree.iterate({
      from,
      to,
      enter: (node) => {
        const holds = node.from <= from && node.to >= to;
        const isInContent =
          content !== undefined && node.from >= content.from && node.to <= content.to;
        const crosses = !holds && node.from < to && node.to > from;
        if (crosses || (holds && isInContent && node.from < node.to)) {
          from = Math.min(from, node.from);
          to = Math.max(to, node.to);
        }
      },
    });
    return { from, to };
  }

  private trimmed({ from, to }: Range): Range {
    const source = this.state.sliceDoc(from, to);
    return source.trim() === ""
      ? { from, to }
      : {
          from: from + source.length - source.trimStart().length,
          to: from + source.trimEnd().length,
        };
  }

  private hasText({ from, to }: Range): boolean {
    return from < to && this.read({ from, to }).replace(NO_TEXT, "") !== "";
  }

  private isInPlainBlock(pos: number): boolean {
    for (let node: SyntaxNode | null = this.tree.resolveInner(pos, 1); node; node = node.parent) {
      if (PLAIN_BLOCKS.has(node.name)) {
        return true;
      }
    }
    return false;
  }

  /** Whether the marks of a place stay as they are written, as in code. */
  private isVerbatim(pos: number): boolean {
    const { node } = this.markup;
    return node === "InlineCode" || node === "Comment" || this.isInPlainBlock(pos);
  }

  /** The text of a range, with the signs of `proseText` where marks are not text. */
  private read({ from, to }: Range, at = from): string {
    return this.isVerbatim(at)
      ? this.state.sliceDoc(from, to)
      : proseText(this.state, from, to);
  }
}

const NO_TEXT = new RegExp(`[\\s${INLINE_MARK}]+`, "g");
const TEXT_OF_BLOCK = new RegExp(`[^${BLOCK_BREAK}${BLOCK_MARK}]+`, "g");
const NO_INLINE_MARK = new RegExp(`[^${INLINE_MARK}]`);
const INLINE_MARKS_AT_END = new RegExp(`${INLINE_MARK}+$`);

function marksOf({ from, to, content }: FormattedText): [Range, Range] {
  return [
    { from, to: content.from },
    { from: content.to, to },
  ];
}

function clamp(pos: number, { from, to }: Range): number {
  return Math.min(to, Math.max(from, pos));
}
