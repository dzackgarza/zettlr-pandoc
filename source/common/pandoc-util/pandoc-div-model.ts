/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Pandoc fenced-div model and semantic classification
 * CVM-Role:        Utility
 * Maintainer:      Bennie Milburn
 * License:         GNU GPL v3
 *
 * Description:     Builds a structural model of a Pandoc fenced div (ranges,
 *                  attributes, semantic family) from a Lezer syntax node.
 *                  Viewport- and view-independent so the same model serves the
 *                  editor renderer and whole-document consumers such as the
 *                  workspace reference index.
 *
 * END HEADER
 */

import {
  THEOREM_CLASS_TO_PREFIX,
  type TheoremFamilyPrefix,
} from "@common/util/pandoc-quick-reference";
import { referenceFamilyDisplayName, referenceFamilyOf } from "@dts/common/references";
import { parsePandocAttributes } from "@dzack/pandoc-editor/util/parse-pandoc-attributes";
import type { SyntaxNode } from "@lezer/common";

export type PandocDivFamily =
  "result" | "definition" | "explanation" | "task" | "warning" | "proof" | "float" | "generic";

export interface PandocDivModel {
  from: number;
  to: number;
  openFrom: number;
  openTo: number;
  contentFrom: number;
  contentTo: number;
  closeFrom: number;
  closeTo: number;
  classes: string[];
  /** The identifier, or undefined when the attributes name none. */
  id: string | undefined;
  properties: Record<string, string>;
  family: PandocDivFamily;
  label: string;
  depth: number;
}

/**
 * The minimal document surface the model builder needs. CodeMirror's `Text`
 * (i.e. `state.doc`) satisfies this directly; other consumers can adapt a
 * plain string. Kept structural so this module never imports the editor graph.
 */
export interface DivSourceDocument {
  lineAt: (pos: number) => { from: number; to: number };
  sliceString: (from: number, to: number) => string;
}

/**
 * The presentation family of every referenceable theorem family. Keying the
 * record by TheoremFamilyPrefix makes a family added to the registry a compile
 * error here rather than a div that silently renders as generic.
 */
const FAMILY_BY_THEOREM_PREFIX: Record<TheoremFamilyPrefix, PandocDivFamily> = {
  thm: "result",
  lem: "result",
  prop: "result",
  cor: "result",
  conj: "result",
  clm: "result",
  def: "definition",
  ass: "definition",
  cons: "definition",
  not: "definition",
  conv: "definition",
  rmk: "explanation",
  ex: "explanation",
  obs: "explanation",
  qst: "task",
  prob: "task",
  exr: "task",
  warn: "warning",
};

/**
 * The float families a fenced div can carry. A div is how Quarto writes a
 * figure holding subfigures, a cross-referenced table, or a listing. The
 * remaining crossref families are absent deliberately: an equation carries its
 * label on the display math and a section carries it on the heading, so a div
 * spelled that way is not an authored construct and stays generic.
 */
const FAMILY_BY_FLOAT_PREFIX: Record<string, PandocDivFamily> = {
  fig: "float",
  tbl: "float",
  lst: "float",
};

/**
 * Styled div classes outside the referenceable registry: synonyms and the
 * proof-like classes, which pandoc-crossref never numbers or labels.
 */
const UNREFERENCEABLE_DIV_CLASSES: Record<string, PandocDivFamily> = {
  fact: "explanation",
  caution: "warning",
  danger: "warning",
  error: "warning",
  proof: "proof",
  sketch: "proof",
  solution: "proof",
  prf: "proof",
  sol: "proof",
  axiom: "definition",
  hyp: "definition",
  hypothesis: "definition",
  cau: "warning",
};

export const SEMANTIC_DIV_CLASSES: Record<string, PandocDivFamily> = {
  ...Object.fromEntries(
    Object.entries(THEOREM_CLASS_TO_PREFIX).map(([divClass, prefix]) => {
      return [divClass, FAMILY_BY_THEOREM_PREFIX[prefix]];
    }),
  ),
  ...UNREFERENCEABLE_DIV_CLASSES,
};

