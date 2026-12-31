/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Reference key-edit prompt extension
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Detects direct edits of authored definition-id tokens
 *                  (issue #1 Phase 6; contract locked by
 *                  test/reference-create-label.spec.ts): when the primary
 *                  selection LEAVES an edited definition-id range whose key
 *                  now differs from the key before the edit, the extension
 *                  emits EXACTLY ONE prompt intent
 *                  { documentPath, oldKey, newKey, range } where range spans
 *                  the post-edit authored identifier attribute.
 *
 *                  The intent is a SIGNAL only: acting on it (confirming and
 *                  running the workspace rename over the
 *                  preview-/commit-reference-rename ipc protocol) is host
 *                  wiring, and declining is host behavior — the authored
 *                  edit stays and the Phase 4 diagnostics flag the stale
 *                  uses. After one prompt only a NEW edit followed by a new
 *                  departure can prompt again.
 *
 *                  The edited ids are a state field, so an edit that the
 *                  author has not left yet stays with the state of a hidden
 *                  tab. An edit reads the attribute lists that it touches and
 *                  the blocks that they belong to, never the document (#262).
 *
 * END HEADER
 */

import { type EditorState, type Extension, StateField, type Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import type { SyntaxNode } from "@lezer/common";

/**
 * The prompt intent emitted when the selection leaves an edited
 * definition-id range whose key changed.
 */
export interface ReferenceKeyEditPromptIntent {
  documentPath: string;
  /** The key of the definition before the edit */
  oldKey: string;
  /** The authored replacement key currently in the buffer */
  newKey: string;
  /** The exact post-edit range of the authored identifier attribute */
  range: SourceRange;
}

export interface ReferenceKeyEditPromptConfig {
  /** The edited document's path (snapshot identity of the intents) */
  documentPath: string;
  /** Called exactly once per departure from an edited, key-changed id */
  onPrompt: (intent: ReferenceKeyEditPromptIntent) => void;
}

interface DefinitionId {
  key: string;
  from: number;
  to: number;
}

/** An id that an edit touched and that the selection has not left since. */
interface EditedId {
  /** The key before the first edit; none for an id that the edit created. */
  oldKey: string | undefined;
  from: number;
  to: number;
  /** Whether the primary selection was in the range after the last transaction. */
  headInside: boolean;
}

interface EditedIds {
  edited: readonly EditedId[];
  /** The changed ids that the selection left with the last transaction. */
  left: ReadonlyArray<Omit<ReferenceKeyEditPromptIntent, "documentPath">>;
}

const NONE: EditedIds = { edited: [], left: [] };

/**
 * The block that an attribute list belongs to. The source of a block at the
 * top level of the document or of a div is Markdown of its own, without the
 * prefix of a list or a quote.
 */
function blockOf(node: SyntaxNode): SyntaxNode {
  let block = node;
  while (
    block.parent !== null &&
    !block.parent.type.isTop &&
    (block === node || block.parent.name !== "PandocDiv")
  ) {
    block = block.parent;
  }
  return block;
}

/** The definition ids of the attribute lists that touch a range. */
function definitionIds(state: EditorState, from: number, to: number): DefinitionId[] {
  const blocks = new Map<number, SyntaxNode>();
  syntaxTree(state).iterate({
    from,
    to,
    enter: ({ name, node }) => {
      // The info string of a fenced code block can be an attribute list.
      if (name === "PandocAttribute" || name === "CodeInfo") {
        const block = blockOf(node);
        blocks.set(block.from, block);
      }
    },
  });
  return [...blocks.values()].flatMap((block) =>
    extractReferences("", state.sliceDoc(block.from, block.to))
      .definitions.map(({ key, range }) => ({
        key,
        from: block.from + range.from,
        to: block.from + range.to,
      }))
      .filter((id) => id.from <= to && id.to >= from),
  );
}

function mapEdits(edited: readonly EditedId[], transaction: Transaction): EditedId[] {
  const { changes, startState, state } = transaction;
  const known = [...edited];
  const add = (id: DefinitionId, oldKey: string | undefined): void => {
    if (!known.some((other) => other.from <= id.to && other.to >= id.from)) {
      const head = startState.selection.main.head;
      const headInside = head >= id.from && head <= id.to;
      known.push({ oldKey, from: id.from, to: id.to, headInside });
    }
  };
  changes.iterChangedRanges((from, to) => {
    if (edited.some((id) => id.from <= from && id.to >= to)) {
      return;
    }
    for (const id of definitionIds(startState, from, to)) {
      add(id, id.key);
    }
  });
  // Both boundaries map with positive association, so that characters typed
  // at the end of the id belong to it.
  const mapped = known.map((id) => ({
    ...id,
    from: changes.mapPos(id.from, 1),
    to: changes.mapPos(id.to, 1),
  }));

  // An id that the author is writing has no key that another place can cite.
  const { head } = state.selection.main;
  if (!mapped.some((id) => head >= id.from && head <= id.to)) {
    for (const { from, to } of definitionIds(state, head, head)) {
      mapped.push({ oldKey: undefined, from, to, headInside: true });
    }
  }
  return mapped;
}

const editedIdsField = StateField.define<EditedIds>({
  create: () => NONE,
  update(value, transaction) {
    const { docChanged, state } = transaction;
    const known = docChanged ? mapEdits(value.edited, transaction) : value.edited;
    if (known.length === 0) {
      return NONE;
    }

    const { head } = state.selection.main;
    const edited: EditedId[] = [];
    const left: Array<Omit<ReferenceKeyEditPromptIntent, "documentPath">> = [];
    for (const id of known) {
      const headInside = head >= id.from && head <= id.to;
      if (headInside || !id.headInside) {
        edited.push(headInside === id.headInside ? id : { ...id, headInside });
        continue;
      }
      if (id.oldKey === undefined) {
        continue;
      }
      const definition = definitionIds(state, id.from, id.to)[0];
      if (definition !== undefined && definition.key !== id.oldKey) {
        left.push({
          oldKey: id.oldKey,
          newKey: definition.key,
          range: { from: definition.from, to: definition.to },
        });
      }
    }
    return { edited, left };
  },
});

/**
 * Creates the reference key-edit prompt extension for one document.
 *
 * @param   {ReferenceKeyEditPromptConfig}  config  The document and callback
 *
 * @return  {Extension}                             The editor extension
 */
export default function referenceKeyEditPrompt(config: ReferenceKeyEditPromptConfig): Extension {
  return [
    editedIdsField,
    EditorView.updateListener.of(({ transactions }) => {
      for (const { state } of transactions) {
        for (const intent of state.field(editedIdsField).left) {
          // The host may dispatch transactions or invoke ipc, which the
          // update cycle of the view does not allow.
          queueMicrotask(() => {
            config.onPrompt({ documentPath: config.documentPath, ...intent });
          });
        }
      }
    }),
  ];
}
