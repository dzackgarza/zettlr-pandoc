/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        openDerivedState
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The database of the values that the application computes
 *                  from files and can compute again: the lint results, the
 *                  file descriptors and the labels of citations. Each table has one module that
 *                  reads and writes its rows.
 *
 *                  Nothing here is the only copy of a value. A file that
 *                  SQLite cannot read, or that another version of the
 *                  application left with a later schema, is therefore
 *                  removed and made again.
 *
 *                  One process writes each table: the one that computes its
 *                  values.
 *
 * END HEADER
 */

import { rmSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type LogProvider from "@providers/log";
import { isSqliteError, openDatabase, SchemaVersionError } from "./sqlite-database";

/** The history of the schema; see `openDatabase`. */
const MIGRATIONS = [
  `
  CREATE TABLE lint_result (
    path TEXT PRIMARY KEY,
    revision TEXT NOT NULL,
    inputs TEXT NOT NULL,
    linted_at TEXT NOT NULL,
    diagnostics TEXT NOT NULL
  ) STRICT;

  CREATE TABLE file_descriptor (
    path TEXT PRIMARY KEY,
    descriptor TEXT NOT NULL
  ) STRICT;
  `,
  // The inputs of a lint result, one row each, in place of one digest of all
  // of them: a changed input finds the results that were made with it.
  `
  ALTER TABLE lint_result DROP COLUMN inputs;

  CREATE TABLE lint_input (
    path TEXT NOT NULL REFERENCES lint_result (path) ON DELETE CASCADE,
    name TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (path, name)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX lint_input_name ON lint_input (name);
  `,
  // The runs that gave no result for their document. The last result of the
  // document, which can be of an earlier text, stays beside its failure.
  `
  CREATE TABLE lint_failure (
    path TEXT PRIMARY KEY,
    revision TEXT NOT NULL,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    failed_at TEXT NOT NULL,
    diagnostics TEXT NOT NULL
  ) STRICT;

  CREATE TABLE lint_failure_input (
    path TEXT NOT NULL REFERENCES lint_failure (path) ON DELETE CASCADE,
    name TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (path, name)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX lint_failure_input_name ON lint_failure_input (name);
  `,
  // The descriptors from before have no numbered elements in their references.
  "DELETE FROM file_descriptor;",
  // The labels that LaTeX last gave the cited works of a document.
  `
  CREATE TABLE shown_labels (
    path TEXT PRIMARY KEY,
    labels TEXT NOT NULL
  ) STRICT;
  `,
];

/**
 * The lint results and the file descriptors can have their writers in two
 * processes. A transaction of either is a few rows of computed values.
 */
const LOCK_WAIT_MS = 500;

// https://www.sqlite.org/rescode.html
const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;

export function derivedStateFile(userDataDirectory: string): string {
  return path.join(userDataDirectory, "derived-state.sqlite");
}

function cannotBeRead(error: unknown): boolean {
  return (
    error instanceof SchemaVersionError ||
    (isSqliteError(error) && [SQLITE_CORRUPT, SQLITE_NOTADB].includes(error.errcode & 0xff))
  );
}

export function openDerivedState(
  userDataDirectory: string,
  log: Pick<LogProvider, "warning">,
): DatabaseSync {
  const file = derivedStateFile(userDataDirectory);
  try {
    return openDatabase(file, MIGRATIONS, { lockWaitMs: LOCK_WAIT_MS });
  } catch (error) {
    if (!cannotBeRead(error)) {
      throw error;
    }
    log.warning(`[Derived state] Making ${file} again: it cannot be read`, error);
    for (const suffix of ["-wal", "-shm", ""]) {
      rmSync(`${file}${suffix}`, { force: true });
    }
    return openDatabase(file, MIGRATIONS, { lockWaitMs: LOCK_WAIT_MS });
  }
}
