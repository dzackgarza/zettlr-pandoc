/**
 * Extracts the reference surface (definitions and occurrences) of a single
 * markdown document into a typed snapshot (issue #1).
 *
 * It uses no Node built-ins and no CodeMirror imports, so that each process
 * can run it.
 */

import { scanPandocAttributeList } from "@lezer/markdown";
import { markdownToAST } from "../markdown-utils/index";
import {
  type ASTNode,
  childNodes,
  type FencedCode,
  type Heading,
  type InlineCode,
  type LinkOrImage,
  type PandocDiv,
} from "../markdown-utils/markdown-ast/index";
import { mathDisplayForOpen } from "../util/math-delimiters";
import { SEMANTIC_DIV_CLASSES } from "../util/pandoc-div-model";
import {
  isPandocIdentifierToken,
  type ParsedPandocAttributes,
  pandocAttributesFromTokens,
  pandocClassesFromTokens,
} from "../util/parse-pandoc-attributes";
import { TexCommands, texDefinitionsIn } from "../util/tex-commands";
import { language } from "./generated/authoring";
import { numberedTex } from "./numbered-tex";
import { isReferenceableDivClass, THEOREM_CLASS_TO_PREFIX } from "./pandoc-quick-reference";
import { numbersTheorem } from "./reference-numbering";
import { declaredTerms, semanticTerm } from "./semantic-term";
import { hashDocumentSource } from "./source-hash";
import { texOccurrences, texReferencesIn } from "./tex-references";
import {
  CROSSREF_FAMILIES,
  type DocumentReferenceSnapshot,
  type MisnamedLabel,
  type NumberedElement,
  type ReferenceDefinition,
  type ReferenceFamily,
  type ReferenceOccurrence,
  referenceFamilyOf,
  referenceKeyParts,
  type SourceRange,
  type TexLabel,
  THEOREM_FAMILIES,
} from "./types";

type FloatKind = "fig" | "tbl" | "lst";
const FLOAT_KINDS: ReadonlySet<string> = new Set<FloatKind>(["fig", "tbl", "lst"]);
const TABLE_CAPTION = /^(?:Table)?:/u;

/**
 * An authored `{…}` attribute list with an identifier, and the exact range of
 * the attribute that supplies that identifier.
 */
export interface LocatedAttribute {
  /** The full authored id. */
  key: string;
  /** The range of the identifier attribute: `#key` or `id="key"` */
  range: SourceRange;
  /** The parsed attribute list (classes and properties) */
  attributes: ParsedPandocAttributes;
  /** The classes of the attribute list, in source order */
  classes: string[];
}

/**
 * Scans the attribute list the parser found at `attributeRange` and locates
 * the attribute that supplies its identifier.
 *
 * This is the single id-token locator for reference extraction consumers.
 * The range comes from the parser, so a scan that does not reproduce it is a
 * parser defect and throws.
 *
 * @param   {string}       markdown        The full markdown source
 * @param   {SourceRange}  attributeRange  The parser's range of the `{…}` list
 *
 * @return  {LocatedAttribute|undefined}   The located id, if one is authored
 */
export function locateAttribute(
  markdown: string,
  attributeRange: SourceRange,
): LocatedAttribute | undefined {
  const scanned = scanPandocAttributeList(markdown, attributeRange.from);
  if (scanned.status !== "match" || scanned.value.to !== attributeRange.to) {
    throw new Error(
      `Parser attribute range [${attributeRange.from},${attributeRange.to}] is not one Pandoc attribute list`,
    );
  }

  const identifier = scanned.value.tokens.findLast(isPandocIdentifierToken);
  if (identifier === undefined) {
    return undefined;
  }

  return {
    key: identifier.value,
    range: { from: identifier.from, to: identifier.to },
    attributes: pandocAttributesFromTokens(scanned.value.tokens),
    classes: pandocClassesFromTokens(scanned.value.tokens),
  };
}

/** Whether divs of these classes, such as a proof, never are a target. */
function isUntargetableDiv(classes: readonly string[]): boolean {
  return classes.some(
    (name) =>
      SEMANTIC_DIV_CLASSES[name.toLowerCase()] === "proof" ||
      Object.hasOwn(language.numberedOnly, name),
  );
}

/**
 * The definition that an attribute list supplies, if it supplies one. The list
 * and the kind of its owner decide this, not the content of the owner, so an
 * editor can ask it for one list of a long div.
 *
 * @param   {string}   list    The source of the `{…}` list
 * @param   {boolean}  ofADiv  Whether a fenced div owns the list
 *
 * @return  {LocatedAttribute|undefined}  The id, with its range in the list
 */
