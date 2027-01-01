/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The HTML of a part of a document
 * CVM-Role:        Utility Functions
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Cuts a part of a document out of the HTML of a text in
 *                  which it stands between two marks (`marked-parts.ts`), as a
 *                  browser copies a selection of a page.
 *
 * END HEADER
 */

import { inCode, markName, type Side } from "@common/util/marked-parts";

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
  parts: ReadonlyArray<string | null>,
): string | undefined {
  const page = new DOMParser().parseFromString(html, "text/html");
  const copy = page.createElement("div");
  for (const part of parts) {
    const content = part === null ? contentsOf(page) : withoutMarks(page, cut(page, part));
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

/**
 * The contents of the whole page, which has no marks. They move out of the
 * page: no other part has content when one part is the whole text.
 */
function contentsOf(page: Document): DocumentFragment {
  const content = page.createDocumentFragment();
  content.append(...page.body.childNodes);
  return content;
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

function withoutMarks(page: Document, content: DocumentFragment): DocumentFragment {
  for (const mark of nodesWithMarks(page, content, /^zettlr-copy-/, NodeFilter.SHOW_COMMENT)) {
    mark.remove();
  }
  const ANY_IN_CODE = /[\u{100000}-\u{10FFFD}]/u;
  for (const code of nodesWithMarks(page, content, ANY_IN_CODE, NodeFilter.SHOW_TEXT)) {
    code.data = code.data.replace(new RegExp(ANY_IN_CODE, "gu"), "");
  }
  return content;
}

/** Sets one end of `range` to a mark, and answers whether the page has the mark. */
function setToMark(page: Document, range: Range, side: Side, mark: string): boolean {
  const [inText] = nodesWithMarks(
    page,
    page.body,
    new RegExp(`^${mark}$`),
    NodeFilter.SHOW_COMMENT,
  );
  if (inText !== undefined) {
    if (side === "start") {
      range.setStartAfter(inText);
    } else {
      range.setEndBefore(inText);
    }
    return true;
  }
  const character = inCode(mark);
  const [inLine] = nodesWithMarks(
    page,
    page.body,
    new RegExp(character, "u"),
    NodeFilter.SHOW_TEXT,
  );
  if (inLine === undefined) {
    return false;
  }
  const offset = inLine.data.indexOf(character);
  if (side === "start") {
    range.setStart(inLine, offset + character.length);
  } else {
    range.setEnd(inLine, offset);
  }
  return true;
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
  const places = new Set([...copy.querySelectorAll("[id]")].map(({ id }) => id));
  for (const mark of copy.querySelectorAll("a.footnote-ref[href^='#']")) {
    const id = decodeURIComponent(mark.getAttribute("href")!.slice(1));
    const note = page.getElementById(id);
    if (note !== null && !places.has(id)) {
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
