/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `note` (line 2076) and
 * `inlineNote` (line 2100).
 */

/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Footnote Parser
 * CVM-Role:        InlineParser
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This inline parser adds footnote elements to the Lezer tree.
 *
 * END HEADER
 */

import type { InlineParser, BlockParser, CompositeBlock, DelimiterType, BlockContext, Line } from '../markdown'
import { scanPandocAttributeList } from './attribute-syntax'

const FootnoteDelimiter: DelimiterType = {}

const validFootnoteRe = /^[^\s\^\[\]]+$/

/** Pandoc `noteMarker`. */
const noteMarkerRe = /^\[\^[^\s\^\[\]]+\]/
const noteLabelRe = /^\[\^[^\s\^\[\]]+\]:/
/** The `value` of the block of a note whose text begins after the line of the label. */
const EMPTY_FIRST_LINE = 1

function codeSpanEnd (text: string, from: number): number {
  if (text[from] !== '`') return from
  let width = 1
  while (text[from + width] === '`') width++
  const mark = '`'.repeat(width)
  const end = text.indexOf(mark, from + width)
  return end < 0 ? from : end + width
}

function delimitedEnd (text: string, from: number, open: string, close: string): number {
  if (!text.startsWith(open, from)) return from
  for (let cursor = from + open.length; cursor < text.length; cursor++) {
    if (text.startsWith(close, cursor)) return cursor + close.length
    if (text[cursor] === '\\') cursor++
  }
  return from
}

/**
 * Pandoc `inlineNote` uses `inBalancedBrackets inlines`, so brackets inside
 * code/math do not participate in note balancing. This scanner is lookahead
 * only: it must not mutate InlineContext until the whole note and its trailing
 * negative-lookahead condition are known to succeed.
 */
function inlineNoteClose (text: string, from: number): number {
  if (!text.startsWith('^[', from)) return -1
  let depth = 1
  for (let cursor = from + 2; cursor < text.length;) {
    if (text[cursor] === '\\') {
      const bracketMath = delimitedEnd(text, cursor, '\\[', '\\]')
      if (bracketMath !== cursor) { cursor = bracketMath; continue }
      const parenMath = delimitedEnd(text, cursor, '\\(', '\\)')
      if (parenMath !== cursor) { cursor = parenMath; continue }
      cursor += Math.min(2, text.length - cursor)
      continue
    }
    const codeEnd = codeSpanEnd(text, cursor)
    if (codeEnd !== cursor) { cursor = codeEnd; continue }
    const displayMath = delimitedEnd(text, cursor, '$$', '$$')
    if (displayMath !== cursor) { cursor = displayMath; continue }
    const inlineMath = delimitedEnd(text, cursor, '$', '$')
    if (inlineMath !== cursor) { cursor = inlineMath; continue }
    if (text[cursor] === '[') depth++
    if (text[cursor] === ']') {
      depth--
      if (depth === 0) return cursor
    }
    cursor++
  }
  return -1
}

