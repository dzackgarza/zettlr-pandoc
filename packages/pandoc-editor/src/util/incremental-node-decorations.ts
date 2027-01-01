import {
  type EditorState,
  type Range,
  RangeSet,
  RangeValue,
  StateField,
  type Transaction,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { type ChangedRange, type Tree, TreeFragment } from "@lezer/common";
import { syntaxTree } from "../language";
import { changedBlockRanges } from "./syntax-tree-reuse";

export interface SourceRange {
  from: number;
  to: number;
}

/**
 * The outside values that one construct shows: values that do not follow from
 * its own source or the selection, such as the number of a reference. The
 * value lies on the range of the construct. A construct that has no
 * decoration, because it waits for its value, names the value too.
 */
export class ShownValues extends RangeValue {
  constructor(readonly keys: readonly string[]) {
    super();
  }

  eq(other: ShownValues): boolean {
    return (
      other.keys.length === this.keys.length &&
      other.keys.every((key, index) => key === this.keys[index])
    );
  }
}

/** What the constructs of a range show. */
export interface NodeDrawing {
  decorations: Array<Range<Decoration>>;
  shownValues: Array<Range<ShownValues>>;
}

export interface NodeDecorationSource {
  /** Draws the constructs that touch a range. */
  decorate: (state: EditorState, from: number, to: number) => NodeDrawing;
  /**
   * The keys of the outside values that differ between two states. Only the
   * constructs that show one of them are drawn again.
   */
  changedValues: (before: EditorState, after: EditorState) => ReadonlySet<string>;
  changedReach: (transaction: Transaction) => readonly SourceRange[];
  /** Whether the author turned a kind of construct on or off. */
  constructsChanged?: (before: EditorState, after: EditorState) => boolean;
}

export const NO_CHANGED_VALUES: ReadonlySet<string> = new Set();

/** The blocks that a field knows, to name those that a transaction changed. */
export interface KnownBlocks {
  tree: Tree;
  /**
   * The parts of the trees that the field read, at their positions in the
   * document. While the parser has not reached the end of the document, the
   * parts after its tree are those of earlier trees, whose ranges are still
   * shown.
   */
  drawn: readonly TreeFragment[];
}

interface NodeDecorations extends KnownBlocks {
  decorations: DecorationSet;
  shownValues: RangeSet<ShownValues>;
}

function parserChanges(transaction: Transaction): ChangedRange[] {
  const changes: ChangedRange[] = [];
  transaction.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    changes.push({ fromA, toA, fromB, toB });
  });
  return changes;
}

/**
 * The drawn parts after a transaction. A tree that does not reach the end of
 * the document has no block for a region after its end, so nothing was drawn
 * there, and the region is no longer a part that was drawn.
 */
function drawnAfter(
  tree: Tree,
  docLength: number,
  drawn: readonly TreeFragment[],
  regions: readonly SourceRange[],
): readonly TreeFragment[] {
  if (tree.length >= docLength) {
    return TreeFragment.addTree(tree);
  }
  const cleared = regions
    .filter(({ to }) => to > tree.length)
    .map(({ from, to }) => ({ fromA: from, toA: to, fromB: from, toB: to }));
  return TreeFragment.addTree(tree, TreeFragment.applyChanges(drawn, cleared, 1), true);
}

/** The ranges in order, with one range in place of those that touch. */
export function mergeTouching(ranges: SourceRange[]): SourceRange[] {
  ranges.sort((a, b) => a.from - b.from);
  const merged: SourceRange[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last !== undefined && range.from <= last.to) {
      last.to = Math.max(last.to, range.to);
    } else {
      merged.push({ from: range.from, to: range.to });
    }
  }
  return merged;
}

export function knownBlocks(state: EditorState): KnownBlocks {
  const tree = syntaxTree(state);
  return { tree, drawn: TreeFragment.addTree(tree) };
}

/**
 * The ranges of the blocks that a transaction changed, with the ranges that
 * the caller names, and the blocks after the transaction. A field that maps
 * its ranges through the transaction reads only these regions again.
 */
export function changedRegions(
  known: KnownBlocks,
  transaction: Transaction,
  named: readonly SourceRange[] = [],
): { regions: SourceRange[]; known: KnownBlocks } {
  const state = transaction.state;
  const tree = syntaxTree(state);
  const dirty: SourceRange[] = [...named];
  let drawn = known.drawn;
  if (transaction.docChanged) {
    drawn = TreeFragment.applyChanges(drawn, parserChanges(transaction), 1);
  }
  if (tree !== known.tree) {
    for (const range of changedBlockRanges(tree, drawn)) {
      if (range.from < range.to) {
        dirty.push(range);
      }
    }
  }
  const regions = mergeTouching(dirty);
  return { regions, known: { tree, drawn: drawnAfter(tree, state.doc.length, drawn, regions) } };
}

