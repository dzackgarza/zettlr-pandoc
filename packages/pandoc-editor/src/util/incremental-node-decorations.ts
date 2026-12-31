import {
  type EditorState,
  type Range,
  RangeSet,
  RangeValue,
  StateField,
  type Transaction,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { Tree, type TreeBuffer } from "@lezer/common";
import { syntaxTree } from "../language";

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

interface TopLevelBlocks {
  nodes: Array<Tree | TreeBuffer>;
  from: number[];
  index: Map<Tree | TreeBuffer, number>;
}

/** The blocks that a field knows, to name those that a transaction changed. */
export interface KnownBlocks {
  tree: Tree;
  blocks: TopLevelBlocks;
}

interface NodeDecorations extends KnownBlocks {
  decorations: DecorationSet;
  shownValues: RangeSet<ShownValues>;
}

function collectBlocks(tree: Tree, offset: number, blocks: TopLevelBlocks): void {
  for (let i = 0; i < tree.children.length; i++) {
    const child = tree.children[i];
    const from = offset + tree.positions[i];
    if (child instanceof Tree && child.type.isAnonymous) {
      collectBlocks(child, from, blocks);
    } else {
      blocks.index.set(child, blocks.nodes.length);
      blocks.nodes.push(child);
      blocks.from.push(from);
    }
  }
}

const blocksOfTree = new WeakMap<Tree, TopLevelBlocks>();

function topLevelBlocks(tree: Tree): TopLevelBlocks {
  const known = blocksOfTree.get(tree);
  if (known !== undefined) {
    return known;
  }
  const blocks: TopLevelBlocks = { nodes: [], from: [], index: new Map() };
  collectBlocks(tree, 0, blocks);
  blocksOfTree.set(tree, blocks);
  return blocks;
}

function blocksAfterShortTree(
  tree: Tree,
  known: TopLevelBlocks,
  transaction: Transaction,
  regions: readonly SourceRange[],
): TopLevelBlocks {
  const parsed = topLevelBlocks(tree);
  const blocks: TopLevelBlocks = {
    nodes: [...parsed.nodes],
    from: [...parsed.from],
    index: new Map(parsed.index),
  };
  for (let i = 0; i < known.nodes.length; i++) {
    const node = known.nodes[i];
    const from = known.from[i];
    const to = from + node.length;
    if (transaction.docChanged && transaction.changes.touchesRange(from, to) !== false) {
      continue;
    }
    const mapped = transaction.changes.mapPos(from);
    const end = mapped + node.length;
    const redrawn = regions.some((region) => mapped <= region.to && end >= region.from);
    if (mapped < tree.length || redrawn || blocks.index.has(node)) {
      continue;
    }
    blocks.index.set(node, blocks.nodes.length);
    blocks.nodes.push(node);
    blocks.from.push(mapped);
  }
  return blocks;
}

// Every field of a state asks for the same two block lists.
const rangesAfter = new WeakMap<
  TopLevelBlocks,
  { before: TopLevelBlocks; docLength: number; ranges: SourceRange[] }
>();

function changedRanges(
  before: TopLevelBlocks,
  after: TopLevelBlocks,
  docLength: number,
): SourceRange[] {
  const known = rangesAfter.get(after);
  if (known?.before === before && known.docLength === docLength) {
    return known.ranges;
  }
  const ranges = compareBlocks(before, after, docLength);
  rangesAfter.set(after, { before, docLength, ranges });
  return ranges;
}

function compareBlocks(
  before: TopLevelBlocks,
  after: TopLevelBlocks,
  docLength: number,
): SourceRange[] {
  const ranges: SourceRange[] = [];
  let lastKept = -1;
  let keptEnd = 0;
  let newBlockSinceKept = false;
  for (let i = 0; i < after.nodes.length; i++) {
    const old = before.index.get(after.nodes[i]);
    if (old === undefined || old <= lastKept) {
      newBlockSinceKept = true;
      continue;
    }
    if (newBlockSinceKept || old !== lastKept + 1) {
      ranges.push({ from: keptEnd, to: after.from[i] });
    }
    lastKept = old;
    keptEnd = after.from[i] + after.nodes[i].length;
    newBlockSinceKept = false;
  }
  if (newBlockSinceKept || lastKept !== before.nodes.length - 1) {
    ranges.push({ from: keptEnd, to: docLength });
  }
  return ranges;
}

function mergeTouching(ranges: SourceRange[]): SourceRange[] {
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
  return { tree, blocks: topLevelBlocks(tree) };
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
  let blocks = known.blocks;
  if (tree !== known.tree) {
    blocks = topLevelBlocks(tree);
    const parsedTo = Math.min(tree.length, state.doc.length);
    for (const range of changedRanges(known.blocks, blocks, parsedTo)) {
      if (range.from < range.to) {
        dirty.push(range);
      }
    }
  }
  const regions = mergeTouching(dirty);
  if (tree.length < state.doc.length) {
    blocks = blocksAfterShortTree(tree, known.blocks, transaction, regions);
  }
  return { regions, known: { tree, blocks } };
}

/** Whether a range belongs to a region, and not to the block beside it. */
export function inRegion(from: number, to: number, region: SourceRange): boolean {
  const before = from < region.from && to <= region.from;
  const after = from >= region.to && to > region.to;
  return !before && !after;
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
  return StateField.define<NodeDecorations>({
    create: (state) => drawDocument(source, state),
    update(value, transaction) {
      const state = transaction.state;
      if (source.constructsChanged?.(transaction.startState, state) === true) {
        return drawDocument(source, state);
      }

      const tree = syntaxTree(state);
      const reach = source.changedReach(transaction);
      const changedValues = source.changedValues(transaction.startState, state);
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
      let previous: SourceRange | undefined;
      for (const region of regions) {
        const replaced = new Map<string, Decoration>();
        decorations = decorations.update({
          filterFrom: region.from,
          filterTo: region.to,
          filter: (from, to, decoration) => {
            if (!inRegion(from, to, region)) {
              return true;
            }
            replaced.set(`${from}-${to}`, decoration);
            return false;
          },
        });
        shownValues = shownValues.update({
          filterFrom: region.from,
          filterTo: region.to,
          filter: (from, to) => !inRegion(from, to, region),
        });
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
}
