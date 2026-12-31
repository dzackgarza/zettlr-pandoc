/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LintResultStore
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The last lint result of each document: one row of the
 *                  derived-state database for each document, read when it is
 *                  asked for the first time and written when it is made.
 *
 *                  Earlier versions kept all results in one JSON file. The
 *                  first operation takes the results of that file as rows
 *                  and removes it.
 *
 * END HEADER
 */

import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { hasErrnoCode } from "@common/util/is-errno-exception";
import type LogProvider from "@providers/log";
import { derivedStateFile, openDerivedState } from "source/app/util/derived-state-database";
import { inTransaction } from "source/app/util/sqlite-database";
import { systemErrorCause } from "source/app/util/system-error-cause";
import { trans } from "source/common/i18n-main";
import type { DocumentLintRecord } from "./index";

const LEGACY_FILE = "document-lint-cache.json";

interface ResultRow {
  revision: string;
  inputs: string;
  linted_at: string;
  diagnostics: string;
}

function isRecord(value: unknown): value is DocumentLintRecord {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<DocumentLintRecord>;
  return (
    typeof candidate.revision === "string" &&
    typeof candidate.inputs === "string" &&
    typeof candidate.lintedAt === "string" &&
    Array.isArray(candidate.diagnostics) &&
    candidate.complete === true
  );
}

function causeText(error: unknown): string {
  return error instanceof Error ? systemErrorCause(error) : String(error);
}

export class LintResultStore {
  private database: DatabaseSync | undefined;
  /** The results that were asked for or made since the start. */
  private readonly results = new Map<string, DocumentLintRecord>();
  /** The documents whose row is not yet that of `results`; see `flush`. */
  private readonly unwritten = new Set<string>();

  constructor(
    private readonly userDataDirectory: string,
    private readonly log: Pick<LogProvider, "warning">,
  ) {}

  private get file(): string {
    return derivedStateFile(this.userDataDirectory);
  }

  get(documentPath: string): DocumentLintRecord | undefined {
    const known = this.results.get(documentPath);
    if (known !== undefined || this.unwritten.has(documentPath)) {
      return known;
    }
    const row = this.open()
      .prepare("SELECT revision, inputs, linted_at, diagnostics FROM lint_result WHERE path = ?")
      .get(documentPath) as ResultRow | undefined;
    if (row === undefined) {
      return undefined;
    }
    const record: DocumentLintRecord = {
      revision: row.revision,
      inputs: row.inputs,
      lintedAt: row.linted_at,
      diagnostics: JSON.parse(row.diagnostics) as DocumentLintRecord["diagnostics"],
      complete: true,
    };
    this.results.set(documentPath, record);
    return record;
  }

  /** The documents that have a result. */
  paths(): string[] {
    const rows = this.open().prepare("SELECT path FROM lint_result").all() as unknown as Array<{
      path: string;
    }>;
    const stored = rows.map((row) => row.path).filter((entry) => !this.unwritten.has(entry));
    return [...stored, ...[...this.unwritten].filter((entry) => this.results.has(entry))];
  }

  /** The next `flush` writes the row. */
  set(documentPath: string, record: DocumentLintRecord): void {
    this.results.set(documentPath, record);
    this.unwritten.add(documentPath);
  }

  /** The next `flush` removes the row. */
  delete(documentPath: string): void {
    this.results.delete(documentPath);
    this.unwritten.add(documentPath);
  }

  /**
   * Write the row of each document that changed. When the write fails, the
   * results stay in memory and the next flush writes them.
   */
  flush(): void {
    if (this.unwritten.size === 0) {
      return;
    }
    const database = this.open();
    try {
      inTransaction(database, () => {
        for (const documentPath of this.unwritten) {
          const record = this.results.get(documentPath);
          if (record === undefined) {
            database.prepare("DELETE FROM lint_result WHERE path = ?").run(documentPath);
          } else {
            this.store(database, documentPath, record);
          }
        }
      });
    } catch (error) {
      throw new Error(
        trans("Could not write the lint results to %s: %s.", this.file, causeText(error)),
        { cause: error },
      );
    }
    this.unwritten.clear();
  }

  close(): void {
    this.database?.close();
    this.database = undefined;
  }

  private store(database: DatabaseSync, documentPath: string, record: DocumentLintRecord): void {
    database
      .prepare(
        `INSERT INTO lint_result (path, revision, inputs, linted_at, diagnostics)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (path) DO UPDATE SET
           revision = excluded.revision,
           inputs = excluded.inputs,
           linted_at = excluded.linted_at,
           diagnostics = excluded.diagnostics`,
      )
      .run(
        documentPath,
        record.revision,
        record.inputs,
        record.lintedAt,
        JSON.stringify(record.diagnostics),
      );
  }

  private open(): DatabaseSync {
    if (this.database === undefined) {
      let database: DatabaseSync | undefined;
      try {
        database = openDerivedState(this.userDataDirectory, this.log);
        this.importLegacyFile(database);
      } catch (error) {
        database?.close();
        throw new Error(trans("Could not open %s: %s.", this.file, causeText(error)), {
          cause: error,
        });
      }
      this.database = database;
    }
    return this.database;
  }

  private importLegacyFile(database: DatabaseSync): void {
    const file = path.join(this.userDataDirectory, LEGACY_FILE);
    let contents: string;
    try {
      contents = readFileSync(file, "utf8");
    } catch (error) {
      if (hasErrnoCode(error, "ENOENT")) {
        return;
      }
      throw error;
    }
    let entries: unknown;
    try {
      entries = (JSON.parse(contents) as { entries?: unknown } | null)?.entries;
    } catch (error) {
      this.log.warning(`[Document Lint] Discarding the unreadable lint cache ${file}`, error);
    }
    if (typeof entries === "object" && entries !== null) {
      const results = Object.entries(entries);
      inTransaction(database, () => {
        for (const [documentPath, record] of results) {
          if (isRecord(record)) {
            this.store(database, documentPath, record);
          }
        }
      });
    }
    rmSync(file);
  }
}
