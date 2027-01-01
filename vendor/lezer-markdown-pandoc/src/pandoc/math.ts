/**
 * Pandoc TeX-math grammar.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Parsing/Math.hs `mathInlineWith`, `mathDisplayWith`,
 * `mathInline`, and `mathDisplay`; Markdown integration is
 * src/Text/Pandoc/Readers/Markdown.hs `math` (line 1669).
 *
 * The fork emits the existing Lezer CodeMark/CodeText containers so editor
 * consumers remain source-compatible. Recognition, however, follows Pandoc;
 * presentation/language mounting is not part of the grammar.
 */

import type { InlineParser } from '../markdown'

function isSpaceChar (value: string): boolean {
  return /\s/u.test(value)
}

function skipBalancedTextCommand (text: string, from: number): number {
  if (!text.startsWith('\\text{', from)) return from
  let depth = 1
  let cursor = from + 6
  let escaped = false
  while (cursor < text.length && depth > 0) {
    const ch = text[cursor]
    if (escaped) {
      escaped = false
      cursor++
      continue
    }
    if (ch === '\\') {
      escaped = true
      cursor++
      continue
    }
    if (ch === '{') depth++
    if (ch === '}') depth--
    cursor++
  }
  return depth === 0 ? cursor : from
}

function inlineMathEnd (text: string, from: number, open: '$'|'\\(', close: '$'|'\\)'): number {
  const contentFrom = from + open.length
  if (open === '$' && (contentFrom >= text.length || isSpaceChar(text[contentFrom]))) return -1
  let cursor = contentFrom
  let sawContent = false
  while (cursor < text.length) {
    if (text.startsWith(close, cursor)) {
      if (!sawContent) return -1
      const before = text[cursor - 1] ?? ''
      const after = text[cursor + close.length] ?? ''
      // Pandoc's whitespace restriction is dollar-specific. In
      // `mathInlineWith`, the whitespace-content branch is
      // `many1 spaceChar <* notFollowedBy (char '$')`, so `$x $` is rejected,
      // but `\( x \)` is valid and `trimMath` removes the surrounding spaces.
      // `notFollowedBy digit` applies after either closing delimiter. The first
      // closing delimiter decides: `many1Till` has no later one to try.
      const dollarTrailingSpace = open === '$' && isSpaceChar(before)
      return dollarTrailingSpace || /[0-9]/u.test(after) ? -1 : cursor + close.length
    }
    if (text[cursor] === '\\') {
      const afterText = skipBalancedTextCommand(text, cursor)
      if (afterText !== cursor) {
        sawContent = true
        cursor = afterText
        continue
      }
      if (cursor + 1 < text.length) {
        sawContent = true
        cursor += 2
        continue
      }
    }
    if (text[cursor] === '\n' && text[cursor + 1] === '\n') return -1
    if (!isSpaceChar(text[cursor])) sawContent = true
    cursor++
  }
  return -1
}

function displayMathEnd (text: string, from: number, open: '$$'|'\\[', close: '$$'|'\\]'): number {
  const contentFrom = from + open.length
  let cursor = contentFrom
  let sawContent = false
  while (cursor < text.length) {
    if (text.startsWith(close, cursor)) {
      return sawContent ? cursor + close.length : -1
    }
    if (text[cursor] === '\n' && text[cursor + 1] === '\n') return -1
    sawContent = true
    cursor++
  }
  return -1
}

function mathElement (
  ctx: Parameters<InlineParser['parse']>[0],
  from: number,
  to: number,
  openLength: number,
  closeLength: number,
) {
  const contentFrom = from + openLength
  const contentTo = to - closeLength
  return ctx.elt('InlineCode', from, to, [
    ctx.elt('CodeMark', from, contentFrom),
    ctx.elt('CodeText', contentFrom, contentTo),
    ctx.elt('CodeMark', contentTo, to),
  ])
}

/**
 * The end of the TeX math that starts at a position of a text, or -1 if none
 * starts there. Pandoc tries `mathDisplay` before `mathInline`.
 */
export function mathEndAt (text: string, from: number): number {
  if (text.startsWith('$$', from)) return displayMathEnd(text, from, '$$', '$$')
  if (text[from] === '$') return inlineMathEnd(text, from, '$', '$')
  if (text.startsWith('\\(', from)) return inlineMathEnd(text, from, '\\(', '\\)')
  if (text.startsWith('\\[', from)) return displayMathEnd(text, from, '\\[', '\\]')
  return -1
}

export const inlineMathParser: InlineParser = {
  name: 'pandoc-tex-math-dollars',
  before: 'Escape',
  parse: (ctx, next, pos) => {
    if (next !== 36) return -1
    const relative = pos - ctx.offset
    const localEnd = mathEndAt(ctx.text, relative)
    if (localEnd < 0) return -1
    const width = ctx.text.startsWith('$$', relative) ? 2 : 1
    return ctx.addElement(mathElement(ctx, pos, ctx.offset + localEnd, width, width))
  }
}

export const singleBackslashMathParser: InlineParser = {
  name: 'pandoc-tex-math-single-backslash',
  before: 'Escape',
  parse: (ctx, next, pos) => {
    if (next !== 92) return -1
    const relative = pos - ctx.offset
    const localEnd = mathEndAt(ctx.text, relative)
    if (localEnd < 0) return -1
    return ctx.addElement(mathElement(ctx, pos, ctx.offset + localEnd, 2, 2))
  }
}
