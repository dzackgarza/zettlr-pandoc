/**
 * Pandoc YAML metadata block grammar.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Metadata.hs `yamlMetaBlock` (line 171) and
 * `stopLine`, called by Text/Pandoc/Readers/Markdown.hs `yamlMetaBlock'`
 * (line 310). The editor's YAML language mount is deliberately outside this
 * package; this module owns only Markdown syntax.
 */

import type { BlockContext, BlockParser } from '../markdown'
import { PieceNotes, type EndSearch } from './input-lines'

/**
 * Pandoc `blankline` (`skipMany spaceChar >> newline`) after a fence: spaces
 * and tabs to the line end. Pandoc reads CRLF text as LF text, so a CR before
 * the line feed belongs to the line end.
 */
const FENCE_LINE_END = /^[ \t]*\r?$/u

function isFenceLine (text: string, fence: string): boolean {
  return text.startsWith(fence) && FENCE_LINE_END.test(text.slice(fence.length))
}

/** A whole line `---` or `...`, by the same rule as `isFenceLine`. */
const CLOSING_FENCE = /(?<![^\n])(?:---|\.\.\.)[ \t]*\r?(?![^\n])/gu

function closingFenceFrom (text: string, from: number): number | null {
  const fence = new RegExp(CLOSING_FENCE)
  fence.lastIndex = from
  return fence.exec(text)?.index ?? null
}

const closingFenceNotes = new PieceNotes(text => closingFenceFrom(text, 0) !== null)

const closingFenceSearch: EndSearch = {
  scan: (text, from, depth) => {
    const end = closingFenceFrom(text, from)
    return end === null ? { depth } : { end }
  },
  pass: (key, text, depth) => closingFenceNotes.of(key, text) ? null : depth,
}

interface FrontmatterExtent {
  bodyFrom: number
  bodyTo: number
  closeFrom: number
  closeTo: number
}

/**
 * Non-mutating port of Pandoc Metadata.hs `yamlMetaBlock` / `stopLine`.
 * Lezer cannot roll BlockContext back after `nextLine()`, so recognition must
 * be complete before the block parser advances at all.
 */
function frontmatterExtent (ctx: BlockContext, openingStart: number): FrontmatterExtent | undefined {
  const ahead = ctx.lookahead(openingStart)
  const [opening, first] = ahead.lines()
  // Pandoc: `notFollowedBy blankline` immediately after the opener.
  if (!isFenceLine(opening.text, '---') || first === undefined || first.text.trim() === '') {
    return undefined
  }

  const close = ahead.find(first.from - openingStart, closingFenceSearch)
  if (close === null) return undefined
  const closeFrom = openingStart + close
  const closeTo = closeFrom + ahead.lineFrom(close).length
  const body = ahead.slice(first.from - openingStart, close)
  return {
    bodyFrom: first.from,
    // The body ends before the line end (LF or CRLF) of its last line.
    bodyTo: first.from + body.replace(/\r?\n$/u, '').length,
    closeFrom,
    closeTo,
  }
}

export const frontmatterParser: BlockParser = {
  name: 'frontmatter',
  before: 'HorizontalRule',
  parse: (ctx, line) => {
    // Pandoc's YAML metadata block is a block parser, not a document-prologue
    // parser. It may occur after ordinary blocks as long as `---` starts the
    // current block.
    if (!isFenceLine(line.text, '---')) {
      return false
    }

    const openingStart = ctx.lineStart + line.pos
    const extent = frontmatterExtent(ctx, openingStart)
    if (extent === undefined) {
      return false
    }

    while (ctx.parsedPos < extent.closeFrom) {
      if (!ctx.nextLine()) return false
    }

    const wrapperNode = ctx.elt('YAMLFrontmatter', openingStart, extent.closeTo, [
      ctx.elt('YAMLFrontmatterStart', openingStart, openingStart + 3),
      ctx.elt('CodeText', extent.bodyFrom, extent.bodyTo),
      ctx.elt('YAMLFrontmatterEnd', extent.closeFrom, extent.closeTo)
    ])

    ctx.nextLine()
    ctx.addElement(wrapperNode)
    return true
  }
}
