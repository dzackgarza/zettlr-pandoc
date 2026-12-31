/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        decodeSidecar, assertCollaborationSidecarSemantics
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The JSON files in which earlier versions of the
 *                  application kept the collaboration state of a document,
 *                  one file for each document in `userData/review-sidecars`.
 *                  The application writes none: the collaboration database
 *                  (collaboration-store.ts) imports each file once. This
 *                  module reads the bytes of such a file (version 4, early
 *                  version 5, version 5) and refuses, with the file named,
 *                  bytes that hold no state of a known version.
 *
 *                  The rules that the state itself satisfies are here too,
 *                  and the database holds each write to them.
 *
 * END HEADER
 */

import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import Ajv from "ajv";
import path from "path";
import { assertValidAnnotationSet } from "./annotation-domain-validation";
import {
  type CollaborationSidecarData,
  CollaborationSidecarSchema,
  type EarlyCollaborationSidecarV5Data,
  EarlyCollaborationSidecarV5Schema,
  liftEarlyV5Sidecar,
  migrateV4ToV5Sidecar,
  type PersistedReviewState,
  type ReviewSidecarV4Data,
  ReviewSidecarV4Schema,
} from "./collaboration-sidecar-schema";

export const SIDECAR_EXTENSION = ".json";

/**
 * The sidecar file for a document. Keyed by the hash of the document path,
 * so the workspace layout never leaks into app data and no character of the
 * document path needs escaping. A document path is the real path of its
 * file (`openFile`, `rootPathsOnDisk`), so the names of one file that
 * symbolic links give reach one sidecar.
 */
export function collaborationSidecarFilePath(directory: string, documentPath: string): string {
  return path.join(directory, `${sha256Text(path.resolve(documentPath))}${SIDECAR_EXTENSION}`);
}

const validateCollaborationSidecar = new Ajv({ allErrors: true }).compile<CollaborationSidecarData>(
  CollaborationSidecarSchema,
);
const validateEarlyCollaborationSidecarV5 = new Ajv({
  allErrors: true,
}).compile<EarlyCollaborationSidecarV5Data>(EarlyCollaborationSidecarV5Schema);
const validateLegacyReviewSidecar = new Ajv({ allErrors: true }).compile<ReviewSidecarV4Data>(
  ReviewSidecarV4Schema,
);

/**
 * The rules a persisted review must satisfy, one function per rule. Each
 * throws with the sidecar's path and the entity at fault, because the caller
 * turns whatever comes out of here into the reason a write or a read was
 * refused. Skipped entirely when no review is open — an annotation-only
 * sidecar has none of this to check.
 */
function assertPacketIdentity(review: PersistedReviewState, target: string): Set<string> {
  const packetIds = new Set<string>();
  for (const packet of review.packets) {
    if (packetIds.has(packet.packetId)) {
      throw new Error(`Collaboration sidecar ${target} has duplicate packet id ${packet.packetId}`);
    }
    if (packet.reviewId !== review.reviewId) {
      throw new Error(
        `Collaboration sidecar ${target} packet ${packet.packetId} belongs to another review`,
      );
    }
    packetIds.add(packet.packetId);
  }
  return packetIds;
}

/**
 * Spans that stay inside the text and never step backwards. A restoration is
 * one of these too: a point is a span of no width.
 */
function isOrderedWithin(
  spans: ReadonlyArray<{ from: number; to: number }>,
  length: number,
): boolean {
  let previous = -1;
  for (const span of spans) {
    if (span.from < 0 || span.from > span.to || span.to > length || span.from < previous) {
      return false;
    }
    previous = span.to;
  }
  return true;
}

