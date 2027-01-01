/**
 * Lookahead over the block input.
 *
 * A Lezer BlockParser cannot roll BlockContext back after `nextLine()`, so a
 * Pandoc rule that needs lookahead reads the input ahead of the context. As
 * `InputStream.peek` of @lezer/lr, a rule asks for one position after the
 * other, the input is read when a position is asked for, and the context
 * keeps how far the rule looked: a node whose parse looked past its end has
 * that distance in `NodeProp.lookAhead`, and an incremental parse uses the
 * node again only when the text that it looked at did not change.
 *
 * This interface has no read to the end of the input and no length of the
 * input. A rule whose end can be anywhere in the rest of the document (an
 * environment or a group that is not closed yet) uses `find`. As the tree of
 * bracket pairs in VS Code (`bracketPairsTree`), `find` does not read the
 * unchanged text again after each edit: what a piece of the document does to
 * the search is kept with the piece, and a piece is read only when it is new or
 * when the end is in it.
 */

import type { Input } from "@lezer/common";

const FIRST_WINDOW = 2048;

/** A run of whole lines of the input. */
export interface InputPiece {
  from: number;
  to: number;
  /** The same object in each version of the document that has this text here or elsewhere. */
  key: object;
}

/** An input that knows which parts of its text it shares with other versions of it. */
export interface PiecedInput extends Input {
  /** The pieces from the one with the position `from` to the end of the input. */
  pieces(from: number): Iterable<InputPiece>;
}

/** What a search needs to know of a piece, read one time for each piece. */
export class PieceNotes<Note> {
  private readonly kept = new WeakMap<object, Note>();

  constructor(private readonly read: (text: string) => Note) {}

  of(key: object, text: () => string): Note {
    let note = this.kept.get(key);
    if (note === undefined) {
      note = this.read(text());
      this.kept.set(key, note);
    }
    return note;
  }
}

/** A search for the end of a construct that may have other ones of its kind in it. */
export interface EndSearch {
  /** Read `text` from `from` on. The end, or else the depth at the end of the text. */
  scan(text: string, from: number, depth: number): { end: number } | { depth: number };
  /** The depth after a piece, or null when the end is in the piece. */
  pass(key: object, text: () => string, depth: number): number | null;
}

export interface InputLine {
  /** Document offset of the first character of the line. */
  from: number;
  /** The line without its line feed. */
  text: string;
  /** Whether the input ends with this line. */
  last: boolean;
}

/** Source that a syntax rule reads character by character. A string is one. */
export interface CharSource {
  /** The code unit at `offset`, or "" after the end of the source. */
  charAt(offset: number): string;
}

/** Source that a syntax rule also reads line by line. */
export interface LineSource extends CharSource {
  /** The text from `offset` to the end of its line, without the line feed. */
  lineFrom(offset: number): string;
  /** The end that the search finds for the construct that opens at `offset`. */
  find(offset: number, search: EndSearch): number | null;
}

/** A complete string as the source of a syntax rule. */
export function stringSource(text: string): LineSource {
  return {
    charAt: offset => text.charAt(offset),
    lineFrom: offset => {
      const newline = text.indexOf("\n", offset);
      return text.slice(offset, newline < 0 ? text.length : newline);
    },
    find: (offset, search) => {
      const result = search.scan(text, offset, 0);
      return "end" in result ? result.end : null;
    },
  };
}

/** The input from the document offset `start` on. Offsets are relative to it. */
export class Lookahead implements LineSource {
  private text = "";
  private window = FIRST_WINDOW;

  constructor(
    private readonly input: Input,
    readonly start: number,
    /** Called with the document offset after the last position a rule asked for. */
    private readonly looked: (to: number) => void,
  ) {}

  /** Read the next window. False when the input has no more text. */
  private readMore(): boolean {
    const from = this.start + this.text.length;
    if (from >= this.input.length) return false;
    this.text += this.input.read(from, Math.min(this.input.length, from + this.window));
    this.window *= 2;
    return true;
  }

  charAt(offset: number): string {
    this.looked(this.start + offset + 1);
    while (offset >= this.text.length) {
      if (!this.readMore()) return "";
    }
    return this.text.charAt(offset);
  }

  lineFrom(offset: number): string {
    const newline = this.lineFeedFrom(offset);
    return this.text.slice(offset, newline < 0 ? this.text.length : newline);
  }

  find(offset: number, search: EndSearch): number | null {
    let depth = 0;
    let first = true;
    for (const piece of inputPieces(this.input, this.start + offset)) {
      if (!first) {
        const text = () => this.input.read(piece.from, piece.to);
        const after = search.pass(piece.key, text, depth);
        if (after !== null) {
          depth = after;
          continue;
        }
      }
      const from = first ? this.start : piece.from;
      const text = this.input.read(from, piece.to);
      const result = search.scan(text, first ? offset : 0, depth);
      if ("end" in result) {
        // The rule knows the line of the end.
        const newline = text.indexOf("\n", result.end);
        this.looked(newline < 0 ? piece.to + 1 : from + newline + 1);
        return from + result.end - this.start;
      }
      depth = result.depth;
      first = false;
    }
    this.looked(this.input.length + 1);
    return null;
  }

  /** The source between two offsets that a rule has read already. */
  slice(from: number, to: number): string {
    return this.text.slice(from, to);
  }

  /**
   * The physical lines that start at or after `offset`. Text that ends with a
   * line feed has an empty last line, as with `split("\n")`.
   */
  *lines(offset = 0): Generator<InputLine> {
    for (let from = offset;;) {
      const newline = this.lineFeedFrom(from);
      const last = newline < 0;
      yield {
        from: this.start + from,
        text: this.text.slice(from, last ? this.text.length : newline),
        last,
      };
      if (last) return;
      from = newline + 1;
    }
  }

  private lineFeedFrom(offset: number): number {
    let newline = this.text.indexOf("\n", offset);
    while (newline < 0) {
      const searched = Math.max(offset, this.text.length);
      if (!this.readMore()) {
        this.looked(this.start + this.text.length + 1);
        return -1;
      }
      newline = this.text.indexOf("\n", searched);
    }
    this.looked(this.start + newline + 1);
    return newline;
  }
}

function inputPieces(input: Input, from: number): Iterable<InputPiece> {
  return "pieces" in input ? (input as PiecedInput).pieces(from) : windows(input, from);
}

/**
 * The pieces of an input that knows no pieces: windows of whole lines, each
 * twice as long as the one before it. None of them is the same in another
 * version of the document.
 */
function* windows(input: Input, start: number): Generator<InputPiece> {
  let from = start;
  let size = FIRST_WINDOW;
  do {
    let to = Math.min(input.length, from + size);
    while (to < input.length) {
      const chunk = input.chunk(to);
      const newline = chunk.indexOf("\n");
      to += newline < 0 ? Math.max(1, chunk.length) : newline + 1;
      if (newline >= 0) break;
    }
    yield { from, to, key: {} };
    from = to;
    size *= 2;
  } while (from < input.length);
}
