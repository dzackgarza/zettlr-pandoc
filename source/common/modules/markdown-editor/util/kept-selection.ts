/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        keepSelection
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A text that the author asks for can arrive later: the
 *                  Markdown of a pasted web page, the link of a picture that
 *                  the author saves, the text of the clipboard. It belongs to
 *                  the place where the author asked for it. This module keeps
 *                  that place while the author writes on, as the client of the
 *                  language server keeps the place of an answer
 *                  (`withMapping` of `@codemirror/lsp-client`).
 *
 * END HEADER
 */

import {
  type ChangeSet,
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type SelectionRange,
  StateEffect,
  StateField,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import type { SyntaxNode } from "@lezer/common";
import { documentOf, type EditorDocument } from "../plugins/editor-document";

const keep = StateEffect.define<{ key: symbol; selection: EditorSelection }>();
const release = StateEffect.define<symbol>();

/**
 * Where a kept range is after the author changed the text. What the author
 * writes at the place comes after the text that is on its way. A selected text
 * that the author changed is not the one that the text replaces.
 */
function movedRange({ empty, from, to, anchor, head }: SelectionRange, changes: ChangeSet) {
  let changed = empty;
  changes.iterChangedRanges((start, end) => {
    changed ||= start < to && end > from;
  }, true);
  if (changed) {
    return EditorSelection.cursor(changes.mapPos(from, -1));
  }
  const ends: [number, number] = [changes.mapPos(from, 1), changes.mapPos(to, -1)];
  return anchor <= head ? EditorSelection.range(...ends) : EditorSelection.range(ends[1], ends[0]);
}

const keptSelections = StateField.define<ReadonlyMap<symbol, EditorSelection>>({
  create: () => new Map(),
  update(kept, { changes, docChanged, effects }) {
    if (docChanged && kept.size > 0) {
      kept = new Map(
        [...kept].map(([key, { ranges, mainIndex }]) => [
          key,
          EditorSelection.create(
            ranges.map((range) => movedRange(range, changes)),
            mainIndex,
          ),
        ]),
      );
    }
    for (const effect of effects) {
      if (effect.is(keep)) {
        kept = new Map([...kept, [effect.value.key, effect.value.selection]]);
      } else if (effect.is(release)) {
        kept = new Map([...kept].filter(([key]) => key !== effect.value));
      }
    }
    return kept;
  },
});

export interface KeptSelection {
  /**
   * Changes the text at each range of the kept selection, as
   * `EditorState.changeByRange` does. The caret of the author goes along when
   * it is still there; else it stays where the author writes.
   */
  change(
    edit: (
      range: SelectionRange,
      state: EditorState,
    ) => { changes: ChangeSpec; range: SelectionRange },
    spec?: TransactionSpec,
  ): void;
  /** Puts a text in place of each range of the kept selection. */
  replace(insert: string, spec?: TransactionSpec): void;
  /** Gives the place, which is not kept any more. */
  release(): EditorSelection | undefined;
}

/**
 * Keeps a place of a text for a change that comes later.
 *
 * @param  document   The document
 * @param  selection  The place, where the author has the caret or the selection
 */
export function keepSelection(
  document: EditorDocument,
  selection: EditorSelection = document.state.selection,
): KeptSelection {
  const key = Symbol("kept selection");
  const effects: Array<StateEffect<unknown>> = [keep.of({ key, selection })];
  if (document.state.field(keptSelections, false) === undefined) {
    effects.unshift(StateEffect.appendConfig.of(keptSelections));
  }
  document.dispatch({ effects });
  const kept: KeptSelection = {
    change(edit, spec = {}) {
      const place = kept.release();
      if (place === undefined) {
        return; // The editor has loaded another text since then
      }
      const { state } = document;
      const there = state.update({ selection: place, filter: false }).state;
      const change = there.changeByRange((range) => edit(range, state));
      document.dispatch(state.selection.eq(place) ? change : { changes: change.changes }, spec);
    },
    replace(insert, spec) {
      kept.change(({ from, to }, state) => {
        const text = state.toText(insert);
        return {
          changes: { from, to, insert: text },
          range: EditorSelection.cursor(from + text.length),
        };
      }, spec);
    },
    release() {
      const place = document.state.field(keptSelections, false)?.get(key);
      if (place !== undefined) {
        document.dispatch({ effects: release.of(key) });
      }
      return place;
    },
  };
  return kept;
}

/**
 * Keeps the node that a menu belongs to while the menu is open. The act that
 * the author chooses gets the node of the text as it is then, and nothing when
 * the node changed.
 *
 * @param  view  The editor
 * @param  node  The node
 */
export function keepNode(view: EditorView, { name, from, to }: SyntaxNode) {
  const text = view.state.sliceDoc(from, to);
  const kept = keepSelection(documentOf(view), EditorSelection.single(from, to));
  let place: SelectionRange | undefined;
  return {
    /** The menu closes. */
    release(): void {
      place = kept.release()?.main;
    },
    /** Runs a chosen act. */
    act(run: (node: SyntaxNode) => void): void {
      const { state } = view;
      if (place === undefined || state.sliceDoc(place.from, place.to) !== text) {
        return;
      }
      let node: SyntaxNode | null = syntaxTree(state).resolveInner(place.from, 1);
      while (
        node !== null &&
        !(node.name === name && node.from === place.from && node.to === place.to)
      ) {
        node = node.parent;
      }
      if (node !== null) {
        run(node);
      }
    },
  };
}
