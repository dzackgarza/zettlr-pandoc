import {
  type EditorState,
  type Range,
  RangeSet,
  RangeValue,
  StateField,
  type Transaction,
} from "@codemirror/state";
import { syntaxTree } from "../language";
import {
  changedRegions,
  inRegion,
  type KnownBlocks,
  knownBlocks,
  type SourceRange,
  withoutRegions,
} from "./incremental-node-decorations";
import { rawBlockSourceFromNode } from "./raw-latex-block";
import {
  TexCommands,
  type TexDefinition,
  type TexScope,
  texCommandNames,
  texDefinitionsIn,
} from "./tex-commands";

/** The definitions of one piece of raw TeX. */
class Definitions extends RangeValue {
  constructor(readonly definitions: readonly TexDefinition[]) {
    super();
  }

  eq(other: Definitions): boolean {
    return (
      other === this ||
      (other.definitions.length === this.definitions.length &&
        other.definitions.every(({ text }, index) => text === this.definitions[index].text))
    );
  }
}

interface DocumentCommands extends KnownBlocks {
  ranges: RangeSet<Definitions>;
  /** Stays the same object while no definition changes. */
  commands: TexCommands;
  /**
   * The keys of the commands that differ from those of the object before. All
   * that draws TeX asks for them, so they are found once, with the change.
   */
  changedKeys: readonly string[];
}

/** The key of a construct whose TeX is in another file (`\input`). */
export const EVERY_TEX_COMMAND = "\\";

function definitionsBetween(state: EditorState, from: number, to: number): Range<Definitions>[] {
  const found: Range<Definitions>[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== "RawBlock" && node.name !== "RawInline") {
        return undefined;
      }
      const source =
        node.name === "RawBlock"
          ? rawBlockSourceFromNode(node.node, (start, end) => state.sliceDoc(start, end))
          : state.sliceDoc(node.from, node.to);
      const definitions = texDefinitionsIn(source);
      if (definitions.length > 0) {
        found.push(new Definitions(definitions).range(node.from, node.to));
      }
      return false;
    },
  });
  return found;
}

function* valuesOf(ranges: RangeSet<Definitions>): Iterable<TexDefinition> {
  for (const cursor = ranges.iter(); cursor.value !== null; cursor.next()) {
    yield* cursor.value.definitions;
  }
}

function update(value: DocumentCommands, transaction: Transaction): DocumentCommands {
  const { state } = transaction;
  if (syntaxTree(state) === value.tree && !transaction.docChanged) {
    return value;
  }
  const { regions, known } = changedRegions(value, transaction);
  const mapped = transaction.docChanged ? value.ranges.map(transaction.changes) : value.ranges;
  const removedFrom = new Map<SourceRange, Definitions[]>();
  const kept = withoutRegions(mapped, regions, (_from, _to, definitions, region) => {
    const removed = removedFrom.get(region) ?? [];
    removed.push(definitions);
    removedFrom.set(region, removed);
  });
  const add: Range<Definitions>[] = [];
  const changedNames = new Set<string>();
  let previous: SourceRange | undefined;
  for (const region of regions) {
    const isNew = (range: SourceRange): boolean =>
      inRegion(range.from, range.to, region) &&
      (previous === undefined || !inRegion(range.from, range.to, previous));
    const removed = removedFrom.get(region) ?? [];
    const found = definitionsBetween(state, region.from, region.to).filter(isNew);
    add.push(...found);
    const same =
      found.length === removed.length &&
      found.every((range, index) => range.value.eq(removed[index]));
    if (!same) {
      for (const { definitions } of [...removed, ...found.map((range) => range.value)]) {
        for (const { name } of definitions) {
          changedNames.add(name);
        }
      }
    }
    previous = region;
  }
  const ranges = add.length > 0 ? kept.update({ add, sort: true }) : kept;
  if (changedNames.size === 0) {
    return { ...value, ranges, ...known };
  }
  const commands = new TexCommands(valuesOf(ranges));
  const names = new Set([
    ...value.commands.dependentsOf(changedNames),
    ...commands.dependentsOf(changedNames),
  ]);
  const changedKeys = [EVERY_TEX_COMMAND, ...Array.from(names, (name) => `\\${name}`)];
  return { ranges, commands, changedKeys, ...known };
}

/**
 * The TeX commands that the document of a state defines. A transaction reads
 * again only the blocks that it changed.
 */
export const documentTexCommands = StateField.define<DocumentCommands>({
  create: (state) => {
    const ranges = RangeSet.of(definitionsBetween(state, 0, state.doc.length), true);
    return {
      ranges,
      commands: new TexCommands(valuesOf(ranges)),
      changedKeys: [],
      ...knownBlocks(state),
    };
  },
  update,
});

/** The commands that a piece of TeX at a position can use. */
export interface TexCommandsAt extends TexScope {
  /** Every definition before the position, as TeX. */
  all: () => string;
}

export function texCommandsAt(state: EditorState, position: number): TexCommandsAt {
  const { ranges, commands } = state.field(documentTexCommands);
  let place = 0;
  ranges.between(0, position, (from, _to, { definitions }) => {
    if (from < position) {
      place += definitions.length;
    }
  });
  return {
    usedBy: (source) => commands.usedBy(source, place),
    all: () => commands.before(place),
  };
}

/** The keys of the commands that a piece of TeX shows (`RendererOutsideValues`). */
export function texCommandKeys(source: string): string[] {
  return Array.from(new Set(texCommandNames(source)), (name) => `\\${name}`);
}

/** The keys of the commands that a transaction changed, from its two states. */
export function changedTexCommands(before: EditorState, after: EditorState): readonly string[] {
  const { commands, changedKeys } = after.field(documentTexCommands);
  return commands === before.field(documentTexCommands).commands ? [] : changedKeys;
}
