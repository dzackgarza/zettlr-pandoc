/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        activeTikzField, activeTikz
 * CVM-Role:        CodeMirror 6 StateField
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The TikZ block that the author is at, with an identity that
 *                  stays while the author edits in the block or anywhere else
 *                  in the document, and while the caret is outside every
 *                  block. The live preview keeps the last good figure of a
 *                  block by this identity.
 *
 * END HEADER
 */

import { type ChangeDesc, type EditorState, MapMode, StateField } from "@codemirror/state";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import type { TikzSourceBlock } from "@dzack/pandoc-editor/tikz/source-block";
import { documentTexCommands } from "@dzack/pandoc-editor/util/document-tex-commands";
import {
  revealingSelection,
  revealingSelectionField,
} from "@dzack/pandoc-editor/util/revealing-selection";
import { v4 as uuid4 } from "uuid";
import { activeTikzBlock } from "../tikz-block";

export interface ActiveTikzBlock extends TikzSourceBlock {
  /** Names the block. */
  block: string;
}

interface CaretBlocks {
  /** The block that has the caret now. */
  active: ActiveTikzBlock | null;
  /** The block that had the caret last, at its present position. */
  last: { block: string; from: number } | null;
}

interface MappedBlock {
  block: string;
  /** Text that arrives at the start of the block may belong to it or not. */
  from: [min: number, max: number];
}

/** Null when the author deleted the text on both sides of the start of the block. */
function mapped(last: CaretBlocks["last"], changes: ChangeDesc): MappedBlock | null {
  const from = last === null ? null : changes.mapPos(last.from, 1, MapMode.TrackDel);
  return last === null || from === null
    ? null
    : { block: last.block, from: [changes.mapPos(last.from, -1), from] };
}

function caretBlocks(state: EditorState, last: MappedBlock | null): CaretBlocks {
  const found = activeTikzBlock(state);
  if (found === null) {
    return { active: null, last: last === null ? null : { block: last.block, from: last.from[1] } };
  }
  const continues = last !== null && found.from >= last.from[0] && found.from <= last.from[1];
  const block = continues ? last.block : uuid4();
  return { active: { ...found, block }, last: { block, from: found.from } };
}

export const activeTikzField = StateField.define<CaretBlocks>({
  create: (state) => caretBlocks(state, null),
  update: (value, tr) =>
    !tr.docChanged &&
    revealingSelection(tr.startState) === revealingSelection(tr.state) &&
    syntaxTree(tr.startState) === syntaxTree(tr.state)
      ? value
      : caretBlocks(tr.state, mapped(value.last, tr.changes)),
  // The block carries the definitions that its figure uses, and it is the one
  // that shows its source.
  provide: () => [documentTexCommands, revealingSelectionField],
});

/** The TikZ block that the author is at. A document that still loads has none. */
export function activeTikz(state: EditorState): ActiveTikzBlock | null {
  return state.field(activeTikzField, false)?.active ?? null;
}
