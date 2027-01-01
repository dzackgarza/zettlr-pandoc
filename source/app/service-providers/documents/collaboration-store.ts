/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CollaborationStore
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The durable home of the collaboration state of each
 *                  document: its review with the proposals, its annotations,
 *                  the working text, and the hash of the file that these
 *                  belong to. A document with neither a review nor an
 *                  annotation has a row while its text is unsaved: that row
 *                  is the backup of the text. The state is in rows of one
 *                  SQLite database in Electron's userData, never in the
 *                  workspace.
 *
 *                  The path of a document, the id of a review and the id of
 *                  a proposal are keys of the tables. SQLite keeps their
 *                  indexes, so a lookup by id is a query and a rename is one
 *                  transaction on the path of one row.
 *
 *                  A text edit of the author appends its change sets as
 *                  rows. The working text and the anchors stay as the last
 *                  `write` left them, and a read maps both through the rows
 *                  that came after, with the transitions that map them in
 *                  memory. `write` stores the state whole, one row for each
 *                  record that changed, and removes the change sets that it
 *                  covers.
 *
 *                  A write that fails rejects. Only after it resolves may
 *                  the caller publish the state in memory.
 *
 *                  The main process is the one writer of the database, and
 *                  the binding is synchronous, so two operations never
 *                  interleave.
 *
 *                  Earlier versions of the application kept a JSON file for
 *                  each document (legacy-collaboration-sidecar.ts). The
 *                  first operation imports them (`importLegacyFiles`).
 *
 * END HEADER
 */

