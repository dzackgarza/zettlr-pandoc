/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CollaborationSidecarStore
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Persistence for collaboration sidecars: one JSON file per
 *                  document, in Electron app data (never the workspace),
 *                  keyed by canonical file path. The sidecar carries a
 *                  document's whole collaboration state — its review, if one
 *                  is open, and its durable annotations, if any — written
 *                  through on every mutation. Closing a document destroys
 *                  nothing; reopening it reattaches from here.
 *
 *                  A version-4 file on disk is read as version 4, lifted to
 *                  version 5 deterministically, written back, and returned —
 *                  so a document opened once under the new schema never sees
 *                  version 4 again.
 *
 *                  A sidecar with no review and no annotations carries
 *                  nothing worth restoring, so write() deletes it rather
 *                  than persist an empty shell: the store, not each caller,
 *                  is the one place that has to remember the rule.
 *
 *                  This module only moves bytes. What a sidecar means — when
 *                  one is written, verified, restored, or deleted — is the
 *                  collaboration application service's business; what it
 *                  contains is collaboration-sidecar-schema.ts plus the
 *                  canonical annotation-domain validator it embeds. The
 *                  store does not maintain a second set of annotation rules.
 *
 *                  Fail loudly: a sidecar that cannot be read, parsed, or
 *                  written throws with the file path named. Swallowing the
 *                  error here would silently discard collaboration state the
 *                  user believes is preserved.
 *
 *                  A file that cannot be read keeps its bytes. The store
 *                  replaces or removes a file only after it read that file,
 *                  so no write of new state destroys what a later version of
 *                  the application or a damaged file holds. The author moves
 *                  such a file aside (setAside); inventory() names each one.
 *
 * END HEADER
 */

import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import Ajv from "ajv";
import { Mutex } from "async-mutex";
import { promises as fs } from "fs";
import path from "path";
import writeFileAtomic from "write-file-atomic";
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

const SIDECAR_EXTENSION = ".json";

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

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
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

