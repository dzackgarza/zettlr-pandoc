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
 * input. A rule that has to look at the whole rest of the document (an
 * environment that is never closed) reads it line by line.
 */

import type { Input } from "@lezer/common";

const FIRST_WINDOW = 2048;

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
  /**
   * The first match of a global pattern at or after `offset`. The pattern
   * matches within a line. This reads the text a window at a time, so a rule
   * that goes far does not take the text apart line by line.
   */
  matchFrom(offset: number, pattern: RegExp): RegExpExecArray | null;
}

/** A complete string as the source of a syntax rule. */
export function stringSource(text: string): LineSource {
  return {
    charAt: offset => text.charAt(offset),
    lineFrom: offset => {
      const newline = text.indexOf("\n", offset);
      return text.slice(offset, newline < 0 ? text.length : newline);
    },
    matchFrom: (offset, pattern) => {
      pattern.lastIndex = offset;
      return pattern.exec(text);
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

  matchFrom(offset: number, pattern: RegExp): RegExpExecArray | null {
    for (let from = offset;;) {
      pattern.lastIndex = from;
      const match = pattern.exec(this.text);
      if (match !== null) {
        // The rule knows the line of the match to its end.
        this.lineFeedFrom(pattern.lastIndex);
        return match;
      }
      // A match can begin in the line that this window cut.
      from = Math.max(from, this.text.lastIndexOf("\n") + 1);
      if (!this.readMore()) {
        this.looked(this.start + this.text.length + 1);
        return null;
      }
    }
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