/** Every coordinate an outstanding suggestion carries lands in the text. */
function assertSuggestionCoordinates(
  suggestion: PersistedReviewState["suggestions"][number],
  length: number,
  target: string,
): void {
  const invalid = (what: string): Error =>
    new Error(`Collaboration sidecar ${target} suggestion ${suggestion.suggestionId} has ${what}`);
  if (suggestion.seam < 0 || suggestion.seam > length) {
    throw invalid("an invalid seam");
  }
  const restorationPoints = suggestion.restorations.map((restoration) => ({
    from: restoration.at,
    to: restoration.at,
  }));
  if (!isOrderedWithin(restorationPoints, length)) {
    throw invalid("an invalid restoration");
  }
  if (!isOrderedWithin(suggestion.anchors, length)) {
    throw invalid("invalid anchors");
  }
}

/** The anchors a change owns text through, and the seams it only sits at. */
interface AnchorShape {
  owned: ReadonlyArray<{ from: number; to: number }>;
  seams: ReadonlyArray<{ from: number; to: number }>;
  restores: boolean;
}

/** Owns text, replaced nothing, and starts where it says it starts. */
function isCoherentInsertion(
  suggestion: PersistedReviewState["suggestions"][number],
  shape: AnchorShape,
): boolean {
  return (
    shape.owned.length > 0 &&
    shape.seams.length === 0 &&
    shape.owned[0].from === suggestion.seam &&
    suggestion.restorations.length === 0 &&
    suggestion.removedText === ""
  );
}

/** Owns no text, and restores what stood where it sits. */
function isCoherentDeletion(
  suggestion: PersistedReviewState["suggestions"][number],
  shape: AnchorShape,
): boolean {
  return (
    shape.owned.length === 0 &&
    shape.seams.length > 0 &&
    shape.seams[0].from === suggestion.seam &&
    shape.restores
  );
}

/**
 * Owns text and can put back what it replaced. A change whose character diff
 * falls into several parts deletes in one place and inserts in another, so a
 * substitution's deletions are seam anchors sitting between its owned ones.
 */
function isCoherentSubstitution(
  suggestion: PersistedReviewState["suggestions"][number],
  shape: AnchorShape,
): boolean {
  return shape.owned.length > 0 && suggestion.anchors[0].from === suggestion.seam && shape.restores;
}

/** The three shapes a change comes in, and nothing else. */
function isCoherentChange(suggestion: PersistedReviewState["suggestions"][number]): boolean {
  const shape: AnchorShape = {
    owned: suggestion.anchors.filter((anchor) => anchor.from < anchor.to),
    seams: suggestion.anchors.filter((anchor) => anchor.from === anchor.to),
    restores: suggestion.restorations.length > 0 && suggestion.removedText !== "",
  };
  if (suggestion.kind === "insertion") {
    return isCoherentInsertion(suggestion, shape);
  }
  if (suggestion.kind === "deletion") {
    return isCoherentDeletion(suggestion, shape);
  }
  return isCoherentSubstitution(suggestion, shape);
}

/** Ids are unique, every suggestion has its packet, and each one holds together. */
function assertSuggestionIntegrity(
  review: PersistedReviewState,
  packetIds: ReadonlySet<string>,
  target: string,
  workingTextLength: number,
): Set<string> {
  const suggestionIds = new Set<string>();
  for (const suggestion of review.suggestions) {
    const fault = (what: string): Error =>
      new Error(
        `Collaboration sidecar ${target} suggestion ${suggestion.suggestionId} has ${what}`,
      );
    if (suggestionIds.has(suggestion.suggestionId)) {
      throw new Error(
        `Collaboration sidecar ${target} has duplicate suggestion id ${suggestion.suggestionId}`,
      );
    }
    suggestionIds.add(suggestion.suggestionId);
    if (!packetIds.has(suggestion.packetId)) {
      throw fault("no owning packet");
    }
    // Only an outstanding suggestion describes the working text. A decided
    // one is a ledger entry: its coordinates name the text it was decided
    // against, which later decisions and later typing move out from under it.
    if (suggestion.state !== "proposed") {
      continue;
    }
    assertSuggestionCoordinates(suggestion, workingTextLength, target);
    if (!isCoherentChange(suggestion)) {
      throw fault("incoherent change data");
    }
    if (
      suggestion.restorations.map((restoration) => restoration.text).join("") !==
      suggestion.removedText
    ) {
      throw fault("inconsistent restoration text");
    }
  }
  return suggestionIds;
}

