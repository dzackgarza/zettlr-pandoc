# Pandoc grammar provenance

This package is a fork of `@lezer/markdown` 1.7.2. Its Pandoc-specific grammar
is not specified by editor examples or by a second Markdown grammar document.
The reference implementation is Pandoc itself.

Reference release: **Pandoc 3.10.2**
Reference commit: **`f2ee5dfee866aab007a33552acc6bc01810c6918`**

Pandoc 3.10.2 delegates grid-table geometry to **gridtables 0.1.1.0**. The
corresponding reference source is `tarleb/gridtables` commit
**`5d4730fe39911ddad49797a9e800cdd5a9904016`**.

The editor reader dialect is Pandoc Markdown with the system-required additions
`fenced_divs`, `raw_tex`, `tex_math_dollars`, `tex_math_single_backslash`, and
`wikilinks_title_after_pipe`. Pandoc's own default `markdown` reader already
supplies the remaining default Pandoc extensions used here (citations, tables,
footnotes, bracketed spans, attributes, and related syntax).

Every Pandoc-owned parser rule in `src/pandoc/` must satisfy at least one of the
following before it is admitted:

1. its source comment names the literal Pandoc implementation function and the
   pinned reference commit above; or
2. the implementation delegates to a Pandoc-owned parser/oracle directly.

In either case, behavior is covered by a differential test that invokes the
real Pandoc reader and asserts the corresponding Pandoc JSON AST shape before
asserting the Lezer tree shape. These tests use `test/pandoc-reference.ts`,
which rejects any executable other than Pandoc 3.10.2. CI installs that exact
reader separately as `/usr/local/bin/pandoc-reference`; it is deliberately
independent of the Pandoc/pandoc-crossref pair used by export tests. A locally
invented regex plus an editor-only fixture, or a differential test against a
different Pandoc release, is not sufficient evidence for a Pandoc grammar rule.

## Current rule map

| Fork rule | Pandoc reference implementation |
| --- | --- |
| YAML metadata | `Text/Pandoc/Readers/Markdown.hs`: `yamlMetaBlock'` |
| attributes | `Markdown.hs`: `attributes`, `attribute`, `identifierAttr`, `classAttr`, `keyValAttr`, `specialAttr` |
| paragraph interruption | `Markdown.hs`: `endline`, including `blank_before_header`, `blank_before_blockquote`, `lists_without_preceding_blankline`, `codeBlockFenced`, and `notFollowedByDivCloser` |
| block quotes / lazy continuation | `Markdown.hs`: `emailBlockQuoteStart`, `emailBlockQuote`, `emailLine`, plus `endline` |
| list items / lazy continuation | `Markdown.hs`: `bulletListStart`, `orderedListStart`, `listStart`, `listLine`, `rawListItem`, `listContinuation` |
| emphasis / strong | `Markdown.hs`: `enclosure`, `ender`, `one`, `two`, `three`, `strongOrEmph` |
| grid tables | `Markdown.hs`: `gridTable`; `Text/Pandoc/Parsing/GridTable.hs`: `gridTableWith'`; gridtables 0.1.1.0 `Text/GridTable/Parse.hs`: `gridTable`, `tableLine`; `Text/GridTable/Trace.hs`: `traceLines`, `scanRight`, `scanDown`, `scanLeft`, `scanUp`, `lastCellInRow`, `scanRestOfLines`, `getLines` |
| simple and multiline tables (`TextTable`) | `Markdown.hs`: `table` (the order), `simpleTable`, `simpleTableHeader`, `multilineTable`, `multilineTableHeader`, `dashedLine`, `tableSep`, `tableFooter`, `rawTableLine`, `alignType`; `setextHeader` comes before them |
| pipe tables | `Markdown.hs`: `pipeBreak`, `pipeTable`, `pipeTableRow`, `pipeTableCell`, `pipeTableHeaderPart`, `scanForPipe` |
| TeX math | `Text/Pandoc/Parsing/Math.hs`: `mathInlineWith`, `mathDisplayWith`, `mathInline`, `mathDisplay`; `Markdown.hs`: `math` |
| LaTeX environments in Markdown | `Text/Pandoc/Readers/LaTeX.hs`: `rawLaTeXInline`, `rawLaTeXBlock`; `Text/Pandoc/Readers/LaTeX/Math.hs`: `inlineEnvironments` (these are `RawInline(tex)` in the Markdown reader, not Markdown `Math`) |
| links/images | `Markdown.hs`: `source`, `link`, `regLink`, `referenceLink` |
| wikilinks | `Markdown.hs`: `wikilink` |
| bracketed spans | `Markdown.hs`: `bracketedSpan` |
| footnotes / inline notes | `Markdown.hs`: `note`, `inlineNote`, `noteBlock`, `noteMarker`, `rawLines`, `rawLine` |
| fenced divs | `Markdown.hs`: `divFenced`, `divFenceEnd` |
| citations | `Markdown.hs`: `cite`, `textualCite`, `normalCite`, `citeList`, `citation`, `prefix`, `suffix`, `str`; `Parsing/Citations.hs`: `citeKey` |
| raw TeX | `Text/Pandoc/Readers/LaTeX.hs`: `rawLaTeXBlock`, `rawLaTeXInline`, `blockCommand` (`rawDefiniteBlock`, `rawMaybeBlock`), `isInlineCommand`, `inlineCommands`, `treatAsInline`, `inlineEnvironment`, `blockCommands`, `treatAsBlock`; `Text/Pandoc/Readers/LaTeX/Parsing.hs`: `getRawCommand`, `skipopts`; `Markdown.hs`: `rawTeXBlock`, `spnl'`, `rawLaTeXInline'` |
| strikeout | `Markdown.hs`: `strikeout` |
| superscript / subscript | `Markdown.hs`: `superscript`, `subscript` |
| task lists | `Markdown.hs`: list item parsing and `taskListItemFromAscii` application |

