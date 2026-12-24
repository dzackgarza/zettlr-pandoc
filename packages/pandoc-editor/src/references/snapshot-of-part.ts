import type { DocumentReferenceSnapshot, SourceRange } from "./types";

/**
 * The definitions, uses and citations of a document that lie in one part of
 * it, with positions from the start of that part. An editor that shows only
 * the part (one side of a card in a deck) reads them as positions in its own
 * text. The path and the hash stay those of the document.
 */
export function snapshotOfPart(
  snapshot: DocumentReferenceSnapshot,
  part: SourceRange,
): DocumentReferenceSnapshot {
  const contains = ({ from, to }: SourceRange): boolean => from >= part.from && to <= part.to;
  const moved = ({ from, to }: SourceRange): SourceRange => ({
    from: from - part.from,
    to: to - part.from,
  });
  const inPart = <T extends { range: SourceRange }>(entries: T[]): T[] =>
    entries
      .filter(({ range }) => contains(range))
      .map((entry) => ({ ...entry, range: moved(entry.range) }));
  const { citations } = snapshot;
  return {
    ...snapshot,
    definitions: inPart(snapshot.definitions),
    occurrences: inPart(snapshot.occurrences),
    ...(citations !== undefined && {
      citations: citations
        .filter(contains)
        .map((citation) => ({ ...citation, ...moved(citation) })),
    }),
  };
}