/** No two outstanding suggestions claim the same character. */
function assertDisjointAnchors(review: PersistedReviewState, target: string): void {
  const anchors = review.suggestions
    .filter((suggestion) => suggestion.state === "proposed")
    .flatMap((suggestion) =>
      suggestion.anchors
        .filter((anchor) => anchor.from < anchor.to)
        .map((anchor) => ({ ...anchor, suggestionId: suggestion.suggestionId })),
    )
    .sort((left, right) => left.from - right.from || left.to - right.to);
  for (let index = 1; index < anchors.length; index += 1) {
    const previous = anchors[index - 1];
    const current = anchors[index];
    if (current.from < previous.to) {
      throw new Error(
        `Collaboration sidecar ${target} suggestions ${previous.suggestionId} and ${current.suggestionId} overlap`,
      );
    }
  }
}

function assertReviewSemantics(
  review: PersistedReviewState,
  workingTextLength: number,
  target: string,
): void {
  const packetIds = assertPacketIdentity(review, target);
  const suggestionIds = assertSuggestionIntegrity(review, packetIds, target, workingTextLength);
  for (const comment of review.chunkComments) {
    if (!suggestionIds.has(comment.chunkId)) {
      throw new Error(
        `Collaboration sidecar ${target} comment ${comment.chunkId} has no owning suggestion`,
      );
    }
  }
  assertDisjointAnchors(review, target);
}

/**
 * The rules that the state of a document satisfies in every store: `target`
 * names the record in the error.
 */
export function assertCollaborationSidecarSemantics(
  sidecar: CollaborationSidecarData,
  target: string,
): void {
  if (sidecar.review !== null) {
    // The coordinates of a frozen review index the text that it froze with.
    const { review } = sidecar;
    const text = review.invalidated ? review.frozenText : sidecar.workingText;
    assertReviewSemantics(review, text.length, target);
  }
  assertValidAnnotationSet(sidecar.annotations, `Collaboration sidecar ${target}`);
}

/**
 * Persisted bytes cross into trusted collaboration state here and nowhere
 * else: parse, validate against the current schema (or the legacy one, and
 * lift), then verify the payload's own path hashes to the filename it was
 * found under — a sidecar that names a different document would otherwise
 * restore that document's state onto this one.
 */
function parseJson(raw: string, target: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Collaboration sidecar ${target} is not valid JSON`, { cause: error });
  }
}

function assertMatchesFilename(sidecar: CollaborationSidecarData, target: string): void {
  const expectedHash = path.basename(target, SIDECAR_EXTENSION);
  if (expectedHash !== sha256Text(path.resolve(sidecar.documentPath))) {
    throw new Error(`Collaboration sidecar ${target} does not match its document path`);
  }
}

/** The state that `raw` holds, lifted to the last version of the file form; throws for bytes that hold none. */
export function decodeSidecar(raw: string, target: string): CollaborationSidecarData {
  const parsed = parseJson(raw, target);
  let sidecar: CollaborationSidecarData;
  if (validateLegacyReviewSidecar(parsed)) {
    sidecar = migrateV4ToV5Sidecar(parsed);
  } else if (validateEarlyCollaborationSidecarV5(parsed)) {
    sidecar = liftEarlyV5Sidecar(parsed);
  } else if (validateCollaborationSidecar(parsed)) {
    sidecar = parsed;
  } else {
    throw new Error(
      `Collaboration sidecar ${target} is not a valid collaboration sidecar: ` +
        (validateCollaborationSidecar.errors ?? [])
          .map((error) => `${error.instancePath || "/"} ${error.message ?? ""}`.trim())
          .join("; "),
    );
  }
  assertCollaborationSidecarSemantics(sidecar, target);
  assertMatchesFilename(sidecar, target);
  return sidecar;
}
