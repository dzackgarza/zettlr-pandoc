/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        documentWords, wordResult, isProsePosition, AUTOMATIC_LENGTH
 * CVM-Role:        Autocomplete Plugin
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Completes a word with the words that the document has. The
 *                  syntax tree says what a word is: in prose, the words of the
 *                  prose; in math and code, those of the math and code. An
 *                  address, a key, an attribute or encoded data has none.
 *
 *                  The rules are those of the word completion of LibreOffice
 *                  Writer. A list opens by itself after three letters, and it
 *                  offers a word of the prose from eight letters on: a shorter
 *                  one is typed sooner than chosen.
 *
 * END HEADER
 */

import type {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
} from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { withCompletionSource } from "./completion-presentation";

/** The letters after which a list of words opens without a request of the author. */
export const AUTOMATIC_LENGTH = 3;

/** The letters from which on a word of the prose is worth an entry. */
const PROSE_WORD_LENGTH = 8;

/** The part of a document around the cursor whose words count: that of CodeMirror's `completeAnyWord`. */
const RANGE = 50_000;

/** Math, TeX, code and front matter. */
const SOURCE = new Set([
  "CodeBlock",
  "FencedCode",
  "InlineCode",
  "RawBlock",
  "RawInline",
  "YAMLFrontmatter",
]);

/** What is neither prose nor code: addresses, keys, attributes, tags and comments. */
const MARKUP = new Set([
  "Autolink",
  "Citation",
  "Comment",
  "CommentBlock",
  "FootnoteRefLabel",
  "HTMLBlock",
  "HTMLTag",
  "LinkLabel",
  "PandocAttribute",
  "ProcessingInstruction",
  "ProcessingInstructionBlock",
  "URL",
  "ZknLinkContent",
  "ZknTag",
]);

/** A word of the prose, up to a space or a mark of punctuation on each side. */
const PROSE_WORD =
  /(?<=^|[\s\p{Ps}\p{Pi}\p{Pd}"'*_])\p{L}(?:[\p{L}\p{M}'’]*[\p{L}\p{M}])?(?=$|[\s\p{Pe}\p{Pf}\p{Pd}"'*_.,;:!?])/gu;
/** A name in math or code. */
const SOURCE_WORD = /(?<![\p{L}\p{N}_\\])[\p{L}_][\p{L}\p{M}\p{N}_]*/gu;

type Place = "prose" | "source" | "markup";

function placeOf(state: EditorState, pos: number): Place {
  for (let node = syntaxTree(state).resolveInner(pos, -1); ; node = node.parent!) {
    if (SOURCE.has(node.name)) {
      return "source";
    }
    if (MARKUP.has(node.name)) {
      return "markup";
    }
    if (node.parent === null) {
      return "prose";
    }
  }
}

/** Whether the author writes prose at a place, and no math, code, address or key. */
export function isProsePosition(state: EditorState, pos: number): boolean {
  return placeOf(state, pos) === "prose";
}

/** The words around a place that stand where the author types: in prose, or in math and code. */
function wordsAround(state: EditorState, pos: number, place: "prose" | "source"): Set<string> {
  const from = state.doc.lineAt(Math.max(0, pos - RANGE / 2)).from;
  const to = Math.min(state.doc.length, pos + RANGE / 2);
  const text = state.sliceDoc(from, to);
  const words = new Set<string>();
  const read = (start: number, end: number): void => {
    for (const { 0: word, index } of text
      .slice(Math.max(0, start - from), Math.max(0, end - from))
      .matchAll(place === "prose" ? PROSE_WORD : SOURCE_WORD)) {
      const at = Math.max(from, start) + index;
      // The word at the cursor is the one that the author completes.
      if (
        (at > pos || at + word.length < pos) &&
        (place === "source" || word.length >= PROSE_WORD_LENGTH)
      ) {
        words.add(word);
      }
    }
  };
  let proseFrom = from;
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      const isSource = SOURCE.has(node.name);
      if (!isSource && !MARKUP.has(node.name)) {
        return true;
      }
      if (place === "prose") {
        read(proseFrom, node.from);
        proseFrom = node.to;
      } else if (isSource) {
        read(node.from, Math.min(to, node.to));
      }
      return false;
    },
  });
  if (place === "prose") {
    read(proseFrom, to);
  }
  return words;
}

/**
 * The entries for a word that the author types, for as long as the text after
 * `from` matches `validFor`. An entry that is already written completes
 * nothing, so it is absent, and the list closes when no other one fits.
 */
export function wordResult(
  from: number,
  written: string,
  options: readonly Completion[],
  validFor: RegExp,
): CompletionResult {
  const typed = written.toLocaleLowerCase();
  return {
    from,
    options: options.filter(({ label }) => label.toLocaleLowerCase() !== typed),
    update(_current, start, end, { state }) {
      const text = state.sliceDoc(start, end);
      return validFor.test(text) ? wordResult(start, text, options, validFor) : null;
    },
  };
}

/** The word before the cursor, where a list of words may open. */
export function wordBefore(
  ctx: CompletionContext,
  word: RegExp,
): { from: number; text: string } | null {
  const typed = ctx.matchBefore(word);
  return typed === null || (!ctx.explicit && typed.text.length < AUTOMATIC_LENGTH) ? null : typed;
}

/** The words of the document that start with the typed letters. */
export const documentWords: CompletionSource = (ctx) => {
  const place = placeOf(ctx.state, ctx.pos);
  if (place === "markup") {
    return null;
  }
  const typed = wordBefore(
    ctx,
    place === "prose"
      ? /(?<![\p{L}\p{M}\p{N}_\\@#/])\p{L}[\p{L}\p{M}'’]*$/u
      : /(?<![\p{L}\p{N}_\\])[\p{L}_][\p{L}\p{M}\p{N}_]*$/u,
  );
  if (typed === null) {
    return null;
  }
  const start = typed.text.toLocaleLowerCase();
  const options = [...wordsAround(ctx.state, ctx.pos, place)]
    .filter((word) => word.toLocaleLowerCase().startsWith(start))
    .map((label) => withCompletionSource({ label, type: "text", boost: -20 }, "Buffer"));
  return wordResult(typed.from, typed.text, options, /^[\p{L}\p{M}\p{N}_'’]*$/u);
};
