/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        openDatabase, SchemaVersionError, inTransaction,
 *                  isSqliteError
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one way in which a process of this application opens
 *                  a SQLite file (`node:sqlite`). Each table has one writer, the
 *                  process that owns its records:
 *
 *                  - the collaboration database: the document authority in
 *                    the main process;
 *                  - the derived-state database (derived-state-database.ts):
 *                    the process that computes the values.
 *
 *                  This module has no Electron import, so the main process,
 *                  a utility process and a test use it alike. The binding is
 *                  synchronous: a transaction in the main process touches
 *                  the rows of one document.
 *
 * END HEADER
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The file has a schema that only a later version of the application knows. */
export class SchemaVersionError extends Error {}

/**
 * Open the database at `file`, created when absent, at the last of its
 * schema versions.
 *
 * `migrations` is the ordered history of the schema: the script at index n
 * takes a database of version n to version n + 1, and SQLite's
 * `user_version` holds the version of the file. A released script never
 * changes; a change of the schema is one more script. A file whose version
 * is later than this list was written by a later version of the application
 * and is refused, with its bytes as they were.
 *
 * The journal is a write-ahead log and `synchronous` is NORMAL: a committed
 * transaction survives the death of the process, and a loss of power leaves
 * an earlier committed state, never a damaged one. A caller whose commit has
 * to survive a loss of power too asks for that at the transaction.
 *
 * `lockWaitMs` is for a file that two processes of the application write:
 * how long a write waits for the lock of the other. The process does nothing
 * else during the wait, so a file with one writer has none, and a lock of a
 * foreign program fails the write at once.
 */
export function openDatabase(
  file: string,
  migrations: readonly string[],
  options: { lockWaitMs?: number } = {},
): DatabaseSync {
  mkdirSync(path.dirname(file), { recursive: true });
  const database = new DatabaseSync(file, { timeout: options.lockWaitMs ?? 0 });
  const readVersion = (): number =>
    (database.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  try {
    const version = readVersion();
    if (version > migrations.length) {
      throw new SchemaVersionError(
        `The database ${file} has schema version ${version}; this version of the ` +
          `application knows ${migrations.length}`,
      );
    }
    database.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL");
    if (version < migrations.length) {
      inTransaction(database, () => {
        // Another process can have taken the schema on before the lock was free.
        for (let next = readVersion(); next < migrations.length; next += 1) {
          database.exec(`${migrations[next]}; PRAGMA user_version = ${next + 1}`);
        }
      });
    }
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

/**
 * Run `run` as one transaction: all of its writes are committed, or none.
 * `run` is synchronous, so no other statement of this process falls between
 * its statements.
 *
 * `survivesPowerLoss` flushes the commit to the disk before the return.
 */
export function inTransaction<T>(
  database: DatabaseSync,
  run: () => T,
  options: { survivesPowerLoss?: boolean } = {},
): T {
  if (options.survivesPowerLoss === true) {
    database.exec("PRAGMA synchronous = FULL");
  }
  try {
    database.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      database.exec("COMMIT");
      return result;
    } catch (error) {
      if (database.isTransaction) {
        database.exec("ROLLBACK");
      }
      throw error;
    }
  } finally {
    if (options.survivesPowerLoss === true) {
      database.exec("PRAGMA synchronous = NORMAL");
    }
  }
}

/** The error that `node:sqlite` throws for a failure that SQLite reports. */
export interface SqliteError extends Error {
  /** The extended result code (https://www.sqlite.org/rescode.html). */
  errcode: number;
  errstr: string;
}

export function isSqliteError(error: unknown): error is SqliteError {
  return error instanceof Error && "code" in error && error.code === "ERR_SQLITE_ERROR";
}