export function definitionInAttributeList(
  list: string,
  ofADiv: boolean,
): LocatedAttribute | undefined {
  const located = locateAttribute(list, { from: 0, to: list.length });
  return located === undefined ||
    referenceFamilyOf(located.key) === undefined ||
    (ofADiv && isUntargetableDiv(located.classes))
    ? undefined
    : located;
}

/**
 * Returns the alt text of the first image descendant, used as the title of
 * figure definitions.
 *
 * @param   {ASTNode}  node  The subtree to search
 *
 * @return  {string|undefined}  The alt text, if an image exists
 */
function firstImageAlt(node: ASTNode): string | undefined {
  if (node.type === "Image") {
    return node.alt.value;
  }

  for (const child of childNodes(node)) {
    const alt = firstImageAlt(child);
    if (alt !== undefined) {
      return alt;
    }
  }

  return undefined;
}

function classesOf(node: ASTNode): string[] {
  const classes = node.attributes.class ?? [];
  return typeof classes === "string" ? [classes] : classes;
}

function isParagraph(node: ASTNode | undefined): node is ASTNode {
  return node?.name === "Paragraph";
}

function isDisplayMath(node: ASTNode): node is InlineCode {
  return node.type === "InlineCode" && mathDisplayForOpen(node.info) === true;
}

/** The images in a node, in their order. */
function imagesIn(node: ASTNode): LinkOrImage[] {
  return node.type === "Image" ? [node] : childNodes(node).flatMap(imagesIn);
}

/** Whether a code block or a code span is raw TeX: ```` ```{=latex} ```` or `` `…`{=latex} ``. */
function isRawTexCode(markdown: string, node: InlineCode | FencedCode): boolean {
  const attribute =
    node.type === "FencedCode" ? node.info.trim() : markdown.slice(node.to, node.to + 8);
  return /^\{=(?:latex\}|tex\})/u.test(attribute);
}

/** Whether Pandoc makes paragraphs of the texts in the items of a list: a blank line is between two of its blocks. */
function isLoose(markdown: string, items: readonly ASTNode[]): boolean {
  const gaps = (nodes: readonly ASTNode[]): boolean =>
    nodes.some(
      (node, index) =>
        index > 0 && /\n[ \t>]*\n/u.test(markdown.slice(nodes[index - 1].to, node.from)),
    );
  return gaps(items) || items.some((item) => gaps(childNodes(item)));
}

/**
 * Returns the offset of the first character of the line containing pos.
 */
function lineStart(markdown: string, pos: number): number {
  return markdown.lastIndexOf("\n", pos) + 1;
}

/**
 * Returns the complete authored line containing pos (without the newline).
 */
function lineAt(markdown: string, pos: number): string {
  const end = markdown.indexOf("\n", pos);
  return markdown.slice(lineStart(markdown, pos), end === -1 ? markdown.length : end);
}

/**
 * Returns the heading text without its trailing attribute block, i.e. the
 * text used for section titles and `enclosingSection`.
 *
 * @param   {Heading}  node  The heading node
 *
 * @return  {string}         The clean heading text
 */
function headingText(node: Heading): string {
  if (Object.keys(node.attributes).length > 0 && node.content.endsWith("}")) {
    const brace = node.content.lastIndexOf("{");
    if (brace !== -1) {
      return node.content.slice(0, brace).trim();
    }
  }

  return node.content.trim();
}

/**
 * Extracts every supported reference definition and occurrence from the
 * given document, in document order, with exact authored ranges.
 *
 * @param   {string}  documentPath  The document's path (snapshot identity)
 * @param   {string}  markdown      The full markdown source
 *
 * @return  {DocumentReferenceSnapshot}  The typed reference snapshot
 */
export function extractReferences(
  documentPath: string,
  markdown: string,
): DocumentReferenceSnapshot {
  return extractReferencesFromAST(documentPath, markdown, markdownToAST(markdown));
}

/**
 * Same extraction as extractReferences(), but over an already-parsed AST of
 * exactly the given markdown source. This is the seam for callers (FSAL's
 * file parser) that already hold the document's AST from a shared parse pass
 * and must not parse twice; both entry points produce identical snapshots.
 *
 * @param   {string}   documentPath  The document's path (snapshot identity)
 * @param   {string}   markdown      The full markdown source the AST was
 *                                   parsed from (ranges and hash source)
 * @param   {ASTNode}  ast           The parsed AST of that exact source
 *
 * @return  {DocumentReferenceSnapshot}  The typed reference snapshot
 */
