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
  type PandocDiv,
} from "../markdown-utils/markdown-ast/index";
import { SEMANTIC_DIV_CLASSES } from "../util/pandoc-div-model";
import {
  isPandocIdentifierToken,
  type ParsedPandocAttributes,
  pandocAttributesFromTokens,
  pandocClassesFromTokens,
} from "../util/parse-pandoc-attributes";
import { TexCommands, texDefinitionsIn } from "../util/tex-commands";
import { language } from "./generated/authoring";
import { isReferenceableDivClass, THEOREM_CLASS_TO_PREFIX } from "./pandoc-quick-reference";
import { declaredTerms, semanticTerm } from "./semantic-term";
import { hashDocumentSource } from "./source-hash";
import {
  CROSSREF_FAMILIES,
  type DocumentReferenceSnapshot,
  type MisnamedLabel,
  type ReferenceDefinition,
  type ReferenceFamily,
  type ReferenceOccurrence,
  referenceFamilyOf,
  referenceKeyParts,
  type SourceRange,
  THEOREM_FAMILIES,
} from "./types";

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
  const misnamed: MisnamedLabel[] = [];
  const unknownPrefixes = new Set<string>();
  const texCommands = new TexCommands();
  // The clean text of the nearest preceding heading during the walk
  let currentSection: string | undefined;

  const pushDefinition = (
    located: LocatedAttribute,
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

  const visitHeading = (node: Heading): void => {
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
    const isProofLike = classes.some((divClass) => {
      const lower = divClass.toLowerCase();
      return SEMANTIC_DIV_CLASSES[lower] === "proof";
    });
    if (isProofLike || classes.some((name) => Object.hasOwn(language.numberedOnly, name))) {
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

  const visitFencedCode = (node: FencedCode): void => {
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

  // Handles attributes the parser attached to an enclosing block (table
  // caption lines, display math paragraphs, image paragraphs): the attribute
  // list trails the structure.
  const visitAttributedBlock = (node: ASTNode, previousSibling: ASTNode | undefined): void => {
    if (node.attributeRange === undefined) {
      return;
    }

    const located = locateAttribute(markdown, node.attributeRange);
    if (located === undefined) {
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

  const visit = (node: ASTNode, previousSibling?: ASTNode): void => {
    switch (node.type) {
      case "Heading":
        visitHeading(node);
        break;
      case "PandocDiv":
        visitPandocDiv(node);
        break;
      case "FencedCode":
        visitFencedCode(node);
        break;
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
        visitAttributedBlock(node, previousSibling);
        break;
      default:
        visitAttributedBlock(node, previousSibling);
    }

    let previousChild: ASTNode | undefined;
    for (const child of childNodes(node)) {
      visit(child, previousChild);
      previousChild = child;
    }
  };

  visit(ast);

  return {
    documentPath,
    sourceHash,
    definitions,
    occurrences,
    misnamed,
    unknownPrefixes: [...unknownPrefixes],
  };
}