CodeMirror language mounting (YAML, TeX highlighting, TikZ, etc.) is deliberately
not part of this grammar. Those are presentation adapters over the syntax tree.

## Lookahead

Upstream block rules see at most the line after the current one. Pandoc rules
look over blank lines: a raw TeX environment, a metadata block, a grid table and
a multiline table are blocks only when their end exists. Such a rule reads the document with
`BlockContext.lookahead` (`src/pandoc/input-lines.ts`), one character or line
after the other, as `InputStream.peek` of `@lezer/lr` does, and never takes the
rest of the document as a string. The block context keeps how far the rules
looked in `NodeProp.lookAhead`, and an incremental parse uses a node again only
when the text up to there did not change. Without this, an edit that closes a
block after a blank line would leave the old nodes in the tree.

## Reuse of groups of blocks

A tree with many blocks keeps them in balanced groups, which are anonymous
nodes. `FragmentCursor.takeNodes` takes a group that an edit did not touch as
one node, as `@lezer/markdown` does since 1.8.1 ("Improve incremental parsing
performance by reusing entire groups of nodes from tree fragments"). Before,
every edit took the whole list of blocks apart and balanced it again, so its
cost grew with the length of the document and no group was the same object in
the next tree (#270).

- A group has the context hash of its blocks and the farthest
  `NodeProp.lookAhead` among them, so the rules of a single block hold for it.
- Upstream limits the size of a group that it takes. This fork does not:
  `Tree.balance` divides a group again that is too large for its place, as it
  does for `@lezer/lr`.
- A fenced div has no markup on the lines between its fences, so a block in it
  is read as it is read beside it. Upstream has no such container: each of its
  containers is part of the context hash, and a block is not reused in another
  one. With that rule for a div, a key that takes out a closing fence made each
  block of the rest of the document again. So a composite block with `endsOpen`
  in its `NodeSpec` (the div) is not part of the context hash of its blocks. A
  block whose parse did depend on the div has another hash, in which the div is
  (`CompositeBlock.boundHash`). There are two ways to depend on it: a line that
  closes a div was read during the parse, or a rule asked for the containers
  (`BlockContext.depth`, `parentType`). A rule therefore tests the text of the
  line first and asks only when the answer matters.
- *Proof.* `test/incremental-block-reuse.spec.ts`: after each of a series of
  edits the tree is the tree of a full parse, and the blocks away from the edit
  are the same objects.

## Label of a displayed formula

pandoc-crossref reads `$$x$$ {#eq:label}` as a labelled formula, also when
text follows in the same paragraph; pandoc itself reads the braces as text.
`src/pandoc/attributes-parser.ts` makes them a `PandocAttribute` behind the
closing `$$` or `\\]` (`followsDisplayMath`), so the label is hidden, counted
and renamed as at the end of a paragraph. Behind any other text the braces
stay text, as in pandoc.

## Comment inside a line

Pandoc ends an HTML comment at the first `-->`, so `<!-- a -- b -->` is one
comment, and `<!-->` and `<!--->` are text. The rule of older CommonMark
versions, which `src/markdown.ts` had, allows no `--` in a comment and made
such a comment prose (#318).