function assertCollaborationSidecarSemantics(
  sidecar: CollaborationSidecarData,
  target: string,
): void {
  if (sidecar.review !== null) {
    assertReviewSemantics(sidecar.review, sidecar.workingText.length, target);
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

/** The state that the bytes of a sidecar file hold, and whether they were of an earlier version. */
interface DecodedSidecar {
  sidecar: CollaborationSidecarData;
  lifted: boolean;
}

/** The sidecar that `raw` holds, lifted to the current version; throws for bytes that hold none. */
function decodeSidecar(raw: string, target: string): DecodedSidecar {
  const parsed = parseJson(raw, target);
  let decoded: DecodedSidecar;
  if (validateLegacyReviewSidecar(parsed)) {
    decoded = { sidecar: migrateV4ToV5Sidecar(parsed), lifted: true };
  } else if (validateEarlyCollaborationSidecarV5(parsed)) {
    decoded = { sidecar: liftEarlyV5Sidecar(parsed), lifted: true };
  } else if (validateCollaborationSidecar(parsed)) {
    decoded = { sidecar: parsed, lifted: false };
  } else {
    throw new Error(
      `Collaboration sidecar ${target} is not a valid collaboration sidecar: ` +
        (validateCollaborationSidecar.errors ?? [])
          .map((error) => `${error.instancePath || "/"} ${error.message ?? ""}`.trim())
          .join("; "),
    );
  }
  assertCollaborationSidecarSemantics(decoded.sidecar, target);
  assertMatchesFilename(decoded.sidecar, target);
  return decoded;
}

/** A sidecar file that this version of the application cannot read. */
export interface UnreadableSidecarFile {
  file: string;
  cause: string;
}

export interface CollaborationSidecarInventory {
  sidecars: CollaborationSidecarData[];
  unreadable: UnreadableSidecarFile[];
}

/**
 * Sidecar files that this version cannot read, each with its cause. A read
 * of one such file and a listing that meets one reject with it: the bytes
 * are a state of the files of the author, not a defect of the application.
 */
export class CollaborationSidecarUnreadableError extends Error {
  constructor(
    readonly files: UnreadableSidecarFile[],
    options?: ErrorOptions,
  ) {
    super(files.map((entry) => entry.cause).join("; "), options);
    this.name = "CollaborationSidecarUnreadableError";
  }
}

function reviewKey(reviewId: string): string {
  return `review:${reviewId}`;
}

function packetKey(packetId: string): string {
  return `packet:${packetId}`;
}

export class CollaborationSidecarStore {
  /**
   * The files whose last read in this session gave a sidecar or no file.
   * Only these are replaced or removed.
   */
  private readonly examined = new Set<string>();

  /**
   * One lock for each sidecar file. Each operation on a file runs after the
   * operations that were called on it before, so the file holds the state of
   * the last call. write-file-atomic orders only its own writes: a removal
   * of a sidecar without state, a read before a write and a move aside are
   * not in its queue.
   */
  private readonly locks = new Map<string, Mutex>();

  /**
   * The keys of each sidecar file (its review and the packets of that
   * review), and the file of each key. A sidecar file is named by its
   * document, not by its review. The store is the one writer of its
   * directory: the directory is in userData, and one instance of the app
   * holds userData (`requestSingleInstanceLock`). So after one inventory the
   * maps name the keys of each readable file, and each read, write, removal
   * and move aside keeps them so.
   */
  private readonly keysOfFile = new Map<string, string[]>();
  private readonly fileOfKey = new Map<string, string>();
  /** Whether an inventory read the directory in this session. */
  private indexed = false;
  /** The files whose last read failed; a review can be in each of them. */
  private readonly unreadableFiles = new Set<string>();

  constructor(private readonly directory: string) {}

  /** The file holds `sidecar` now, or no sidecar for undefined. */
  private recordContent(file: string, sidecar: CollaborationSidecarData | undefined): void {
    this.forgetFile(file);
    this.unreadableFiles.delete(file);
    if (sidecar === undefined || sidecar.review === null) {
      return;
    }
    const keys = [
      reviewKey(sidecar.review.reviewId),
      ...sidecar.review.packets.map((packet) => packetKey(packet.packetId)),
    ];
    this.keysOfFile.set(file, keys);
    for (const key of keys) {
      this.fileOfKey.set(key, file);
    }
  }

  private recordUnreadable(file: string): void {
    this.forgetFile(file);
    this.unreadableFiles.add(file);
  }

  private forgetFile(file: string): void {
    const keys = this.keysOfFile.get(file);
    if (keys === undefined) {
      return;
    }
    for (const key of keys) {
      this.fileOfKey.delete(key);
    }
    this.keysOfFile.delete(file);
  }

  private exclusive<T>(target: string, run: () => Promise<T>): Promise<T> {
    let lock = this.locks.get(target);
    if (lock === undefined) {
      lock = new Mutex();
      this.locks.set(target, lock);
    }
    return lock.runExclusive(run);
  }

  /**
   * Write a sidecar through. write-file-atomic does the temporary file, the
   * fsync, and the rename.
   *
   * A sidecar carrying neither an open review nor any annotation has
   * nothing to restore, so it is deleted instead of written: this is the one
   * place the survival rule is enforced, rather than every caller having to
   * remember it.
   */
  async write(sidecar: CollaborationSidecarData): Promise<void> {
    const target = collaborationSidecarFilePath(this.directory, sidecar.documentPath);
    await this.exclusive(target, async () => {
      await this.examine(target);
      await this.store(sidecar, target);
    });
  }

  /** Runs after the file at `target` was read: see `examined`. */
  private async store(sidecar: CollaborationSidecarData, target: string): Promise<void> {
    if (sidecar.review === null && sidecar.annotations.items.length === 0) {
      await fs.rm(target, { force: true });
      this.recordContent(target, undefined);
      return;
    }
    assertCollaborationSidecarSemantics(sidecar, target);
    await fs.mkdir(this.directory, { recursive: true });
    await writeFileAtomic(target, JSON.stringify(sidecar), {
      encoding: "utf8",
      fsync: true,
    });
    this.recordContent(target, sidecar);
  }

  /**
   * Reads the file at `target` before the store replaces or removes it,
   * unless its last read succeeded. A file that cannot be read rejects
   * here, so its bytes stay until the author moves the file aside.
   */
  private async examine(target: string): Promise<void> {
    if (!this.examined.has(target)) {
      await this.readFile(target);
    }
  }

  /**
   * The sidecar for a document, or undefined when none exists. A version-4
   * file is lifted to version 5 and written back before it is returned, so a
   * second read (a later reopen, an app restart) sees version 5 directly. A
   * file that exists and holds no sidecar of a known version rejects with
   * CollaborationSidecarUnreadableError.
   */
  async read(documentPath: string): Promise<CollaborationSidecarData | undefined> {
    const target = collaborationSidecarFilePath(this.directory, documentPath);
    return await this.exclusive(target, () => this.readFile(target));
  }

  private async readFile(target: string): Promise<CollaborationSidecarData | undefined> {
    // Until this read succeeds, the file is one that the store cannot read.
    this.examined.delete(target);
    let decoded: DecodedSidecar;
    try {
      decoded = decodeSidecar(await fs.readFile(target, "utf8"), target);
    } catch (error) {
      if (isMissingFile(error)) {
        this.examined.add(target);
        this.recordContent(target, undefined);
        return undefined;
      }
      this.recordUnreadable(target);
      throw new CollaborationSidecarUnreadableError(
        [{ file: target, cause: error instanceof Error ? error.message : String(error) }],
        { cause: error },
      );
    }
    if (decoded.lifted) {
      // Written back, so a second read sees the current version directly.
      await this.store(decoded.sidecar, target);
    }
    this.examined.add(target);
    this.recordContent(target, decoded.sidecar);
    return decoded.sidecar;
  }

  /**
   * The sidecar that holds the review `reviewId`, or undefined. A lookup
   * reads the one file of the review, and the read confirms the id. Only
   * the first lookup of a session, and a lookup while a file cannot be
   * read, reads each file. A file that cannot be read refuses the lookup
   * only when no readable file holds the review, as the review can be in it.
   */
  async findReview(reviewId: string): Promise<CollaborationSidecarData | undefined> {
    return await this.findHolder(
      reviewKey(reviewId),
      (sidecar) => sidecar.review?.reviewId === reviewId,
    );
  }

  /**
   * The sidecar whose review holds the packet `packetId`, or undefined. The
   * reads are those of `findReview`.
   */
  async findReviewOfPacket(packetId: string): Promise<CollaborationSidecarData | undefined> {
    return await this.findHolder(
      packetKey(packetId),
      (sidecar) => sidecar.review?.packets.some((packet) => packet.packetId === packetId) === true,
    );
  }

  private async findHolder(
    key: string,
    holds: (sidecar: CollaborationSidecarData) => boolean,
  ): Promise<CollaborationSidecarData | undefined> {
    const known = this.fileOfKey.get(key);
    if (known !== undefined) {
      const sidecar = await this.exclusive(known, () => this.readFile(known));
      if (sidecar !== undefined && holds(sidecar)) {
        return sidecar;
      }
    }
    if (this.indexed && this.unreadableFiles.size === 0) {
      return undefined;
    }
    const { sidecars, unreadable } = await this.inventory();
    const holder = sidecars.find(holds);
    if (holder !== undefined) {
      return holder;
    }
    if (unreadable.length > 0) {
      throw new CollaborationSidecarUnreadableError(unreadable);
    }
    return undefined;
  }

  /** Remove a document's sidecar. Absent is fine — deletion is idempotent. */
  async delete(documentPath: string): Promise<void> {
    const target = collaborationSidecarFilePath(this.directory, documentPath);
    await this.exclusive(target, () => this.remove(target));
  }

  /** Runs while the caller holds the lock of `target`. */
  private async remove(target: string): Promise<void> {
    await this.examine(target);
    await fs.rm(target, { force: true });
    this.recordContent(target, undefined);
  }

  /**
   * Carry a document's sidecar to its new path when the file is renamed or
   * moved. The sidecar's on-disk name is a hash of the document path, so a
   * rename that only updates the in-memory documentPath field would strand
   * the file forever under its old hash — invisible to any future read()
   * for the new path, and orphaned app-data debris to boot.
   *
   * The new path then holds the state of the moved document and no other:
   * a sidecar that was at the new path described the file that the move
   * replaced, so a moved document with no sidecar leaves none there. When
   * that sidecar cannot be read, its bytes are kept: it is moved aside.
   *
   * The move holds the locks of both files, in the order of their names, so
   * two moves that share a file wait for each other and do not deadlock.
   */
  async rename(oldPath: string, newPath: string): Promise<void> {
    const source = collaborationSidecarFilePath(this.directory, oldPath);
    const replaced = collaborationSidecarFilePath(this.directory, newPath);
    if (source === replaced) {
      return;
    }
    const [first, second] = [source, replaced].sort();
    await this.exclusive(first, () =>
      this.exclusive(second, async () => {
        const sidecar = await this.readFile(source);
        const [reading] = await Promise.allSettled([this.readFile(replaced)]);
        if (reading.status === "rejected") {
          await this.moveAside(replaced);
        }
        if (sidecar === undefined) {
          await this.remove(replaced);
          return;
        }
        await this.examine(replaced);
        await this.store({ ...sidecar, documentPath: newPath }, replaced);
        await this.remove(source);
      }),
    );
  }

  /**
   * Every persisted sidecar. One corrupt file fails the whole listing, with
   * its path named — a partial answer would present the surviving state as
   * the complete set. A caller that can show the file to the author reads
   * inventory() instead.
   */
  async list(): Promise<CollaborationSidecarData[]> {
    const { sidecars, unreadable } = await this.inventory();
    if (unreadable.length > 0) {
      throw new CollaborationSidecarUnreadableError(unreadable);
    }
    return sidecars;
  }

  /**
   * Every persisted sidecar that can be read, and each file that cannot,
   * with its cause. The two lists together are the complete set.
   */
  async inventory(): Promise<CollaborationSidecarInventory> {
    let names: string[];
    try {
      names = await fs.readdir(this.directory);
    } catch (error) {
      if (isMissingFile(error)) {
        this.indexed = true;
        return { sidecars: [], unreadable: [] };
      }
      throw error;
    }
    const files = names
      .filter((name) => name.endsWith(SIDECAR_EXTENSION))
      .map((name) => path.join(this.directory, name));
    const readings = await Promise.allSettled(
      files.map((file) => this.exclusive(file, () => this.readFile(file))),
    );
    const inventory: CollaborationSidecarInventory = { sidecars: [], unreadable: [] };
    readings.forEach((reading, index) => {
      if (reading.status === "rejected") {
        const failure: Error = reading.reason;
        inventory.unreadable.push({ file: files[index], cause: failure.message });
        return;
      }
      // A file that went away after the directory was listed holds nothing.
      if (reading.value !== undefined) {
        inventory.sidecars.push(reading.value);
      }
    });
    this.indexed = true;
    return inventory;
  }

  /**
   * Move a sidecar file out of the way of its document, at the author's
   * request. The bytes stay in the sidecar directory under a name that no
   * read asks for, so the document can take new state and the old state
   * can still be recovered by hand. Answers the new path of the file.
   */
  async setAside(file: string): Promise<string> {
    if (path.dirname(file) !== this.directory || !file.endsWith(SIDECAR_EXTENSION)) {
      throw new Error(`${file} is not a collaboration sidecar of ${this.directory}`);
    }
    return await this.exclusive(file, () => this.moveAside(file));
  }

  /** Runs while the caller holds the lock of `file`. */
  private async moveAside(file: string): Promise<string> {
    const aside = `${file}.set-aside-${Date.now()}`;
    await fs.rename(file, aside);
    this.recordContent(file, undefined);
    return aside;
  }
}
