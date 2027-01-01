/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikZ block recognition
 * CVM-Role:        Utility
 * License:         GNU GPL v3
 *
 * Description:     Owns the single editor-side definition of a supported
 *                  TikZ source block. Both the inline renderer and the
 *                  microlocal live-preview surface consume this module so
 *                  they cannot disagree about which source the user is
 *                  editing or which bytes are sent to the render service.
 *
 * END HEADER
 */

import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import {
  type RawTexBlock,
  rawTikzBlocks,
  type TikzSourceBlock,
} from "@dzack/pandoc-editor/tikz/source-block";
import {
  fencedTikzBlock,
  usesOwnedTikzTemplate,
} from "@dzack/pandoc-editor/tikz/tikz-source-blocks";
import { codeBlockSource } from "@dzack/pandoc-editor/util/code-block-source";
import { texCommandsAt } from "@dzack/pandoc-editor/util/document-tex-commands";
import {
  rawBlockLineRangesFromNode,
  rawBlockSourceFromNode,
} from "@dzack/pandoc-editor/util/raw-latex-block";
import { revealingSelection } from "@dzack/pandoc-editor/util/revealing-selection";
import type { SyntaxNodeRef } from "@lezer/common";

/** The text of a raw TeX block without the marks of a quote or a list around it. */
export function rawTexBlockOf(state: EditorState, node: SyntaxNodeRef): RawTexBlock {
  const read = (from: number, to: number): string => state.sliceDoc(from, to);
  return {
    from: node.from,
    to: node.to,
    source: rawBlockSourceFromNode(node.node, read),
    sourceLineRanges: rawBlockLineRangesFromNode(node.node, read),
  };
}

/**
 * The TikZ sources that one Markdown syntax node represents. A LaTeX figure can
 * hold several; a node that is none of the supported forms has none.
 */
export function tikzBlocksForNode(state: EditorState, node: SyntaxNodeRef): TikzSourceBlock[] {
  if (node.type.name === "RawBlock") {
    return rawTikzBlocks(rawTexBlockOf(state, node), texCommandsAt(state, node.from));
  }
  const info = node.type.name === "FencedCode" ? node.node.getChild("CodeInfo") : null;
  const code = info === null ? null : codeBlockSource(node.node, state.sliceDoc.bind(state));
  if (info === null || code === null) {
    return [];
  }
  const block = fencedTikzBlock(node, state.sliceDoc(info.from, info.to), code, (source) =>
    texCommandsAt(state, node.from).usedBy(source),
  );
  return block === undefined ? [] : [block];
}

/**
 * Returns the supported TikZ block that the author is at, if any: the one that
 * shows its source for the main caret. A caret that came into a block by
 * turning pages, or that a pressed pointer still moves, opens none.
 *
 * The syntax node under the caret may be a link/attribute/etc. nested inside
 * the paragraph, or CodeText inside a fenced block, so walk upward until the
 * renderer-level block node is reached rather than inspecting only the leaf.
 */
export function activeTikzBlock(state: EditorState): TikzSourceBlock | null {
  const selection = revealingSelection(state).main;
  // Rendered widgets use the editor's normal edit-first activation semantics:
  // clicking one selects the full source range. In that state the selection
  // head is exactly at the block's closing boundary, where resolveInner(...,
  // +1) belongs to whatever follows the block. Resolve from the selection's
  // inside/start edge for a non-empty selection so the sidecar and CodeMirror
  // agree that the just-activated rendered object is being edited.
  const probe = selection.empty ? selection.head : selection.from;
  const assoc = probe === state.doc.length ? -1 : 1;
  let node = syntaxTree(state).resolveInner(probe, assoc);

  while (node.parent !== null && node.type.name !== "RawBlock" && node.type.name !== "FencedCode") {
    node = node.parent;
  }

  const block = tikzBlocksForNode(state, node).find(
    ({ from, to }) => selection.to >= from && selection.from <= to,
  );
  return block !== undefined && usesOwnedTikzTemplate(block) ? block : null;
}

/**
 * Returns the TikZ/TikZCD block containing an arbitrary document position.
 * Unlike `activeTikzBlock`, this is selection-independent and is therefore
 * suitable for completion/language services.
 */
export function tikzBlockAt(state: EditorState, pos: number): TikzSourceBlock | null {
  const bounded = Math.max(0, Math.min(pos, state.doc.length));
  for (const [probe, assoc] of [
    [bounded, -1],
    [bounded, 1],
  ] as const) {
    let node = syntaxTree(state).resolveInner(probe, assoc);
    while (
      node.parent !== null &&
      node.type.name !== "RawBlock" &&
      node.type.name !== "FencedCode"
    ) {
      node = node.parent;
    }
    const block = tikzBlocksForNode(state, node).find(
      ({ sourceFrom, sourceTo }) => bounded >= sourceFrom && bounded <= sourceTo,
    );
    if (block !== undefined) {
      return block;
    }
  }
  return null;
}
