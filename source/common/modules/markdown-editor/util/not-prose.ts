/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        SOURCE_NODES, MARKUP_NODES, PANDOC_TABLE_LINE
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The parts of a document that are not prose, by the names of
 *                  their nodes in the syntax tree.
 *
 * END HEADER
 */

/** Math, TeX, code and front matter. */
export const SOURCE_NODES: ReadonlySet<string> = new Set([
  "CodeBlock",
  "FencedCode",
  "InlineCode",
  "RawBlock",
  "RawInline",
  "YAMLFrontmatter",
]);

/** What is neither prose nor code: addresses, keys, attributes, tags and comments. */
export const MARKUP_NODES: ReadonlySet<string> = new Set([
  "Autolink",
  "Citation",
  "Comment",
  "CommentBlock",
  "FootnoteRefLabel",
  "HTMLBlock",
  "HTMLTag",
  "LinkLabel",
  "PandocAttribute",
  "PandocDivInfo",
  "ProcessingInstruction",
  "ProcessingInstructionBlock",
  "URL",
  "ZknLinkContent",
  "ZknTag",
]);

/** The line under the head of a table without bars, which the syntax tree has in a paragraph. */
export const PANDOC_TABLE_LINE = /^[ \t]*-+(?: +-+)+[ \t]*$/m;