export const footnoteParser: InlineParser = {
  name: 'footnotes',
  before: 'Link', // [^1] will otherwise be detected as a link
  parse (ctx, next, pos) {
    if (next !== 91 && next !== 94 && next !== 93) { // 91 === '[', 94 === '^', 93 === ']'
      return -1
    }

    // Footnote Style: [^identifier]
    if (next === 91 && ctx.char(pos + 1) === 94) { // 91 === '[', 94 === '^'
      ctx.addDelimiter(FootnoteDelimiter, pos, pos + 2, true, false)

      // We return -1 here so that the link parser can add its delimiters
      // since [^invalid id](my url) is a valid link otherwise.
      return -1
    }

    // Footnote Style: ^[inline]. Pandoc wraps the entire parser in `try`, so a
    // failure must leave both `^` and `[` untouched for later alternatives.
    if (next === 94 && ctx.char(pos + 1) === 91) {
      const localFrom = pos - ctx.offset
      const close = inlineNoteClose(ctx.text, localFrom)
      if (close < 0) return -1
      const after = close + 1
      const following = ctx.text[after]
      const followedByAttributes = following === '{' &&
        scanPandocAttributeList(ctx.text, after).status === 'match'
      if (following === '(' || following === '[' || followedByAttributes) return -1

      const contentFrom = localFrom + 2
      const absoluteContentFrom = ctx.offset + contentFrom
      const absoluteClose = ctx.offset + close
      const children = ctx.parser.parseInline(
        ctx.text.slice(contentFrom, close),
        absoluteContentFrom,
      )
      return ctx.addElement(ctx.elt('Footnote', pos, absoluteClose + 1, children))
    }

    let opening = null
    if (next === 93) {  // 93 === ']'
      opening = ctx.findOpeningDelimiter(FootnoteDelimiter)
    }

    if (opening === null) { return -1}

    const delim = ctx.getDelimiterAt(opening)
    if (delim === null) { return -1 }

    // Finally, check if the identifier is valid
    if (!validFootnoteRe.test(ctx.slice(delim.to, pos))) {
      ctx.discardDelimiter(opening)
      return -1
    }

    const children = ctx.takeContent(opening)
    // `note` has higher Pandoc precedence than `bracketedSpan` and `link` for
    // `[^id]`. A successful note therefore owns the opening `[` outright.
    ctx.discardLinkCompanionDelimiters(delim.from, delim.from + 1)
    ctx.discardOpeningLinkDelimiter(delim.from, delim.from + 1)

    ctx.addDelimiter(FootnoteDelimiter, pos, pos + 1, false, true)
    return ctx.addElement(ctx.elt('Footnote', delim.from, pos + 1))
  }
}

const inNote = (ctx: BlockContext): boolean => {
  for (let depth = ctx.depth - 1; depth > 0; depth--) {
    if (ctx.parentType(depth).name === 'FootnoteRef') return true
  }
  return false
}

/** Port of Pandoc `noteBlock`. */
export const footnoteRefParser: BlockParser = {
  name: 'footnote-refs',
  before: 'IndentedCode',
  parse (ctx, line) {
    const label = line.indent < line.baseIndent + 4 ? noteLabelRe.exec(line.text.slice(line.pos)) : null
    if (label === null) return false

    const after = line.pos + label[0].length
    const text = line.skipSpace(after)
    const isEmpty = text === line.text.length
    ctx.startComposite('FootnoteRef', line.pos, isEmpty ? EMPTY_FIRST_LINE : 0)
    ctx.addElement(ctx.elt('FootnoteRefLabel', ctx.lineStart + line.pos, ctx.lineStart + after))
    // `optional indentSpaces`, and what is left does not make the text code.
    const indentation = line.countIndent(text, line.pos, line.indent) - line.countIndent(after, line.pos, line.indent)
    line.moveBase(isEmpty || indentation < 8 ? text : after + 4)
    return null
  },

  // A paragraph goes on over the end of the blocks around it, but not over the next note.
  endLeaf (ctx, line, _leaf) {
    return noteMarkerRe.test(line.text.slice(line.pos)) && line.depth < ctx.depth && inNote(ctx)
  }
}

/**
 * Port of Pandoc `noteBlock`, `rawLines` and `rawLine`: a note goes on with each
 * line of text up to an empty one, and after it with indented lines.
 */
export function footnoteComposite (ctx: BlockContext, line: Line, value: number, block: CompositeBlock): boolean {
  // `optional blankline >> … anyLine`: the line under the label is part of the note, whatever it is.
  const isFirst = value === EMPTY_FIRST_LINE && ctx.prevLineEnd() === block.end
  if (line.next < 0) {
    block.pandocNeedsIndent = !isFirst
    return true
  }
  const isIndented = line.indent >= line.baseIndent + 4
  const isNext = !isFirst && noteMarkerRe.test(line.text.slice(line.pos))
  if (!isIndented && (block.pandocNeedsIndent || isNext)) return false
  block.pandocNeedsIndent = false
  if (isIndented) line.moveBaseColumn(line.baseIndent + 4)
  return true
}