/** Whether a range belongs to a region, and not to the block beside it. */
export function inRegion(from: number, to: number, region: SourceRange): boolean {
  const before = from < region.from && to <= region.from;
  const after = from >= region.to && to > region.to;
  return !before && !after;
}

/** The index of the first of the sorted regions that ends at or after a position. */
function regionAt(regions: readonly SourceRange[], position: number): number {
  let low = 0;
  let high = regions.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (regions[middle].to >= position) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

/**
 * The ranges that belong to none of the regions, which are sorted and disjoint.
 * The set is walked once, however many regions there are.
 */
export function withoutRegions<T extends RangeValue>(
  ranges: RangeSet<T>,
  regions: readonly SourceRange[],
  onRemoved?: (from: number, to: number, value: T, region: SourceRange) => void,
): RangeSet<T> {
  return ranges.update({
    filterRanges: regions,
    filter: (from, to, value) => {
      for (let i = regionAt(regions, from); i < regions.length && regions[i].from <= to; i++) {
        if (inRegion(from, to, regions[i])) {
          // A change can leave a mark with no text, which `value.range` refuses.
          onRemoved?.(from, to, value, regions[i]);
          return false;
        }
      }
      return true;
    },
  });
}

/** The ranges of the constructs that show one of the changed values. */
function rangesShowing(
  shownValues: RangeSet<ShownValues>,
  changed: ReadonlySet<string>,
): SourceRange[] {
  const ranges: SourceRange[] = [];
  const cursor = shownValues.iter();
  while (cursor.value !== null) {
    if (cursor.value.keys.some((key) => changed.has(key))) {
      ranges.push({ from: cursor.from, to: cursor.to });
    }
    cursor.next();
  }
  return ranges;
}

function drawDocument(source: NodeDecorationSource, state: EditorState): NodeDecorations {
  const drawing = source.decorate(state, 0, state.doc.length);
  return {
    decorations: Decoration.set(drawing.decorations, true),
    shownValues: RangeSet.of(drawing.shownValues, true),
    ...knownBlocks(state),
  };
}

export function incrementalNodeDecorations(
  source: NodeDecorationSource,
): StateField<NodeDecorations> {
  const field: StateField<NodeDecorations> = StateField.define<NodeDecorations>({
    create: (state) => drawDocument(source, state),
    update(value, transaction) {
      const { startState, state } = transaction;
      // The transaction that turns these decorations on has nothing to compare:
      // the state before it lacks this field and the fields that came with it.
      const isAdded = startState.field(field, false) === undefined;
      if (isAdded || source.constructsChanged?.(startState, state) === true) {
        return drawDocument(source, state);
      }

      const tree = syntaxTree(state);
      const reach = source.changedReach(transaction);
      const changedValues = source.changedValues(startState, state);
      if (
        tree === value.tree &&
        reach.length === 0 &&
        changedValues.size === 0 &&
        !transaction.docChanged
      ) {
        return value;
      }

      const named: SourceRange[] = reach.map((range) => ({
        from: Math.max(0, range.from - 1),
        to: Math.min(state.doc.length, range.to + 1),
      }));

      let { decorations, shownValues } = value;
      if (transaction.docChanged) {
        decorations = decorations.map(transaction.changes);
        shownValues = shownValues.map(transaction.changes);
      }
      if (changedValues.size > 0) {
        named.push(...rangesShowing(shownValues, changedValues));
      }
      const { regions, known } = changedRegions(value, transaction, named);
      const add: Array<Range<Decoration>> = [];
      const addShown: Array<Range<ShownValues>> = [];
      const replaced = new Map<string, Decoration>();
      decorations = withoutRegions(decorations, regions, (from, to, decoration) =>
        replaced.set(`${from}-${to}`, decoration),
      );
      shownValues = withoutRegions(shownValues, regions);
      let previous: SourceRange | undefined;
      for (const region of regions) {
        const isNew = (range: SourceRange): boolean =>
          inRegion(range.from, range.to, region) &&
          (previous === undefined || !inRegion(range.from, range.to, previous));
        const drawing = source.decorate(state, region.from, region.to);
        addShown.push(...drawing.shownValues.filter(isNew));
        for (const range of drawing.decorations.filter(isNew)) {
          const old = replaced.get(`${range.from}-${range.to}`);
          add.push(old?.eq(range.value) === true ? old.range(range.from, range.to) : range);
        }
        previous = region;
      }
      if (add.length > 0) {
        decorations = decorations.update({ add, sort: true });
      }
      if (addShown.length > 0) {
        shownValues = shownValues.update({ add: addShown, sort: true });
      }
      return { decorations, shownValues, ...known };
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
  });
  return field;
}
