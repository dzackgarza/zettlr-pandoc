/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        documentExcerpt
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A part of a document means what it means in the document:
 *                  its references have their numbers, its links their targets
 *                  and its formulas the macros. The excerpt is a text that
 *                  gives Pandoc all that the part takes from the document
 *                  around it, and nothing else, so the time of a copy follows
 *                  the part and not the document (#354).
 *
 * END HEADER
 */

import type { DocumentExcerpt } from "@common/language-server/document-excerpt";
import {
  ITEM_MARK,
  lineEnd,
  lineStart,
  markParts,
  type Part,
  TABLE,
  TABLE_CAPTION,
} from "@common/util/marked-parts";
import { parserFor, type WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import { type ASTNode, childNodes } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { isReferenceKey, referenceFamilyOf } from "@dzack/pandoc-editor/references/types";
import type { DocumentHeading } from "@dzack/pandoc-editor/util/document-headings";
import {
  TexCommands,
  type TexDefinition,
  texDefinitionsIn,
} from "@dzack/pandoc-editor/util/tex-commands";
import type { SyntaxNode, Tree } from "@lezer/common";
import type { WorkspaceReferences } from "../references";
import type { TextDocument } from "./text-document";

/** The place of the list of works. */
const WORKS = /#refs\b/u;
/** A numbered example (`(@)`, `(@label)`). Examples have one count in a document. */
const EXAMPLE = /^[\s>]*(\(@[\w-]*\))\s/gmu;
const ANY_EXAMPLE = /\(@[\w-]*\)/u;

/** The blocks of the document itself, without its front matter. */
function topBlocks(tree: Tree): SyntaxNode[] {
  const blocks: SyntaxNode[] = [];
  for (let block = tree.topNode.firstChild; block !== null; block = block.nextSibling) {
    if (block.name !== "YAMLFrontmatter") {
      blocks.push(block);
    }
  }
  return blocks;
}

/**
 * Whether a block has its meaning from the one before it: an item of a list
 * that the parser of the editor leaves in paragraphs, a definition, a further
 * paragraph of either, and a table or its caption.
 */
function continues(text: string, block: SyntaxNode, previous: SyntaxNode | undefined): boolean {
  if (previous === undefined) {
    return false;
  }
  const source = text.slice(block.from, block.to);
  const before = text.slice(previous.from, previous.to);
  return (
    /^[ \t]/u.test(text.slice(lineStart(text, block.from), lineEnd(text, block.from))) ||
    (block.name === "Paragraph" && (ITEM_MARK.test(source) || TABLE_CAPTION.test(source))) ||
    (TABLE.test(block.name) && previous.name === "Paragraph" && TABLE_CAPTION.test(before)) ||
    (previous.name === "Paragraph" && ITEM_MARK.test(before))
  );
}

/** The blocks that hold the parts, with those that they have their meaning from. */
function blocksAround(text: string, blocks: readonly SyntaxNode[], parts: readonly Part[]): Part {
  const from = Math.min(...parts.map((part) => part.from));
  const to = Math.max(...parts.map((part) => part.to));
  let first = Math.max(
    0,
    blocks.findLastIndex((block) => lineStart(text, block.from) <= from),
  );
  let last = Math.max(
    first,
    blocks.findLastIndex((block) => lineStart(text, block.from) < to),
  );
  while (first > 0 && continues(text, blocks[first], blocks[first - 1])) {
    first--;
  }
  while (last + 1 < blocks.length && continues(text, blocks[last + 1], blocks[last])) {
    last++;
  }
  return first === 0 && last === blocks.length - 1
    ? { from: 0, to: text.length }
    : { from: lineStart(text, blocks[first].from), to: lineEnd(text, blocks[last].to) };
}

/** The name in square brackets, as Pandoc compares it. */
const asLabel = (name: string): string => name.trim().replace(/\s+/gu, " ").toLowerCase();

/** A definition outside the excerpt that the excerpt needs if it has this name in brackets. */
interface Named extends Part {
  name: string;
  source: string;
}

/** The targets of links and the notes of a document, and its headings, which are targets too. */
function namedIn(text: string, tree: Tree, headings: readonly DocumentHeading[]): Named[] {
  const named: Named[] = [];
  const links = new Set<string>();
  tree.iterate({
    enter: ({ name, node, from, to }) => {
      if (name !== "LinkReference" && name !== "FootnoteRef") {
        return true;
      }
      const label = node.firstChild;
      if (label !== null) {
        const inBrackets = text.slice(label.from, label.to).replace(/:$/u, "").slice(1, -1);
        named.push({ name: asLabel(inBrackets), source: text.slice(from, to), from, to });
        links.add(asLabel(inBrackets));
      }
      return false;
    },
  });
  for (const { text: title, from, to } of headings) {
    const name = asLabel(title.replace(/\s*\{[^{}]*\}$/u, ""));
    if (name !== "" && !links.has(name)) {
      // A link to a place outside the copy is its text.
      named.push({ name, source: `[${name}]: #_`, from, to });
    }
  }
  return named;
}

/** Those of the named definitions that the text needs, also through another one. */
function neededBy(text: string, named: readonly Named[]): Named[] {
  const needed = new Set<Named>();
  for (const sources = [text]; sources.length > 0; ) {
    const source = asLabel(sources.pop()!);
    for (const definition of named) {
      if (!needed.has(definition) && source.includes(`[${definition.name}]`)) {
        needed.add(definition);
        sources.push(definition.source);
      }
    }
  }
  return named.filter((definition) => needed.has(definition));
}

/** A definition of a note, by its label, and the citations of works in it. */
interface Note extends Part {
  citations: Citation[];
}

interface Citation extends Part {
  kind: "citation";
  source: string;
  /** The keys of works. The others are those of blocks of the documents. */
  works: string[];
}

interface NoteMark extends Part {
  kind: "note";
  /** Absent for a note that stands in the text (`^[…]`). */
  label?: string;
  citations: Citation[];
}

const isWork = (key: string): boolean =>
  !isReferenceKey(key) || referenceFamilyOf(key) === undefined;

function citationsIn(node: ASTNode): Citation[] {
  if (node.type !== "Citation") {
    return childNodes(node).flatMap(citationsIn);
  }
  const works = node.parsedCitation.items.map(({ id }) => id).filter(isWork);
  return works.length === 0
    ? []
    : [{ kind: "citation", from: node.from, to: node.to, source: node.value, works }];
}

function notesIn(node: ASTNode): Array<[label: string, note: Note]> {
  return node.type === "FootnoteRef"
    ? [
        [
          node.label,
          { from: node.from, to: node.to, citations: node.children.flatMap(citationsIn) },
        ],
      ]
    : childNodes(node).flatMap(notesIn);
}

/** The citations and the marks of notes, in the order in which a reader meets them. */
function citedIn(node: ASTNode, notes: ReadonlyMap<string, Note>): Array<Citation | NoteMark> {
  if (node.type === "Citation") {
    return citationsIn(node);
  }
  if (node.type === "FootnoteRef") {
    return [];
  }
  if (node.type !== "Footnote") {
    return childNodes(node).flatMap((child) => citedIn(child, notes));
  }
  const { from, to, label } = node;
  if (node.inline) {
    return [{ kind: "note", from, to, citations: node.children.flatMap(citationsIn) }];
  }
  // A mark without a note is text.
  const note = notes.get(label);
  return note === undefined ? [] : [{ kind: "note", from, to, label, citations: note.citations }];
}

const citationsOf = (items: ReadonlyArray<Citation | NoteMark>): Citation[] =>
  items.flatMap((item) => (item.kind === "citation" ? [item] : item.citations));

/** The definitions of commands in the TeX of a document, before a place in it. */
function definitionsBefore(text: string, tree: Tree, end: number): TexDefinition[] {
  const definitions: TexDefinition[] = [];
  tree.iterate({
    to: end,
    enter: ({ name, from, to }) => {
      if (name !== "RawBlock" && name !== "RawInline") {
        return true;
      }
      if (from < end) {
        definitions.push(...texDefinitionsIn(text.slice(from, to)));
      }
      return false;
    },
  });
  return definitions;
}

/** The labels of the numbered examples of a document. */
function examplesIn(text: string, tree: Tree): Named[] {
  const examples: Named[] = [];
  tree.iterate({
    enter: ({ name, from, to }) => {
      if (name !== "Paragraph") {
        return true;
      }
      for (const match of text.slice(from, to).matchAll(EXAMPLE)) {
        const at = from + match.index;
        examples.push({ name: match[1], source: `${match[1]} x`, from: at, to: at });
      }
      return false;
    },
  });
  return examples;
}

/**
 * The text that Pandoc reads for some parts of a document, with a mark at each
 * end of each part, and what their numbers come from.
 *
 * @param  document    The document
 * @param  parts       The parts, in their order
 * @param  linkFormat  The form of the links of the workspace
 * @param  references  The numbers of the workspace
 */
export function documentExcerpt(
  document: TextDocument,
  parts: readonly Part[],
  linkFormat: WikilinkFormat,
  references: Pick<WorkspaceReferences, "numberingContext">,
): DocumentExcerpt {
  const text = document.text.toString();
  const tree = document.tree(linkFormat);
  const snapshot = document.references(linkFormat);
  const around = blocksAround(text, topBlocks(tree), parts);
  if (around.from === 0 && around.to === text.length) {
    const labels = snapshot.occurrences.map(({ key }) => key);
    return {
      ...markParts(text, tree, parts),
      numbering: references.numberingContext(snapshot, 0, labels),
    };
  }

  const isInside = ({ from }: Part): boolean => from >= around.from && from < around.to;
  const isBefore = ({ from }: Part): boolean => from < around.from;
  const isAfter = ({ from }: Part): boolean => from >= around.to;
  const body = text.slice(around.from, around.to);
  const named = neededBy(
    body,
    namedIn(text, tree, document.headings(linkFormat)).filter((place) => !isInside(place)),
  );
  const needed = [body, ...named.map(({ source }) => source)].join("\n");
  const examples = ANY_EXAMPLE.test(needed) ? examplesIn(text, tree) : [];
  const aside = [...named, ...examples];
  const block = document.metadataBlock(linkFormat);
  const frontmatter = block === null || isInside(block) ? "" : text.slice(block.from, block.to);
  const commands = new TexCommands(definitionsBefore(text, tree, around.from));

  // A style counts the notes and the works, and writes the second citation of
  // a work in another way than the first. The list of works has them all.
  const ast = document.ast(linkFormat);
  const notes = new Map(notesIn(ast));
  const hasNote = (label: string): boolean => {
    const note = notes.get(label);
    return note !== undefined && (isInside(note) || named.some(({ from }) => from === note.from));
  };
  const all = citedIn(ast, notes);
  const shown = all.filter(isInside);
  const showsWorks =
    WORKS.test(body) ||
    citationsOf(shown).length > 0 ||
    [...notes].some(([label, { citations }]) => hasNote(label) && citations.length > 0);
  const cited = showsWorks || shown.length > 0 ? all : [];
  const citedBefore = cited.filter(isBefore);
  const before = citedBefore.map((item) => {
    if (item.kind === "citation") {
      return item.source;
    }
    return item.label !== undefined && hasNote(item.label)
      ? `[^${item.label}]`
      : `^[${["x", ...item.citations.map(({ source }) => source)].join(" ")}]`;
  });
  const citedAfter = cited.filter(isAfter);
  const worksAfter = showsWorks ? citationsOf(citedAfter).flatMap(({ works }) => works) : [];
  const marked = new Set(
    [...citedBefore, ...shown].map((item) => (item.kind === "note" ? item.label : undefined)),
  );
  const after = [
    // Pandoc shows a note only if its mark is in the text.
    ...[...notes]
      .filter(([label, note]) => isInside(note) && !marked.has(label))
      .map(([label]) => `[^${label}]`),
    ...[...new Set(worksAfter)].map((key) => `[@{${key}}]`),
  ];

  const sources = (pieces: readonly Named[]): string[] => pieces.map(({ source }) => source);
  const prefix = [
    frontmatter,
    commands.usedBy(needed),
    ...sources(aside.filter(isBefore)),
    ...before,
    "<!-- -->\n\n",
  ]
    .filter((piece) => piece !== "")
    .join("\n\n");
  const excerpt = [prefix + body, "<!-- -->", ...sources(aside.filter(isAfter)), ...after].join(
    "\n\n",
  );

  const shift = prefix.length - around.from;
  const places = [around, ...named, ...citationsOf(citedBefore)];
  const labels = snapshot.occurrences
    .filter(({ range }) => places.some(({ from, to }) => range.from >= from && range.from < to))
    .map(({ key }) => key);
  return {
    ...markParts(
      excerpt,
      parserFor(linkFormat).parse(excerpt),
      parts.map(({ from, to }) => ({ from: from + shift, to: to + shift })),
    ),
    numbering: references.numberingContext(snapshot, around.from, labels),
  };
}
