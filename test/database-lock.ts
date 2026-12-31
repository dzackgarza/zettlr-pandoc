/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        refuseWrites, allowWrites
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A real refusal of SQLite for the writes of the process
 *                  under test: another connection holds the write lock of
 *                  the database file, as a second program would. Reads of
 *                  the file go on.
 *
 * END HEADER
 */

import { DatabaseSync } from "node:sqlite";

const holders = new Map<string, DatabaseSync>();

/** Refuse each write to the database until `allowWrites`. */
export function refuseWrites(databaseFile: string): void {
  if (holders.has(databaseFile)) {
    return;
  }
  const holder = new DatabaseSync(databaseFile);
  holder.exec("BEGIN IMMEDIATE");
  holders.set(databaseFile, holder);
}

export function allowWrites(databaseFile: string): void {
  holders.get(databaseFile)?.close();
  holders.delete(databaseFile);
}
