/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The HTML of a part of a document
 * CVM-Role:        Utility Functions
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A part of a document means what it means in the document:
 *                  its references have their numbers, its links their targets
 *                  and its formulas the macros. So Pandoc gets the whole text,
 *                  with a mark at each end of the part (`markParts`), and the
 *                  part is cut out of its HTML (`markedHtml`), as a browser
 *                  copies a selection of a page.
 *
 * END HEADER
 */

import type { SyntaxNode, Tree } from "@lezer/common";

/** A part of a text, by the offsets of a selection. */
export interface Part {
  from: number;
  to: number;
}

/** A text for Pandoc, and the names of the marks of its parts. */
export interface MarkedText {
  text: string;
  /** One entry for each part that has content; undefined for the whole document */
  parts: Array<string | undefined>;
}

type Side = "start" | "end";

interface Insertion {
  at: number;
  text: string;
}

/** A block of the document. A table and its caption are one block. */
interface Block extends Part {
  node: SyntaxNode;
}

/** An HTML comment is no text for Pandoc: it changes no quote and no label. */
const comment = (mark: string): string => `<!--${mark}-->`;
/**
 * Code has no comment: there, a mark is one character of the last private use
 * plane, which no highlighting divides.
 */
const inCode = (mark: string): string => {
  const [, part, side] = /(\d+)-(start|end)$/.exec(mark)!;
  return String.fromCodePoint(0x100000 + 2 * Number(part) + (side === "start" ? 0 : 1));
};

/** The blocks that hold blocks. */
const CONTAINERS: ReadonlySet<string> = new Set([
  "Blockquote",
  "BulletList",
  "OrderedList",
  "ListItem",
  "PandocDiv",
]);
/** The blocks that hold text. */
const TEXT_BLOCK = /^(?:Paragraph|Task|(?:ATX|Setext)Heading\d?)$/;
/** The children of a block that are no content of it. */
const MARK = /(?:Mark|Marker|Label|Info)$|^PandocAttribute$/;
/** The inline elements whose text stands between two marks. */
const INLINE_CONTAINERS: ReadonlySet<string> = new Set([
  "Emphasis",
  "StrongEmphasis",
  "Strikethrough",
  "HighlightContent",
  "Subscript",
  "Superscript",
  "PandocSpan",
  "Link",
]);
/**
 * The mark of a definition or of an item of a list, as it stands in front of
 * the text of a line; the parser of the editor leaves some of them (`(@)`,
 * `a.`, `:`) in a paragraph.
 */
