/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        typedPlace, isTypedProse, isFormulaPosition, withoutAmounts
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Whether an author types prose, for each feature that changes text
 *                  without being asked. What is typed in a formula, in TeX, code,
 *                  a comment, a key, an address, an attribute or the line of a
 *                  table is what the file has to hold, letter by letter.
 *
 *                  The syntax tree has such a construct only once its end is
 *                  typed. A grammar of TextMate, by which Visual Studio Code
 *                  keeps such features out of strings and comments (`notIn`),
 *                  is inside a construct from its first sign on. The same
 *                  answer comes here from the parser: a place is in a construct
 *                  if the parser finds one there as soon as its end follows.
 *
 *                  Pandoc has a formula only if a closing dollar sign comes
 *                  before the next blank line, so the one of an amount of money,
 *                  which nobody closes, would hold the rest of its paragraph.
 *
 * END HEADER
 */

import type { EditorState } from "@codemirror/state";
import { language, syntaxTree, syntaxTreeAvailable } from "@dzack/pandoc-editor/language";
import type { Parser, SyntaxNode, Tree } from "@lezer/common";
import { rawLatexEnvironmentAtStart } from "@lezer/markdown";
import { isMathIn, isMathPosition } from "./is-math-position";
import { MARKUP_NODES, SOURCE_NODES } from "./not-prose";

/** The lines of a table, a heading and a rule, which are made of dashes, bars and signs. */
const LINE_NODES: ReadonlySet<string> = new Set(["HeaderMark", "HorizontalRule", "TableDelimiter"]);

/** The dashes that divide the columns of a table, while its rows are still to come. */
const TABLE_LINE = /^[ \t]*-+(?: +-+)+[ \t]*$/;

/** The constructs of whole lines. What is typed at the end of one is still in it. */
const BLOCK_NODES: ReadonlySet<string> = new Set([
  "CodeBlock",
  "CommentBlock",
  "FencedCode",
  "HTMLBlock",
  "ProcessingInstructionBlock",
  "RawBlock",
  "YAMLFrontmatter",
]);

/** A bare address, which Pandoc prints as it stands and the tree does not know. */
const ADDRESS = /(?:\b[a-z][a-z\d+.-]*:\/\/|\bwww\.)\S*$/iu;

/** The name of the outermost construct that holds a part of the range, or the caret if it is empty. */
function constructIn(tree: Tree, from: number, to: number): string | null {
  let construct: string | null = null;
  tree.iterate({
    from,
    to,
    enter(node) {
      if (construct !== null) {
        return false;
      }
      const isConstruct =
        SOURCE_NODES.has(node.name) || MARKUP_NODES.has(node.name) || LINE_NODES.has(node.name);
      const isHere =
        from < to
          ? node.from < to && node.to > from
          : node.from < from && (node.to > from || BLOCK_NODES.has(node.name));
      if (isConstruct && isHere) {
        construct = node.name;
      }
      return !isConstruct;
    },
  });
  return construct;
}

/**
 * The dollar sign of an amount in prose: a number and then a word. TeX prints a
 * formula without the white space in it, so none has a word of letters after
 * its first number: of 700,000 formulas of mathematical notes none had.
 */
const AMOUNT = /(?<![\\$])\$(?=\d[\d.,]*[)\];:?!]*\s+\p{L}{2})/gu;

/** The text with a letter for each dollar sign that begins an amount of money. */
export function withoutAmounts(text: string): string {
  return text.replace(AMOUNT, "x");
}

/** The text of the block before the place, whose first line stands after a blank one. */
function blockBefore(state: EditorState, pos: number): { from: number; text: string } {
  let line = state.doc.lineAt(pos);
  // The white space at the start of a line is that of a list item: the tree knows a code block.
  const lines = [state.sliceDoc(line.from, pos).trimStart()];
  while (line.number > 1) {
    const above = state.doc.line(line.number - 1);
    if (/^[\s>]*$/u.test(above.text)) {
      break;
    }
    line = above;
    lines.unshift(line.text.trimStart());
  }
  return { from: line.from, text: withoutAmounts(lines.join("\n")) };
}