import assert from "node:assert";
import { readdirSync, readFileSync, renameSync, rmdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { ChangeSet, Text } from "@codemirror/state";
import isErrnoException, { hasErrnoCode } from "@common/util/is-errno-exception";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { inTransaction, isSqliteError, openDatabase } from "source/app/util/sqlite-database";
import { prepareAnnotationMappingThroughOwnerEdit } from "./annotation-transitions";
import type { CollaborationSidecarData } from "./collaboration-sidecar-schema";
import {
  assertCollaborationSidecarSemantics,
  collaborationSidecarFilePath,
  decodeSidecar,
  SIDECAR_EXTENSION,
} from "./legacy-collaboration-sidecar";
import { collaborationSidecar, reviewFromSidecar } from "./review-diff-store";
import { reviewAfterOwnerEdit } from "./review-transitions";

type PersistedReview = NonNullable<CollaborationSidecarData["review"]>;
type PersistedProposal = PersistedReview["packets"][number];
type PersistedAnnotation = CollaborationSidecarData["annotations"]["items"][number];

/**
 * The history of the schema; see `openDatabase`.
 *
 * `document.path` is null for state that was set aside: no document has it,
 * and the rows stay so that it can be recovered. `former_path` then names
 * the document that had it.
 *
 * `imported_file` names the legacy files whose state is in the tables and
 * which are not removed yet; see `importLegacyFiles`.
 */
const MIGRATIONS = [
  `
  CREATE TABLE document (
    document_key INTEGER PRIMARY KEY,
    path TEXT UNIQUE,
    former_path TEXT,
    set_aside_at TEXT,
    working_text TEXT NOT NULL,
    disk_fence_sha256 TEXT NOT NULL,
    pending_save_before_sha256 TEXT,
    pending_save_after_sha256 TEXT,
    annotation_generation INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE document_update (
    document_key INTEGER NOT NULL REFERENCES document ON DELETE CASCADE,
    sequence INTEGER NOT NULL,
    changes TEXT NOT NULL,
    PRIMARY KEY (document_key, sequence)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE annotation (
    document_key INTEGER NOT NULL REFERENCES document ON DELETE CASCADE,
    annotation_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    record TEXT NOT NULL,
    PRIMARY KEY (document_key, annotation_id)
  ) STRICT;

  CREATE TABLE review (
    review_id TEXT PRIMARY KEY,
    document_key INTEGER NOT NULL UNIQUE REFERENCES document ON DELETE CASCADE,
    record TEXT NOT NULL
  ) STRICT;

  CREATE TABLE proposal (
    packet_id TEXT PRIMARY KEY,
    review_id TEXT NOT NULL REFERENCES review ON DELETE CASCADE,
    position INTEGER NOT NULL,
    record TEXT NOT NULL
  ) STRICT;
  CREATE INDEX proposal_of_review ON proposal (review_id);

  CREATE TABLE imported_file (
    name TEXT PRIMARY KEY
  ) STRICT;
  `,
];

/** A file of collaboration state that this version of the application cannot read. */
export interface UnreadableStateFile {
  /** The absolute path of the file. */
  file: string;
  /** Why the file could not be read. */
  cause: string;
}

/** The state of the documents that can be read, and each file that cannot. */
export interface CollaborationInventory {
  records: CollaborationSidecarData[];
  unreadable: UnreadableStateFile[];
}

/**
 * State that this version of the application cannot read: a legacy file that
 * a later version wrote or that is damaged, or the database itself. The
 * bytes stay on disk until the author moves the file aside. A caller tells
 * this error from a write that failed, because the file is readable then.
 */
export class CollaborationStateUnreadableError extends Error {
  constructor(
    public readonly files: UnreadableStateFile[],
    options?: ErrorOptions,
  ) {
    super(files.map((entry) => `${entry.file}: ${entry.cause}`).join("; "), options);
    this.name = "CollaborationStateUnreadableError";
  }
}

interface DocumentRow {
  document_key: number;
  path: string;
  working_text: string;
  disk_fence_sha256: string;
  pending_save_before_sha256: string | null;
  pending_save_after_sha256: string | null;
  annotation_generation: number;
}

/** One stored record of a list: an annotation, or a proposal of a review. */
interface ListedRow {
  id: string;
  position: number;
  record: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether the database itself failed (the disk is full, the file is locked),
 * and not one record that breaks a key of the schema.
 */
function isDatabaseFailure(error: unknown): boolean {
  // The primary result code is the low byte of the extended one
  // (https://www.sqlite.org/rescode.html#extrc); 19 is SQLITE_CONSTRAINT.
  return isSqliteError(error) && (error.errcode & 0xff) !== 19;
}

/** Whether the text of a document is not the text of its file. */
export function holdsUnsavedText(record: CollaborationSidecarData): boolean {
  return sha256Text(record.workingText) !== record.diskFenceSha256;
}

/** Whether a document has a review or annotations. */
export function holdsRecords(record: CollaborationSidecarData): boolean {
  return record.review !== null || record.annotations.items.length > 0;
}

/**
 * Whether a document has state to keep: its records, or text that is in no
 * file. A caller that knows that the text is unsaved spares the hash of it.
 */
function holdsState(record: CollaborationSidecarData, unsaved = false): boolean {
  return unsaved || holdsRecords(record) || holdsUnsavedText(record);
}

/** Holds for a row of `document` that has a review or an annotation. */
const HAS_RECORDS = `(
  EXISTS (SELECT 1 FROM review WHERE review.document_key = document.document_key)
  OR EXISTS (SELECT 1 FROM annotation WHERE annotation.document_key = document.document_key)
)`;

/**
 * `record` after the edits of the author that were stored behind it. Each
 * edit maps the review and the annotations as the same edit did in memory.
 */
function afterOwnerEdits(
  record: CollaborationSidecarData,
  edits: readonly ChangeSet[],
): CollaborationSidecarData {
  let text = Text.of(record.workingText.split("\n"));
  let review = record.review === null ? undefined : reviewFromSidecar("", record);
  let annotations = record.annotations;
  for (const changes of edits) {
    text = changes.apply(text);
    review = review === undefined ? undefined : reviewAfterOwnerEdit(review, changes);
    annotations =
      prepareAnnotationMappingThroughOwnerEdit(annotations, changes)?.nextAnnotations ??
      annotations;
  }
  return collaborationSidecar({
    documentPath: record.documentPath,
    workingText: text.toString(),
    diskFenceSha256: record.diskFenceSha256,
    review,
    endedReview: undefined,
    annotations,
    pendingSave: record.pendingSave,
  });
}

export class CollaborationStore {
  private database: DatabaseSync | undefined;
  /** The legacy files that this version cannot import, with the cause. */
  private readonly unreadableFiles = new Map<string, string>();

  /**
   * @param  {string}  databaseFile     The SQLite file, created when absent
   * @param  {string}  legacyDirectory  Where earlier versions wrote a JSON
   *                                    file for each document
   */
  constructor(
    private readonly databaseFile: string,
    private readonly legacyDirectory: string,
  ) {}

  // ==========================================================================
  // Reads
  // ==========================================================================

  /** The state of a document, or undefined when it has none. */
  read(documentPath: string): CollaborationSidecarData | undefined {
    const database = this.open();
    this.assertReadable(documentPath);
    const row = database
      .prepare("SELECT * FROM document WHERE path = ?")
      .get(path.resolve(documentPath)) as DocumentRow | undefined;
    return row === undefined ? undefined : this.recordOf(database, row);
  }

  /** The state that holds the review `reviewId`, or undefined. */
  findReview(reviewId: string): CollaborationSidecarData | undefined {
    return this.findHolder(
      `SELECT document.* FROM review JOIN document USING (document_key)
       WHERE review.review_id = ? AND document.path IS NOT NULL`,
      reviewId,
    );
  }

  /** The state whose review holds the proposal `packetId`, or undefined. */
  findReviewOfPacket(packetId: string): CollaborationSidecarData | undefined {
    return this.findHolder(
      `SELECT document.* FROM proposal JOIN review USING (review_id)
       JOIN document USING (document_key)
       WHERE proposal.packet_id = ? AND document.path IS NOT NULL`,
      packetId,
    );
  }

  /**
   * A legacy file that cannot be read refuses the lookup only when no row
   * holds the id, because the id can be in that file.
   */
  private findHolder(query: string, id: string): CollaborationSidecarData | undefined {
    const database = this.open();
    const row = database.prepare(query).get(id) as DocumentRow | undefined;
    if (row !== undefined) {
      return this.recordOf(database, row);
    }
    if (this.unreadableFiles.size > 0) {
      throw new CollaborationStateUnreadableError(this.unreadable());
    }
    return undefined;
  }

  /**
   * The state of every document with a review or an annotation. State that
   * cannot be read fails the whole listing, because a partial answer would
   * present the rest as the complete set. A caller that can show the
   * unreadable file to the author reads inventory() instead.
   */
  list(): CollaborationSidecarData[] {
    const { records, unreadable } = this.inventory();
    if (unreadable.length > 0) {
      throw new CollaborationStateUnreadableError(unreadable);
    }
    return records;
  }

  /**
   * The state of every document with a review or an annotation that can be
   * read, and each file that cannot, with its cause. The two lists together
   * are the complete set.
   */
  inventory(): CollaborationInventory {
    let database: DatabaseSync;
    try {
      database = this.open();
    } catch (error) {
      if (error instanceof CollaborationStateUnreadableError) {
        return { records: [], unreadable: error.files };
      }
      throw error;
    }
    const rows = database
      .prepare(`SELECT * FROM document WHERE path IS NOT NULL AND ${HAS_RECORDS} ORDER BY path`)
      .all() as unknown as DocumentRow[];
    return {
      records: rows.map((row) => this.recordOf(database, row)),
      unreadable: this.unreadable(),
    };
  }

  /** The path of each document that has state. */
  documentPaths(): string[] {
    const rows = this.open()
      .prepare("SELECT path FROM document WHERE path IS NOT NULL ORDER BY path")
      .all() as unknown as Array<{ path: string }>;
    return rows.map((row) => row.path);
  }

  /** The path of each document with unsaved text and no review. */
  pathsOfUnsavedText(): string[] {
    const database = this.open();
    const rows = database
      .prepare(
        `SELECT * FROM document
         WHERE path IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM review WHERE review.document_key = document.document_key)
         ORDER BY path`,
      )
      .all() as unknown as DocumentRow[];
    return rows
      .filter((row) => holdsUnsavedText(this.recordOf(database, row)))
      .map((row) => row.path);
  }

  private unreadable(): UnreadableStateFile[] {
    return [...this.unreadableFiles].map(([file, cause]) => ({ file, cause }));
  }

  /** The state of the document of `row` after the edits stored behind it. */
  private recordOf(database: DatabaseSync, row: DocumentRow): CollaborationSidecarData {
    const review = database
      .prepare("SELECT review_id, record FROM review WHERE document_key = ?")
      .get(row.document_key) as { review_id: string; record: string } | undefined;
    const record: CollaborationSidecarData = {
      version: 5,
      documentPath: row.path,
      workingText: row.working_text,
      diskFenceSha256: row.disk_fence_sha256,
      review:
        review === undefined
          ? null
          : {
              ...(JSON.parse(review.record) as PersistedReview),
              packets: this.proposalRows(database, review.review_id).map(
                (proposal) => JSON.parse(proposal.record) as PersistedProposal,
              ),
            },
      annotations: {
        generation: row.annotation_generation,
        items: this.annotationRows(database, row.document_key).map(
          (annotation) => JSON.parse(annotation.record) as PersistedAnnotation,
        ),
      },
      ...(row.pending_save_before_sha256 === null || row.pending_save_after_sha256 === null
        ? {}
        : {
            pendingSave: {
              beforeDiskSha256: row.pending_save_before_sha256,
              afterDiskSha256: row.pending_save_after_sha256,
            },
          }),
    };
    const edits = database
      .prepare("SELECT changes FROM document_update WHERE document_key = ? ORDER BY sequence")
      .all(row.document_key) as unknown as Array<{ changes: string }>;
    return edits.length === 0
      ? record
      : afterOwnerEdits(
          record,
          edits.map((edit) => ChangeSet.fromJSON(JSON.parse(edit.changes))),
        );
  }

  private annotationRows(database: DatabaseSync, documentKey: number): ListedRow[] {
    return database
      .prepare(
        `SELECT annotation_id AS id, position, record FROM annotation
         WHERE document_key = ? ORDER BY position`,
      )
      .all(documentKey) as unknown as ListedRow[];
  }

  private proposalRows(database: DatabaseSync, reviewId: string): ListedRow[] {
    return database
      .prepare(
        `SELECT packet_id AS id, position, record FROM proposal
         WHERE review_id = ? ORDER BY position`,
      )
      .all(reviewId) as unknown as ListedRow[];
  }

  // ==========================================================================
  // Writes
  // ==========================================================================

  /**
   * Store the state of a document. A document with no review, no annotation
   * and no unsaved text has nothing to restore, so its rows go: this is the
   * one place of that rule. Answers whether the document has rows now.
   */
  write(record: CollaborationSidecarData, unsaved = false): boolean {
    const database = this.open();
    this.assertReadable(record.documentPath);
    return inTransaction(database, () => this.store(database, record, unsaved), {
      survivesPowerLoss: true,
    });
  }

  /**
   * Remove the backup of a document whose text is saved or discarded. The
   * rows of a document with a review or an annotation stay.
   */
  removeBackup(documentPath: string): void {
    const database = this.open();
    inTransaction(
      database,
      () => {
        database
          .prepare(`DELETE FROM document WHERE path = ? AND NOT ${HAS_RECORDS}`)
          .run(path.resolve(documentPath));
      },
      { survivesPowerLoss: true },
    );
  }

  /** Runs in a transaction of the caller. */
  private store(
    database: DatabaseSync,
    record: CollaborationSidecarData,
    unsaved = false,
  ): boolean {
    const documentPath = path.resolve(record.documentPath);
    if (!holdsState(record, unsaved)) {
      database.prepare("DELETE FROM document WHERE path = ?").run(documentPath);
      return false;
    }
    assertCollaborationSidecarSemantics(record, `of ${documentPath}`);
    const { document_key: documentKey } = database
      .prepare(
        `INSERT INTO document (
           path, working_text, disk_fence_sha256,
           pending_save_before_sha256, pending_save_after_sha256, annotation_generation
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (path) DO UPDATE SET
           working_text = excluded.working_text,
           disk_fence_sha256 = excluded.disk_fence_sha256,
           pending_save_before_sha256 = excluded.pending_save_before_sha256,
           pending_save_after_sha256 = excluded.pending_save_after_sha256,
           annotation_generation = excluded.annotation_generation
         RETURNING document_key`,
      )
      .get(
        documentPath,
        record.workingText,
        record.diskFenceSha256,
        record.pendingSave?.beforeDiskSha256 ?? null,
        record.pendingSave?.afterDiskSha256 ?? null,
        record.annotations.generation,
      ) as { document_key: number };
    database.prepare("DELETE FROM document_update WHERE document_key = ?").run(documentKey);
    this.storeList(
      this.annotationRows(database, documentKey),
      record.annotations.items.map((item) => ({ id: item.annotationId, value: item })),
      database.prepare("DELETE FROM annotation WHERE document_key = ? AND annotation_id = ?"),
      database.prepare(
        `INSERT INTO annotation (document_key, annotation_id, position, record)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (document_key, annotation_id)
         DO UPDATE SET position = excluded.position, record = excluded.record`,
      ),
      documentKey,
    );
    this.storeReview(database, documentKey, record.review);
    return true;
  }

  private storeReview(
    database: DatabaseSync,
    documentKey: number,
    review: PersistedReview | null,
  ): void {
    database
      .prepare("DELETE FROM review WHERE document_key = ? AND review_id IS NOT ?")
      .run(documentKey, review?.reviewId ?? null);
    if (review === null) {
      return;
    }
    const { packets, ...rest } = review;
    // The conflict on the review id is of this document alone: the id of a
    // review of another document breaks the key.
    const { changes } = database
      .prepare(
        `INSERT INTO review (review_id, document_key, record) VALUES (?, ?, ?)
         ON CONFLICT (review_id) DO UPDATE SET record = excluded.record
         WHERE document_key = excluded.document_key`,
      )
      .run(review.reviewId, documentKey, JSON.stringify(rest));
    if (changes === 0) {
      throw new Error(`Review ${review.reviewId} belongs to another document`);
    }
    this.storeList(
      this.proposalRows(database, review.reviewId),
      packets.map((packet) => ({ id: packet.packetId, value: packet })),
      database.prepare("DELETE FROM proposal WHERE review_id = ? AND packet_id = ?"),
      database.prepare(
        `INSERT INTO proposal (review_id, packet_id, position, record)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (packet_id) DO UPDATE SET position = excluded.position, record = excluded.record`,
      ),
      review.reviewId,
    );
  }

  /** Makes the rows of one list those of `next`; a row that is the same is not written. */
  private storeList(
    stored: readonly ListedRow[],
    next: ReadonlyArray<{ id: string; value: object }>,
    remove: ReturnType<DatabaseSync["prepare"]>,
    put: ReturnType<DatabaseSync["prepare"]>,
    owner: number | string,
  ): void {
    const kept = new Set(next.map((item) => item.id));
    const before = new Map(stored.map((row) => [row.id, row]));
    for (const row of stored) {
      if (!kept.has(row.id)) {
        remove.run(owner, row.id);
      }
    }
    next.forEach((item, position) => {
      const record = JSON.stringify(item.value);
      const row = before.get(item.id);
      if (row?.position !== position || row.record !== record) {
        put.run(owner, item.id, position, record);
      }
    });
  }

  /**
   * Store edits of the author behind the state of the document, which
   * `write` stored before. The cost follows the size of the edits. The
   * commit survives the death of the process.
   */
  appendEdits(documentPath: string, edits: readonly ChangeSet[]): void {
    const database = this.open();
    inTransaction(database, () => {
      const row = database
        .prepare("SELECT document_key FROM document WHERE path = ?")
        .get(path.resolve(documentPath)) as { document_key: number } | undefined;
      if (row === undefined) {
        throw new Error(`No state is stored for ${documentPath}`);
      }
      const insert = database.prepare(
        `INSERT INTO document_update (document_key, sequence, changes)
         SELECT ?1, COALESCE(MAX(sequence), 0) + 1, ?2
         FROM document_update WHERE document_key = ?1`,
      );
      for (const changes of edits) {
        insert.run(row.document_key, JSON.stringify(changes.toJSON()));
      }
    });
  }

  /**
   * Flush the edits that `appendEdits` committed to the disk, so that they
   * survive a loss of power too. A checkpoint syncs the write-ahead log
   * before it moves its pages (https://www.sqlite.org/wal.html).
   */
  flush(): void {
    this.open().exec("PRAGMA wal_checkpoint(PASSIVE)");
  }

  /**
   * Carry the state of a document to its new path when its file is renamed
   * or moved.
   *
   * The new path then holds the state of the moved document and no other:
   * state that was at the new path described the file that the move
   * replaced, so a moved document without state leaves none there. A legacy
   * file of the new path that cannot be read is moved aside.
   */
  rename(oldPath: string, newPath: string): void {
    const [source, replaced] = [path.resolve(oldPath), path.resolve(newPath)];
    if (source === replaced) {
      return;
    }
    const database = this.open();
    this.assertReadable(source);
    inTransaction(
      database,
      () => {
        database.prepare("DELETE FROM document WHERE path = ?").run(replaced);
        database.prepare("UPDATE document SET path = ? WHERE path = ?").run(replaced, source);
      },
      { survivesPowerLoss: true },
    );
    const replacedFile = this.legacyFileOf(replaced);
    if (this.unreadableFiles.has(replacedFile)) {
      this.setAsideFile(replacedFile);
    }
  }

  /**
   * Take the state away from each of the given documents, so that a new
   * document at the path starts without it. The rows stay in the database
   * and can be recovered by hand.
   */
  setAsideDocuments(documentPaths: readonly string[]): void {
    const database = this.open();
    inTransaction(
      database,
      () => {
        const update = database.prepare(
          "UPDATE document SET path = NULL, former_path = path, set_aside_at = ? WHERE path = ?",
        );
        for (const documentPath of documentPaths) {
          update.run(new Date().toISOString(), path.resolve(documentPath));
        }
      },
      { survivesPowerLoss: true },
    );
  }

  // ==========================================================================
  // The database file and the legacy files
  // ==========================================================================

  /** Closes the database; the next operation opens it again. */
  close(): void {
    this.database?.close();
    this.database = undefined;
  }

  /**
   * The open database, with the legacy files imported. A database that
   * cannot be opened, or an import that the disk refuses, rejects this
   * operation, and the next one tries again.
   */
  private open(): DatabaseSync {
    if (this.database !== undefined) {
      return this.database;
    }
    let database: DatabaseSync | undefined;
    try {
      database = openDatabase(this.databaseFile, MIGRATIONS);
      this.importLegacyFiles(database);
    } catch (error) {
      database?.close();
      throw new CollaborationStateUnreadableError(
        [{ file: this.databaseFile, cause: messageOf(error) }],
        { cause: error },
      );
    }
    this.database = database;
    return database;
  }

  /**
   * Import each JSON file that an earlier version of the application wrote.
   *
   * Each file is one transaction: its state is stored, read back, compared
   * with the state of the file, and committed to the disk with the name of
   * the file. Only then is the file removed, and its name after it. A file
   * whose name is recorded was imported by a run that ended before the
   * removal, so it is removed and not imported again.
   *
   * A file that holds no state of a known version stays where it is, and so
   * does one that names a document, a review or a proposal that the database
   * has: `unreadableFiles` names it with the cause.
   */
  private importLegacyFiles(database: DatabaseSync): void {
    this.unreadableFiles.clear();
    let names: string[];
    try {
      names = readdirSync(this.legacyDirectory);
    } catch (error) {
      if (hasErrnoCode(error, "ENOENT")) {
        return;
      }
      throw error;
    }
    const isImported = database.prepare("SELECT 1 FROM imported_file WHERE name = ?");
    const markImported = database.prepare("INSERT INTO imported_file (name) VALUES (?)");
    const forgetImported = database.prepare("DELETE FROM imported_file WHERE name = ?");
    const hasDocument = database.prepare("SELECT 1 FROM document WHERE path = ?");
    for (const name of names.filter((entry) => entry.endsWith(SIDECAR_EXTENSION))) {
      const file = path.join(this.legacyDirectory, name);
      if (isImported.get(name) === undefined) {
        let record: CollaborationSidecarData;
        try {
          record = decodeSidecar(readFileSync(file, "utf8"), file);
        } catch (error) {
          this.unreadableFiles.set(file, messageOf(error));
          continue;
        }
        if (hasDocument.get(path.resolve(record.documentPath)) !== undefined) {
          this.unreadableFiles.set(
            file,
            `The database already holds the state of ${record.documentPath}`,
          );
          continue;
        }
        try {
          inTransaction(
            database,
            () => {
              this.store(database, record);
              const row = database
                .prepare("SELECT * FROM document WHERE path = ?")
                .get(path.resolve(record.documentPath)) as DocumentRow | undefined;
              assert(
                row === undefined
                  ? !holdsState(record)
                  : isDeepStrictEqual(this.recordOf(database, row), {
                      ...record,
                      documentPath: row.path,
                    }),
                `The state of ${file} is not the same after its import`,
              );
              markImported.run(name);
            },
            { survivesPowerLoss: true },
          );
        } catch (error) {
          if (isDatabaseFailure(error)) {
            throw error;
          }
          this.unreadableFiles.set(file, messageOf(error));
          continue;
        }
      }
      try {
        rmSync(file, { force: true });
      } catch (error) {
        // Its name stays recorded: the next start removes it.
        if (!isErrnoException(error)) {
          throw error;
        }
        continue;
      }
      forgetImported.run(name);
    }
    try {
      rmdirSync(this.legacyDirectory);
    } catch (error) {
      // A file that cannot be read or was moved aside keeps the directory.
      if (!isErrnoException(error)) {
        throw error;
      }
    }
  }

  /** The legacy file of a document. */
  legacyFileOf(documentPath: string): string {
    return collaborationSidecarFilePath(this.legacyDirectory, documentPath);
  }

  /**
   * Rejects when the state of the document is in a legacy file that cannot
   * be read: the document has state, and new state must not hide it.
   */
  private assertReadable(documentPath: string): void {
    if (this.unreadableFiles.size === 0) {
      return;
    }
    const file = this.legacyFileOf(documentPath);
    const cause = this.unreadableFiles.get(file);
    if (cause !== undefined) {
      throw new CollaborationStateUnreadableError([{ file, cause }]);
    }
  }

  /**
   * Move a file that cannot be read out of the way, at the author's request.
   * The bytes stay beside it under another name, so the document (or for the
   * database, each document) can take new state and the old state can be
   * recovered by hand. Answers the new path of the file.
   */
  setAsideFile(file: string): string {
    const aside = `${file}.set-aside-${Date.now()}`;
    if (file === this.databaseFile) {
      this.close();
      // The journal belongs to the database and carries its name.
      for (const suffix of ["-wal", "-shm", ""]) {
        try {
          renameSync(`${file}${suffix}`, `${aside}${suffix}`);
        } catch (error) {
          if (suffix === "" || !hasErrnoCode(error, "ENOENT")) {
            throw error;
          }
        }
      }
      return aside;
    }
    if (!this.unreadableFiles.has(file)) {
      throw new Error(`${file} is not a file of collaboration state that cannot be read`);
    }
    renameSync(file, aside);
    this.unreadableFiles.delete(file);
    return aside;
  }
}