const ITEM_MARK = /^(?:[:~]|\(?(?:#|@[\w-]*|\w+)[.)])\s+/;
const TABLE_CAPTION = /^(?:table)?:\s/i;

function childrenOf(node: SyntaxNode): SyntaxNode[] {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    children.push(child);
  }
  return children;
}

/**
 * Puts a mark at each end of each part. A part that begins or ends inside an
 * element that has no inside in HTML (a formula, an image, a citation, a raw
 * block, a table) takes the whole element.
 *
 * @param   {string}  text   The text of the document
 * @param   {Tree}    tree   Its complete syntax tree
 * @param   {Part[]}  parts  The parts, in their order
 */
export function markParts(text: string, tree: Tree, parts: readonly Part[]): MarkedText {
  const names: Array<string | undefined> = [];
  const insertions: Insertion[] = [];
  const whole = contentOf(text, tree, { from: 0, to: text.length });
  for (const selected of parts) {
    const part = contentOf(text, tree, selected);
    if (part.from >= part.to) {
      continue;
    }
    if (part.from === whole.from && part.to === whole.to) {
      names.push(undefined);
      continue;
    }
    const name = `zettlr-copy-${names.length}`;
    names.push(name);
    insertions.push(
      placeInBlocks(text, tree.topNode, part, "start", markName(name, "start")),
      placeInBlocks(text, tree.topNode, part, "end", markName(name, "end")),
    );
  }

  let marked = "";
  let done = 0;
  for (const { at, text: mark } of insertions.sort((a, b) => a.at - b.at)) {
    marked += text.slice(done, at) + mark;
    done = at;
  }
  return { text: marked + text.slice(done), parts: names };
}

function markName(part: string, side: Side): string {
  return `${part}-${side}`;
}

/**
 * A part without what is no content at its ends: white space, the front
 * matter, the mark of a list item or a quote that the part does not reach
 * into, and the fence of a div that it does not hold.
 */
function contentOf(text: string, tree: Tree, part: Part): Part {
  let { from, to } = part;
  for (;;) {
    from += text.slice(from, to).search(/\S|$/);
    const node = tree.resolveInner(from, 1);
    const div = divOfFence(node);
    if (node.name.startsWith("YAML") || node.parent?.name.startsWith("YAML") === true) {
      const block = node.name === "YAMLFrontmatter" ? node : node.parent!;
      from = block.to;
    } else if (div !== undefined && from > div.from && from < lineEnd(text, div.from)) {
      return contentOf(text, tree, { from: div.from, to });
    } else if (div !== undefined && from >= lineEnd(text, div.from)) {
      from = div.to;
    } else {
      break;
    }
  }
  while (to > from) {
    to = from + text.slice(from, to).trimEnd().length;
    const node = tree.resolveInner(to, -1);
    const div = divOfFence(node);
    if (/^(?:List|Quote)Mark$|^TaskMarker$/.test(node.name)) {
      to = node.from;
    } else if (div !== undefined && div.from >= from && to <= lineEnd(text, div.from)) {
      to = div.from;
    } else {
      break;
    }
  }
  return { from, to };
}

/** The div whose fence line holds the node. */
function divOfFence(node: SyntaxNode): SyntaxNode | undefined {
  for (let at: SyntaxNode | null = node; at !== null; at = at.parent) {
    const div = at.parent;
    if (div?.name === "PandocDiv" && MARK.test(at.name)) {
      return div;
    }
  }
  return undefined;
}

function lineStart(text: string, pos: number): number {
  return text.lastIndexOf("\n", pos - 1) + 1;
}

function lineEnd(text: string, pos: number): number {
  const end = text.indexOf("\n", pos);
  return end === -1 ? text.length : end;
}

/** What stands before a block on each of its lines: the marks of its quotes, and its indentation. */
function prefixOf(text: string, { node, from }: Block): string {
  const note = node.parent;
  if (note?.name === "FootnoteRef" && lineStart(text, from) <= note.from) {
    return `${prefixOf(text, { node: note, from: note.from, to: note.to })}    `;
  }
  return text.slice(lineStart(text, from), from).replace(/[^>\s]/g, " ");
}

/** A mark in a block of its own, before or after a block. */
function besideBlock(text: string, block: Block, side: Side, mark: string): Insertion {
  const prefix = prefixOf(text, block);
  // A list begins after an empty line.
  const isList =
    block.node.name === "Paragraph" && ITEM_MARK.test(text.slice(block.from, block.to));
  const gap = isList ? `\n${prefix.trimEnd()}\n` : "\n";
  return side === "start"
    ? { at: block.from, text: comment(mark) + gap + prefix }
    : { at: block.to, text: `\n${prefix.trimEnd()}\n${prefix}${comment(mark)}` };
}

/** The blocks of a container. */
function blocksOf(text: string, container: SyntaxNode): Block[] {
  const blocks: Block[] = [];
  let caption: Block | undefined;
  for (const node of childrenOf(container)) {
    if (MARK.test(node.name) || node.name === "YAMLFrontmatter") {
      continue;
    }
    const to = node.from + text.slice(node.from, node.to).trimEnd().length;
    // The indentation of an indented code block is the mark of the block.
    const indentation =
      node.name === "CodeBlock" ? /(?: {4}|\t)$/.exec(text.slice(0, node.from)) : null;
    const from = node.from - (indentation?.[0].length ?? 0);
    const last = blocks.at(-1);
    const isCaption = node.name === "Paragraph" && TABLE_CAPTION.test(text.slice(node.from, to));
    if (isCaption && last?.node.name === "Table") {
      last.to = to;
    } else if (node.name === "Table" && last !== undefined && last === caption) {
      last.node = node;
      last.to = to;
    } else {
      blocks.push({ node, from, to });
      caption = isCaption ? blocks.at(-1) : undefined;
    }
  }
  return blocks;
}

function placeInBlocks(
  text: string,
  container: SyntaxNode,
  part: Part,
  side: Side,
  mark: string,
): Insertion {
  const pos = side === "start" ? part.from : part.to;
  const blocks = blocksOf(text, container);
  const block =
    side === "start"
      ? blocks.find(({ to }) => to > pos)
      : blocks.findLast(({ from }) => from < pos);
  if (block === undefined) {
    return besideBlock(
      text,
      { node: container, from: container.from, to: container.to },
      side,
      mark,
    );
  }
  const { node } = block;
  const isOutside = side === "start" ? pos <= block.from : pos >= block.to;
  if (node.name === "ListItem" || (CONTAINERS.has(node.name) && !isOutside)) {
    return placeInBlocks(text, node, part, side, mark);
  }
  if (TEXT_BLOCK.test(node.name)) {
    return placeInTextBlock(text, block, part, side, mark);
  }
  // A note stands at the end of the HTML: only a part inside it has its text.
  if (node.name === "FootnoteRef" && part.from >= block.from && part.to <= block.to) {
    return placeInBlocks(text, node, part, side, mark);
  }
  if (node.name === "Table" && !isOutside) {
    const cell = cellWith(text, node, part);
    if (cell !== undefined) {
      return { at: placeInline(text, cell, pos, side), text: comment(mark) };
    }
  }
  if (node.name === "FencedCode" && !isOutside) {
    const at = placeInCode(text, node, pos);
    if (at !== undefined) {
      return { at, text: inCode(mark) };
    }
  }
  return besideBlock(text, block, side, mark);
}

/** The cell of a pipe table that holds the whole part. Other tables are made of columns. */
function cellWith(text: string, table: SyntaxNode, { from, to }: Part): SyntaxNode | undefined {
  const line = text.slice(lineStart(text, from), lineEnd(text, from));
  if (text[table.from] === "+" || !line.includes("|")) {
    return undefined;
  }
  let cell: SyntaxNode | null = table.resolveInner(from, 1);
  while (cell !== null && cell.name !== "TableCell") {
    cell = cell.parent;
  }
  return cell !== null && cell.from <= from && cell.to >= to ? cell : undefined;
}

/**
 * The place of a mark in the lines of a code block, or undefined for a
 * position in its fences and for a block that a filter of Pandoc reads
 * (attributes, a drawing).
 */
function placeInCode(text: string, code: SyntaxNode, pos: number): number | undefined {
  const info = code.getChild("CodeInfo");
  if (info !== null && /\{|tikz/i.test(text.slice(info.from, info.to))) {
    return undefined;
  }
  const lines = code.getChildren("CodeText");
  if (lines.length === 0 || pos < lines[0].from || pos > lines[lines.length - 1].to) {
    return undefined;
  }
  // The indentation of the block is no code.
  const column = code.from - lineStart(text, code.from);
  return Math.max(pos, Math.min(lineStart(text, pos) + column, lineEnd(text, pos)));
}

function placeInTextBlock(
  text: string,
  block: Block,
  part: Part,
  side: Side,
  mark: string,
): Insertion {
  const { node } = block;
  const pos = side === "start" ? part.from : part.to;
  const marks = childrenOf(node).filter((child) => MARK.test(child.name));
  if (node.name !== "Paragraph") {
    // A part that holds the heading has it as a heading.
    const isHeading = node.name !== "Task";
    if (isHeading && part.from <= block.from && (side === "start" || pos >= block.to)) {
      return besideBlock(text, block, side, mark);
    }
    const opening = marks.find(({ from }) => from === node.from);
    const closing = isHeading ? marks.find(({ from }) => from > node.from) : undefined;
    const content = { from: opening?.to ?? node.from, to: closing?.from ?? block.to };
    content.from += text.slice(content.from, content.to).search(/\S|$/);
    content.to = content.from + text.slice(content.from, content.to).trimEnd().length;
    const at = placeInline(text, node, Math.min(Math.max(pos, content.from), content.to), side);
    return { at, text: comment(mark) };
  }

  const at = placeInline(text, node, pos, side);
  // A comment at the start of a line would end the paragraph, or the item
  // whose mark is there.
  const line = Math.max(lineStart(text, at), block.from);
  const [margin] = /^[\s>]*/.exec(text.slice(line, at))!;
  const itemMark = ITEM_MARK.exec(text.slice(line + margin.length, block.to));
  const isAtStart = at <= line + margin.length + (itemMark?.[0].length ?? 0);
  if (isAtStart && line > block.from) {
    let end = block.from + text.slice(block.from, line).trimEnd().length;
    if (text[end - 1] === "\\") {
      end--;
    }
    return { at: end, text: comment(mark) };
  }
  // A formula or an image that fills its paragraph has its number and its
  // caption from that, so the mark stands apart from it.
  const last = childrenOf(node).at(-1);
  const isAtElement =
    at >= block.to && last !== undefined && last.to >= at && !INLINE_CONTAINERS.has(last.name);
  return isAtStart || isAtElement
    ? besideBlock(text, block, side, mark)
    : { at, text: comment(mark) };
}

/** The place for a mark at `pos` among the inline elements of a node. */
function placeInline(text: string, node: SyntaxNode, pos: number, side: Side): number {
  const children = childrenOf(node);
  for (const [index, child] of children.entries()) {
    // The attributes of a formula, an image or a link belong to it, and those
    // at the end of a heading to the heading.
    const next = children.at(index + 1);
    const isOfHeading = node.name.includes("Heading") && index === children.length - 2;
    const to = next?.name === "PandocAttribute" && !isOfHeading ? next.to : child.to;
    if (pos <= child.from || pos >= to || child.name === "PandocAttribute") {
      continue;
    }
    if (INLINE_CONTAINERS.has(child.name)) {
      const [opening, closing] = child.getChildren(child.firstChild?.name ?? "");
      if (closing !== undefined) {
        if (pos < opening.to) {
          return child.from;
        }
        return pos > closing.from ? to : placeInline(text, child, pos, side);
      }
    }
    return side === "start" ? child.from : to;
  }
  // Pandoc reads dashes and dots that follow each other as one character.
  let at = pos;
  while (/^(?:--|\.\.)$/.test(text.slice(at - 1, at + 1))) {
    at += side === "start" ? -1 : 1;
  }
  return at;
}

/** The elements that mean nothing without the element around them. */
const PARTS_OF: Readonly<Record<string, readonly string[]>> = {
  LI: ["UL", "OL"],
  DT: ["DL"],
  DD: ["DL"],
  TR: ["TBODY", "THEAD", "TFOOT"],
  TBODY: ["TABLE"],
  THEAD: ["TABLE"],
  TFOOT: ["TABLE"],
  TD: ["TR"],
  TH: ["TR"],
};
const WITH_CONTENT = "img, svg, math, table, hr, input, video, audio, iframe, object, embed";

/**
 * Cuts the marked parts out of the HTML of a marked text. The notes that a
 * part refers to come with it, at its end, so that the link of a note and the
 * link back stay inside. A reference to a place that is not in the copy is the
 * text of its link, as in an export of a part. A relative address starts from
 * `base`, as in the copy of a browser.
 *
 * @return  {string|undefined}  The HTML, or undefined when it has no content
 */
export function markedHtml(
  html: string,
  base: string,
  parts: ReadonlyArray<string | undefined>,
): string | undefined {
  const page = new DOMParser().parseFromString(html, "text/html");
  const copy = page.createElement("div");
  for (const part of parts) {
    const content = part === undefined ? contentsOf(page) : cut(page, part);
    removeMarks(page, content);
    removeEmptyEdges(content, "firstChild", "nextSibling");
    removeEmptyEdges(content, "lastChild", "previousSibling");
    copy.append(content);
  }
  if (!hasContent(copy)) {
    return undefined;
  }
  addNotes(page, copy);

  // The lines of highlighted code are links to themselves, and its colors are
  // in the page that the copy leaves.
  for (const code of copy.querySelectorAll("pre.sourceCode")) {
    const text = code.querySelector("code") ?? code;
    text.textContent = text.textContent;
    const box = code.parentElement;
    if (box?.matches("div.sourceCode") === true && box.children.length === 1) {
      box.replaceWith(code);
    }
  }
  const places = new Set([...copy.querySelectorAll("[id]")].map(({ id }) => id));
  for (const link of copy.querySelectorAll("a[href^='#']")) {
    if (!places.has(decodeURIComponent(link.getAttribute("href")!.slice(1)))) {
      // The link back to the mark of a note is only a link.
      link.replaceWith(...(link.matches(".footnote-back") ? [] : link.childNodes));
    }
  }
  for (const name of ["src", "href"]) {
    for (const element of copy.querySelectorAll(`[${name}]`)) {
      const address = element.getAttribute(name)!;
      if (!/^(?:#|\/\/|[a-z][a-z\d+.-]*:)/i.test(address)) {
        element.setAttribute(name, new URL(address, base).href);
      }
    }
  }
  return copy.innerHTML.trim();
}

/** The contents of the whole page. */
function contentsOf(page: Document): DocumentFragment {
  const range = page.createRange();
  range.selectNodeContents(page.body);
  return range.cloneContents();
}

/** The nodes of `root` that hold marks. */
function nodesWithMarks(page: Document, root: Node, marks: RegExp, what: number): CharacterData[] {
  const walker = page.createTreeWalker(root, what);
  const nodes: CharacterData[] = [];
  while (walker.nextNode() !== null) {
    const node = walker.currentNode as CharacterData;
    if (marks.test(node.data)) {
      nodes.push(node);
    }
  }
  return nodes;
}

function removeMarks(page: Document, content: DocumentFragment): void {
  for (const mark of nodesWithMarks(page, content, /^zettlr-copy-/, NodeFilter.SHOW_COMMENT)) {
    mark.remove();
  }
  const ANY_IN_CODE = /[\u{100000}-\u{10FFFD}]/u;
  for (const code of nodesWithMarks(page, content, ANY_IN_CODE, NodeFilter.SHOW_TEXT)) {
    code.data = code.data.replace(new RegExp(ANY_IN_CODE, "gu"), "");
  }
}

/** Sets one end of `range` to a mark, and answers whether the page has the mark. */
function setToMark(page: Document, range: Range, side: Side, mark: string): boolean {
  const [inText] = nodesWithMarks(
    page,
    page.body,
    new RegExp(`^${mark}$`),
    NodeFilter.SHOW_COMMENT,
  );
  const character = inCode(mark);
  const [inLine] = nodesWithMarks(
    page,
    page.body,
    new RegExp(character, "u"),
    NodeFilter.SHOW_TEXT,
  );
  if (inText !== undefined) {
    if (side === "start") {
      range.setStartAfter(inText);
    } else {
      range.setEndBefore(inText);
    }
  } else if (inLine !== undefined) {
    const offset = inLine.data.indexOf(character);
    if (side === "start") {
      range.setStart(inLine, offset + character.length);
    } else {
      range.setEnd(inLine, offset);
    }
  }
  return inText !== undefined || inLine !== undefined;
}

function elementOf(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

/** Gives each numbered list that `node` stands in the number of its item there. */
function startAtItem(node: Node): void {
  for (let item = elementOf(node); item !== null; item = item.parentElement) {
    const list = item.parentElement;
    if (list?.tagName === "OL") {
      const number = Number(list.getAttribute("start") ?? 1) + [...list.children].indexOf(item);
      list.setAttribute("start", String(number));
    }
  }
}

/** The contents between the two marks of a part. */
function cut(whole: Document, part: string): DocumentFragment {
  const page = whole.cloneNode(true) as Document;
  const range = page.createRange();
  range.selectNodeContents(page.body);
  const isMarked = (["start", "end"] as const).map((side) =>
    setToMark(page, range, side, markName(part, side)),
  );
  if (isMarked.includes(false)) {
    return page.createDocumentFragment();
  }
  const label = elementOf(range.startContainer)?.closest("label");
  if (label != null && !label.contains(range.endContainer)) {
    // The box of a task stands before its text.
    range.setStartBefore(label);
  }
  startAtItem(range.startContainer);

  let content = range.cloneContents();
  let around = elementOf(range.commonAncestorContainer);
  const code = around?.closest("pre");
  if (code != null) {
    const inner = (code.querySelector("code") ?? page.createElement("code")).cloneNode(false);
    (inner as Element).append(content);
    return wrapped(page, code, inner);
  }
  for (;;) {
    const first = content.firstElementChild?.tagName ?? "";
    if (around === null || PARTS_OF[first]?.includes(around.tagName) !== true) {
      return content;
    }
    content = wrapped(page, around, content);
    around = around.parentElement;
  }
}

/** The content in a copy of the element around it. */
function wrapped(page: Document, around: Element, content: Node): DocumentFragment {
  const wrapper = around.cloneNode(false);
  wrapper.appendChild(content);
  const fragment = page.createDocumentFragment();
  fragment.append(wrapper);
  return fragment;
}

function hasContent(node: Node): boolean {
  return (
    node.textContent?.trim() !== "" ||
    (node.nodeType === Node.ELEMENT_NODE && (node as Element).matches(WITH_CONTENT)) ||
    (node as ParentNode).querySelector?.(WITH_CONTENT) != null
  );
}

/** Takes away the element that a cut at its very edge left empty. */
function removeEmptyEdges(
  content: Node,
  edge: "firstChild" | "lastChild",
  next: "nextSibling" | "previousSibling",
): void {
  let child = content[edge];
  while (child !== null && !hasContent(child)) {
    const following: ChildNode | null = child[next];
    if (child.nodeType === Node.ELEMENT_NODE && !/^T[DH]$/.test(child.nodeName)) {
      child.remove();
    }
    child = following;
  }
  if (child !== null) {
    removeEmptyEdges(child, edge, next);
  }
}

/** Adds the notes that the copy refers to and does not have. */
function addNotes(page: Document, copy: Element): void {
  const list = page.createElement("ol");
  for (const mark of copy.querySelectorAll("a.footnote-ref[href^='#']")) {
    const id = decodeURIComponent(mark.getAttribute("href")!.slice(1));
    const note = page.getElementById(id);
    if (note !== null && ![...copy.querySelectorAll("[id]")].some((place) => place.id === id)) {
      const number = [...note.parentElement!.children].indexOf(note) + 1;
      const copied = note.cloneNode(true) as Element;
      copied.setAttribute("value", String(number));
      list.append(copied);
    }
  }
  const notes = page.querySelector(".footnotes");
  if (list.children.length > 0 && notes !== null) {
    const section = notes.cloneNode(false) as Element;
    const rule = notes.querySelector("hr");
    section.append(...(rule === null ? [] : [rule.cloneNode()]), list);
    copy.append(section);
  }
}