export function humanizeClassName(className: string): string {
  const prefix = THEOREM_CLASS_TO_PREFIX[className.toLowerCase()];
  if (prefix !== undefined) {
    return referenceFamilyDisplayName(prefix);
  }
  const expanded: Record<string, string> = {
    prf: "proof",
    sol: "solution",
    hyp: "hypothesis",
    cau: "caution",
  };
  className = expanded[className.toLowerCase()] ?? className;
  return className.replace(/[._-]+/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function classifyDiv(
  classes: string[],
  id?: string,
): { family: PandocDivFamily; label: string } {
  const proofClass = classes.find((name) => SEMANTIC_DIV_CLASSES[name.toLowerCase()] === "proof");
  if (proofClass !== undefined) {
    return { family: "proof", label: humanizeClassName(proofClass) };
  }
  for (const authoredClass of classes) {
    const normalizedClass = authoredClass.toLowerCase();
    const family = SEMANTIC_DIV_CLASSES[normalizedClass];
    if (family !== undefined) {
      return { family, label: humanizeClassName(normalizedClass) };
    }
  }

  // Quarto states the kind through the crossref prefix of the label instead of
  // a class: `::: {#def-core}` is the same definition that the pandoc-crossref
  // form spells `::: {.definition}`, and `::: {#fig-x}` is a figure.
  const labelFamily = id === undefined ? undefined : referenceFamilyOf(id);
  const family =
    labelFamily === undefined
      ? undefined
      : (FAMILY_BY_THEOREM_PREFIX[labelFamily as TheoremFamilyPrefix] ??
        FAMILY_BY_FLOAT_PREFIX[labelFamily]);
  if (labelFamily !== undefined && family !== undefined) {
    return { family, label: referenceFamilyDisplayName(labelFamily) };
  }

  return {
    family: "generic",
    label: classes.length > 0 ? `.${classes[0]}` : "Div",
  };
}

/**
 * Restricts authored properties to those safe to project onto DOM elements.
 */
export function safeProperties(
  properties: Record<string, string> | undefined,
): Record<string, string> {
  if (properties === undefined) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(properties).filter(([name]) => {
      return (
        name === "role" || name === "title" || name.startsWith("aria-") || name.startsWith("data-")
      );
    }),
  );
}

/**
 * Whether the author gave the div no closing fence. Pandoc closes such a div
 * at the end of its container and warns; Flowmark shows that warning
 * (`pandoc/unclosed-fenced-div`). The div has no model: its source stays
 * visible, which shows the author where the fence is absent.
 */
export function divIsUnclosed(node: SyntaxNode): boolean {
  return node.getChildren("PandocDivMark").length === 1;
}

export function divModelFromNode(
  doc: DivSourceDocument,
  node: SyntaxNode,
): PandocDivModel | undefined {
  const marks = node.getChildren("PandocDivMark");
  const attrs = node.getChild("PandocAttribute");
  const info = node.getChild("PandocDivInfo");

  if ((!attrs && !info) || marks.length !== 2) {
    return undefined;
  }

  const openingLine = doc.lineAt(node.from);
  const openingSyntaxTo = Math.max(marks[0].to, attrs?.to ?? marks[0].to, info?.to ?? marks[0].to);
  // Pandoc permits fenced-div attributes to span physical lines. The opening
  // shell ends on the line containing the final parsed attribute token, not
  // necessarily on the colon fence's first line.
  const openingEndLine = doc.lineAt(Math.max(node.from, openingSyntaxTo - 1));
  const closingLine = doc.lineAt(node.to);
  const contentFrom = Math.min(openingEndLine.to + 1, closingLine.from);
  const attributes = attrs ? parsePandocAttributes(doc.sliceString(attrs.from, attrs.to)) : {};
  const classes = info ? [doc.sliceString(info.from, info.to)] : [];
  if (attributes.classes) {
    classes.push(...attributes.classes);
  }

  const classification = classifyDiv(classes, attributes.id);
  let depth = 0;
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === "PandocDiv") {
      depth++;
    }
  }
  return {
    from: node.from,
    to: node.to,
    openFrom: openingLine.from,
    openTo: openingEndLine.to,
    contentFrom,
    contentTo: Math.max(contentFrom, closingLine.from - 1),
    closeFrom: closingLine.from,
    closeTo: closingLine.to,
    classes,
    id: attributes.id,
    properties: safeProperties(attributes.properties),
    depth,
    ...classification,
  };
}