/** The ends that would close what is open in the text, each as it can follow the text. */
function closersOf(text: string): Set<string> {
  const closers = new Set<string>();
  for (const [signs] of text.matchAll(/`+|\$\$?/gu)) {
    // Pandoc closes no formula after white space. No key goes on in a semicolon.
    closers.add(signs.startsWith("$") ? `;${signs}` : signs);
  }
  for (const [opener, closer] of [
    ["\\(", "\\)"],
    ["\\[", "\\]"],
    ["<!--", " -->"],
    ["<?", "?>"],
    ["[[", "]]"],
    ["[", "]"],
    ["](", ")"],
  ]) {
    if (text.includes(opener)) {
      closers.add(closer);
    }
  }
  if (text.includes("<")) {
    closers.add(">").add('">').add("'>").add('"">');
  }
  const depth = text.split("{").length - text.split("}").length;
  for (let braces = "}"; braces.length <= depth; braces += "}") {
    closers.add(braces).add(`"${braces}`).add(`'${braces}`);
  }
  for (const [, environment] of text.matchAll(/\\begin\{([^{}]*)\}/gu)) {
    closers.add(`\n\\end{${environment}}`);
  }
  if (/^:{3}/mu.test(text)) {
    const ends = ["", ...closers].map((closer) => `${closer}\n\n:::`);
    for (const end of ends) {
      closers.add(end);
    }
  }
  if (text.startsWith("---\n")) {
    closers.add("\n---");
  }
  return closers;
}

/**
 * Whether a paragraph before a block begins a TeX environment that has no end
 * yet. Blank lines may stand in it, so the tree has its lines as paragraphs and
 * code, and the search stops at the first block that is neither.
 */
function isInOpenEnvironment(state: EditorState, blockFrom: number): boolean {
  for (
    let container: SyntaxNode | null = syntaxTree(state).resolveInner(blockFrom, -1);
    container !== null;
    container = container.parent
  ) {
    for (
      let block = container.childBefore(blockFrom);
      block?.name === "Paragraph" || block?.name === "CodeBlock";
      block = block.prevSibling
    ) {
      const firstLine = state.sliceDoc(block.from, state.doc.lineAt(block.from).to);
      if (block.name === "Paragraph" && rawLatexEnvironmentAtStart(firstLine) !== null) {
        return true;
      }
    }
  }
  return false;
}

/**
 * The construct that the range is in while it is typed, or the caret if the
 * range is empty: the name of its node in the syntax tree, and `null` in prose.
 */
function constructAt(state: EditorState, parser: Parser, from: number, to: number): string | null {
  const known = constructIn(syntaxTree(state), from, to);
  if (known !== null) {
    return known;
  }
  const line = state.sliceDoc(state.doc.lineAt(from).from, to);
  if (ADDRESS.test(line)) {
    return "URL";
  }
  if (TABLE_LINE.test(line)) {
    return "TableDelimiter";
  }
  const block = blockBefore(state, to);
  // At the caret a letter follows, since an opener right before a closer opens nothing.
  const text = from === to ? `${block.text}x` : block.text;
  for (const closer of closersOf(block.text)) {
    const open = constructIn(parser.parse(text + closer), text.length - (to - from), text.length);
    if (open !== null) {
      return open;
    }
  }
  return isInOpenEnvironment(state, block.from) ? "RawBlock" : null;
}

/**
 * What the author types in the range, or at the caret if it is empty: prose, TeX
 * outside a formula, or something else, whose letters stand for themselves. It
 * is not known in a document of another language, and where the parser has not
 * been yet.
 */
export function typedPlace(
  state: EditorState,
  from: number,
  to = from,
): "prose" | "tex" | "other" | "unknown" {
  const markdown = state.facet(language);
  if (markdown?.name !== "markdown" || !syntaxTreeAvailable(state, to)) {
    return "unknown";
  }
  const construct = constructAt(state, markdown.parser, from, to);
  if (construct === null) {
    return "prose";
  }
  return construct === "RawBlock" || construct === "RawInline" ? "tex" : "other";
}

/** The delimiters of a formula: what opens it, and what closes it after a letter. */
const FORMULA_DELIMITERS: ReadonlyArray<readonly [string, string]> = [
  ["$$", "$$"],
  ["$", "$"],
  ["\\(", "\\)"],
  ["\\[", "\\]"],
];

/**
 * Whether a place is in a formula that the author has begun and not closed yet:
 * a formula ends at the place as soon as its closing delimiter follows there.
 */
function isInOpenFormula(state: EditorState, pos: number): boolean {
  const markdown = state.facet(language);
  if (markdown?.name !== "markdown") {
    return false;
  }
  // The tree has the TeX commands of an open formula as raw TeX of the prose.
  const known = constructIn(syntaxTree(state), pos, pos);
  if (known !== null && known !== "RawInline" && known !== "RawBlock") {
    return false;
  }
  const text = `${blockBefore(state, pos).text}x`;
  return FORMULA_DELIMITERS.some(([opener, closer]) => {
    if (!text.includes(opener)) {
      return false;
    }
    const closed = text + closer;
    return isMathIn(
      markdown.parser.parse(closed).resolveInner(text.length, -1),
      (from, to) => closed.slice(from, to),
      closed.length,
    );
  });
}

/** The last answer of `isFormulaPosition`: each source of completions asks it about the same place. */
let lastFormula: {
  state: WeakRef<EditorState>;
  pos: number;
  answer: boolean;
} | null = null;

/** Whether the author types a formula at a place, closed or not closed yet. */
export function isFormulaPosition(state: EditorState, pos: number): boolean {
  if (lastFormula?.pos !== pos || lastFormula.state.deref() !== state) {
    const answer = isMathPosition(state, pos) || isInOpenFormula(state, pos);
    lastFormula = { state: new WeakRef(state), pos, answer };
  }
  return lastFormula.answer;
}

/** Whether the author types prose in the range, or at the caret if it is empty. */
export function isTypedProse(state: EditorState, from: number, to = from): boolean {
  return typedPlace(state, from, to) === "prose";
}