export function extractReferencesFromAST(
  documentPath: string,
  markdown: string,
  ast: ASTNode,
): DocumentReferenceSnapshot {
  const sourceHash = hashDocumentSource(markdown);
  const definitions: ReferenceDefinition[] = [];
  const occurrences: ReferenceOccurrence[] = [];
  const texLabels: TexLabel[] = [];
  const misnamed: MisnamedLabel[] = [];
  const unknownPrefixes = new Set<string>();
  const numbered: NumberedElement[] = [];
  const numberedAt: number[] = [];
  const count = (node: ASTNode, ...elements: NumberedElement[]): void => {
    numbered.push(...elements);
    numberedAt.push(...elements.map(() => node.from));
  };
  /** The texts of the items of tight lists, which are no paragraphs to Pandoc. */
  const plainTexts = new Set<ASTNode>();
  const texCommands = new TexCommands();
  // The clean text of the nearest preceding heading during the walk
  let currentSection: string | undefined;

  const pushDefinition = (
    located: Pick<LocatedAttribute, "key" | "range" | "classes" | "attributes">,
    sourceKind: ReferenceDefinition["sourceKind"],
    title: string | undefined,
    previewSource: string,
  ): void => {
    const family = referenceFamilyOf(located.key);
    if (family === undefined) {
      // Structurally not a definition: empty key or unsupported family.
      return;
    }

    const texDefinitions = texCommands.usedBy(previewSource);
    const terms = declaredTerms(located.classes, located.attributes.properties?.defines);
    definitions.push({
      ...(terms ? { terms } : {}),
      key: located.key,
      family,
      sourceKind,
      documentPath,
      range: located.range,
      classes: located.classes,
      title,
      previewSource,
      ...(texDefinitions === "" ? {} : { texDefinitions }),
      enclosingSection: currentSection,
      sourceHash,
    });
  };

  /** The label of an element that counts, if a reference finds it. */
  const labelled = (
    key: string | undefined,
    family?: ReferenceFamily,
  ): { label: string } | Record<string, never> => {
    const own = key === undefined ? undefined : referenceFamilyOf(key);
    return key === undefined || own === undefined || (family !== undefined && own !== family)
      ? {}
      : { label: key };
  };

  /**
   * The attribute list behind an image or a formula. pandoc-crossref reads
   * that of a formula after a space too.
   */
  const attributesAfter = (node: ASTNode): LocatedAttribute | undefined => {
    const from =
      node.type === "Image"
        ? node.to
        : node.to + (/^[ \t]*\n?[ \t]*/u.exec(markdown.slice(node.to))?.[0].length ?? 0);
    if (markdown[from] !== "{") {
      return undefined;
    }
    const scanned = scanPandocAttributeList(markdown, from);
    return scanned.status === "match"
      ? locateAttribute(markdown, { from, to: scanned.value.to })
      : undefined;
  };

  /** The attribute list that an image or a formula defines itself with. */
  const ownAttributes = (node: ASTNode): LocatedAttribute | undefined => {
    if (node.type !== "Image" && !isDisplayMath(node)) {
      return undefined;
    }
    const located = attributesAfter(node);
    return located !== undefined &&
      (node.type === "Image" || referenceFamilyOf(located.key) === "eq")
      ? located
      : undefined;
  };

  /** The lines from the start of a node to the end of the line at `to`. */
  const linesFrom = (node: ASTNode, to: number): string => {
    const end = markdown.indexOf("\n", to);
    return markdown.slice(lineStart(markdown, node.from), end === -1 ? markdown.length : end);
  };

  /** Takes the labels of a piece of TeX, and its references. */
  const readTex = (node: ASTNode): TexLabel[] => {
    const found = texReferencesIn(markdown.slice(node.from, node.to), node.from);
    occurrences.push(...texOccurrences(found, documentPath, sourceHash));
    return found.labels;
  };

  /**
   * Counts what a piece of raw TeX numbers, and defines the labels of its rows.
   * Each other label in it is one for the references of TeX alone.
   */
  const visitTex = (node: ASTNode, source: string, counts: boolean): void => {
    const rows = numberedTex(source);
    if (counts) {
      count(node, ...rows.map(({ kind, label }) => ({ kind, ...labelled(label, "eq") })));
    }
    const ofRows = new Set(rows.map(({ label }) => label));
    for (const { key, range } of readTex(node)) {
      if (ofRows.delete(key) && referenceFamilyOf(key) === "eq") {
        pushDefinition(
          { key, range, classes: [], attributes: {} },
          "tex-label",
          undefined,
          markdown.slice(node.from, node.to),
        );
      } else {
        texLabels.push({ key, range });
      }
    }
  };

  const visitDisplayMath = (node: InlineCode, counts: boolean): void => {
    const located = ownAttributes(node);
    if (located !== undefined) {
      pushDefinition(located, "crossref-attr", undefined, linesFrom(node, located.range.to));
      if (counts) {
        count(node, { kind: "eq", label: located.key });
      }
      texLabels.push(...readTex(node));
      return;
    }
    visitTex(node, node.source, counts);
  };

  const visitImage = (node: LinkOrImage): void => {
    const located = attributesAfter(node);
    if (located !== undefined) {
      pushDefinition(
        located,
        "crossref-attr",
        node.alt.value,
        lineAt(markdown, located.range.from),
      );
    }
  };

  /**
   * Counts a paragraph that is an image with a caption, which Pandoc makes a
   * figure, or the caption of a table.
   */
  const countParagraph = (
    node: ASTNode,
    previous: ASTNode | undefined,
    next: ASTNode | undefined,
  ): void => {
    const text = markdown.slice(node.from, node.to);
    if (TABLE_CAPTION.test(text) && (previous?.type === "Table" || next?.type === "Table")) {
      const located =
        node.attributeRange === undefined
          ? undefined
          : locateAttribute(markdown, node.attributeRange);
      count(node, { kind: "tbl", ...labelled(located?.key, "tbl") });
      return;
    }
    const [image, ...others] = childNodes(node).filter(
      (child) => child.type !== "Text" || child.value.trim() !== "",
    );
    if (
      plainTexts.has(node) ||
      image?.type !== "Image" ||
      others.length > 0 ||
      image.alt.value.trim() === ""
    ) {
      return;
    }
    const attributes = scanPandocAttributeList(markdown, image.to);
    const end = attributes.status === "match" ? attributes.value.to : image.to;
    if (
      markdown.slice(node.from, image.from).trim() === "" &&
      markdown.slice(end, node.to).trim() === ""
    ) {
      count(node, { kind: "fig", ...labelled(attributesAfter(image)?.key, "fig") });
    }
  };

  /** Counts a div that is numbered. The answer says whether the blocks in it count too. */
  const countDiv = (node: PandocDiv): boolean => {
    const located =
      node.attributeRange === undefined
        ? undefined
        : locateAttribute(markdown, node.attributeRange);
    const family = located === undefined ? undefined : referenceFamilyOf(located.key);
    const [divClass] = classesOf(node);
    if (divClass !== undefined && numbersTheorem(divClass)) {
      count(node, { kind: "theorem", divClass, ...labelled(located?.key) });
      return true;
    }
    if (located === undefined || family === undefined) {
      return true;
    }
    if (FLOAT_KINDS.has(family)) {
      const kind = family as FloatKind;
      count(
        node,
        kind === "fig"
          ? {
              kind,
              label: located.key,
              parts: imagesIn(node).map(
                (image) => labelled(attributesAfter(image)?.key, "fig").label ?? null,
              ),
            }
          : { kind, label: located.key },
      );
      return false;
    }
    // Quarto numbers a theorem by its label alone.
    const theorem = language.theorems.find(({ prefix }) => prefix === family);
    if (
      divClass === undefined &&
      theorem !== undefined &&
      referenceKeyParts(located.key)?.separator === "-"
    ) {
      count(node, { kind: "theorem", divClass: theorem.divClass, label: located.key });
    }
    return true;
  };

  const visitHeading = (node: Heading, counts: boolean, listed: boolean): void => {
    const key =
      node.attributeRange === undefined
        ? undefined
        : locateAttribute(markdown, node.attributeRange)?.key;
    count(node, {
      kind: "heading",
      level: node.level,
      ...(counts && !classesOf(node).includes("unnumbered") ? {} : { unnumbered: true }),
      ...(listed ? {} : { unlisted: true }),
      ...labelled(key, "sec"),
    });
    if (node.attributeRange !== undefined) {
      const located = locateAttribute(markdown, node.attributeRange);
      if (located !== undefined) {
        const title = headingText(node);
        pushDefinition(
          located,
          "crossref-attr",
          title === "" ? undefined : title,
          lineAt(markdown, located.range.from),
        );
      }
    }

    currentSection = headingText(node);
  };

  /**
   * The caption paragraph of a pandoc-crossref wrapping div: the last child
   * block that is prose — not a fence line, not a code block, and without an
   * image descendant. Subfigure groups author it below the images; wrapped
   * listings author it above the code block.
   */
  const wrappingDivCaption = (node: PandocDiv, family: ReferenceFamily): string | undefined => {
    const children = childNodes(node);
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (child.type === "FencedCode" || firstImageAlt(child) !== undefined) {
        continue;
      }
      const text = markdown.slice(child.from, child.to).trim();
      if (text === "" || /^:{3,}/.test(text)) {
        continue; // Empty inter-block runs and the div's own fence lines
      }
      return family === "tbl" && text.startsWith(":") ? text.slice(1).trim() : text;
    }
    return undefined;
  };

  const firstChildHeadingText = (node: PandocDiv): string | undefined => {
    for (const child of childNodes(node)) {
      if (child.type === "Heading") {
        const title = headingText(child as Heading);
        return title === "" ? undefined : title;
      }
    }
    return undefined;
  };

  const visitPandocDiv = (node: PandocDiv): void => {
    if (node.attributeRange === undefined) {
      return;
    }

    const located = locateAttribute(markdown, node.attributeRange);
    if (located === undefined) {
      return;
    }

    // Theorem-like divs define targets through their class registry;
    // proof-like and other non-referenceable div classes never do.
    const classes = located.classes;
    if (isUntargetableDiv(classes)) {
      return;
    }

    const theoremTitle =
      located.attributes.properties?.title ??
      located.attributes.properties?.name ??
      firstChildHeadingText(node);

    const divClass = classes.find(isReferenceableDivClass);
    if (divClass !== undefined) {
      const parts = referenceKeyParts(located.key);
      if (parts?.separator === ":" && referenceFamilyOf(located.key) === undefined) {
        const prefix = THEOREM_CLASS_TO_PREFIX[divClass.toLowerCase()];
        misnamed.push({
          key: located.key,
          corrected: `${prefix}:${parts.remainder}`,
          range: located.range,
        });
        return;
      }
      pushDefinition(
        located,
        "theorem-div",
        theoremTitle,
        markdown.slice(lineStart(markdown, node.from), node.to),
      );
      return;
    }

    // pandoc-crossref wrapping/subfigure forms (issue #1, review A1) and
    // Quarto classless theorem divs (::: {#def-core}, ::: {#thm-main}):
    const family = referenceFamilyOf(located.key);
    if (family !== undefined) {
      if ((CROSSREF_FAMILIES as readonly string[]).includes(family)) {
        pushDefinition(
          located,
          "crossref-attr",
          located.attributes.properties?.title ??
            located.attributes.properties?.name ??
            wrappingDivCaption(node, family),
          markdown.slice(lineStart(markdown, node.from), node.to),
        );
      } else if ((THEOREM_FAMILIES as readonly string[]).includes(family)) {
        pushDefinition(
          located,
          "theorem-div",
          theoremTitle,
          markdown.slice(lineStart(markdown, node.from), node.to),
        );
      }
    }
  };

  const visitFencedCode = (node: FencedCode, counts: boolean): void => {
    if (isRawTexCode(markdown, node)) {
      texLabels.push(...readTex(node));
    }
    if (node.attributeRange === undefined) {
      return;
    }

    const located = locateAttribute(markdown, node.attributeRange);
    if (located !== undefined) {
      pushDefinition(
        located,
        "crossref-attr",
        located.attributes.properties?.caption,
        markdown.slice(lineStart(markdown, node.from), node.to),
      );
      if (counts && referenceFamilyOf(located.key) === "lst") {
        count(node, { kind: "lst", label: located.key });
      }
    }
  };

  const tablePreviewSource = (
    captionNode: ASTNode,
    precedingNode: ASTNode | undefined,
    family: ReturnType<typeof referenceFamilyOf>,
  ): string | undefined => {
    if (family !== "tbl" || precedingNode?.type !== "Table") {
      return undefined;
    }
    if (markdown.slice(precedingNode.to, captionNode.from).trim() !== "") {
      return undefined;
    }
    return markdown.slice(precedingNode.from, captionNode.to);
  };

  // Handles attributes the parser attached to an enclosing block, such as the
  // caption line of a table. The list behind an image or a formula is read
  // with it.
  const visitAttributedBlock = (node: ASTNode, previousSibling: ASTNode | undefined): void => {
    if (node.attributeRange === undefined) {
      return;
    }

    const located = locateAttribute(markdown, node.attributeRange);
    if (
      located === undefined ||
      childNodes(node).some((child) => ownAttributes(child)?.range.from === located.range.from)
    ) {
      return;
    }

    const family = referenceFamilyOf(located.key);
    let title: string | undefined;
    if (family === "fig") {
      title = firstImageAlt(node);
    } else if (family === "tbl") {
      // A table caption line is authored as `: Caption {#tbl:key}`
      const caption = markdown.slice(node.from, node.attributeRange.from).trim();
      if (caption.startsWith(":")) {
        title = caption.slice(1).trim();
      }
    }

    const tableSource = tablePreviewSource(node, previousSibling, family);
    pushDefinition(
      located,
      "crossref-attr",
      title,
      tableSource === undefined ? lineAt(markdown, located.range.from) : tableSource,
    );
  };

  /**
   * @param  {boolean}  counts  Whether the elements in the node have numbers of their own
   * @param  {boolean}  listed  Whether the outline lists the headings in the node
   */
  const visit = (
    node: ASTNode,
    counts: boolean,
    listed: boolean,
    previousSibling?: ASTNode,
    nextSibling?: ASTNode,
  ): void => {
    let countsInside = counts;
    switch (node.type) {
      case "Heading":
        visitHeading(node, counts, listed);
        break;
      case "PandocDiv":
        countsInside = counts && countDiv(node);
        visitPandocDiv(node);
        break;
      case "PandocSpan": {
        // A label can be on a span around a formula.
        const located =
          node.attributeRange === undefined
            ? undefined
            : locateAttribute(markdown, node.attributeRange);
        if (counts && located !== undefined && referenceFamilyOf(located.key) === "eq") {
          count(node, { kind: "eq", label: located.key });
          countsInside = false;
        }
        visitAttributedBlock(node, previousSibling);
        break;
      }
      case "FencedCode":
        visitFencedCode(node, counts);
        break;
      case "OrderedList":
      case "BulletList":
        if (!isLoose(markdown, node.items)) {
          for (const text of node.items.flatMap(childNodes).filter(isParagraph)) {
            plainTexts.add(text);
          }
        }
        break;
      case "Image":
        visitImage(node);
        break;
      case "InlineCode": {
        const display = mathDisplayForOpen(node.info);
        if (display === true) {
          visitDisplayMath(node, counts);
        } else if (display === false || isRawTexCode(markdown, node)) {
          texLabels.push(...readTex(node));
        }
        break;
      }
      case "Citation": {
        const cluster = node.value;
        const syntaxKind = cluster.startsWith("[") ? "bracketed" : "bare";
        const term = semanticTerm(cluster);
        for (const [index, item] of node.parsedCitation.items.entries()) {
          const key = term?.owner ?? item.id;
          const family = referenceFamilyOf(key);
          if (family === undefined) {
            // Bibliography citations (e.g. @Ols04) are never occurrences.
            if (referenceKeyParts(key)?.separator === ":") {
              unknownPrefixes.add(key);
            }
            continue;
          }

          const range = node.keyRanges[index];
          const token = markdown.slice(range.from, range.to);
          const offset = term?.ownerOffset ?? token.indexOf(key);
          occurrences.push({
            key,
            ...(token === "@" + key
              ? {}
              : {
                  wrapper: {
                    before: token.slice(0, offset),
                    after: token.slice(offset + key.length),
                  },
                }),
            family,
            range,
            syntaxKind,
            clusterRaw: cluster,
            documentPath,
            sourceHash,
          });
        }
        break;
      }
      case "RawBlock":
      case "RawInline":
        texCommands.add(texDefinitionsIn(node.source));
        visitTex(node, node.source, counts);
        visitAttributedBlock(node, previousSibling);
        break;
      default:
        if (counts && isParagraph(node)) {
          countParagraph(node, previousSibling, nextSibling);
        }
        visitAttributedBlock(node, previousSibling);
    }

    const children = childNodes(node);
    const listsHeadings = listed && (node.type === "PandocDiv" || node.name === "Document");
    for (const [index, child] of children.entries()) {
      visit(child, countsInside, listsHeadings, children[index - 1], children[index + 1]);
    }
  };

  visit(ast, true, true);

  return {
    documentPath,
    sourceHash,
    definitions,
    occurrences,
    texLabels,
    misnamed,
    unknownPrefixes: [...unknownPrefixes],
    numbered,
    numberedAt,
  };
}
