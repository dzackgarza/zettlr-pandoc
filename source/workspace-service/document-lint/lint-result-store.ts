/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LintResultStore
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The last lint result of each document and the inputs that
 *                  it was made with: rows of the derived-state database,
 *                  written when the result is made and read when it is asked
 *                  for. The inputs have an index, so a changed input finds
 *                  the results that read it.
 *
 *                  Earlier versions kept all results in one JSON file. The
 *                  first operation takes the results of that file as rows
 *                  and removes it. Those results have no recorded inputs.
 *
 * END HEADER
 */

import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { hasErrnoCode } from "@common/util/is-errno-exception";
import type LogProvider from "@providers/log";
import { derivedStateFile, openDerivedState } from "source/app/util/derived-state-database";
import type { DocumentLintDiagnostic } from "source/app/util/document-lint";
import { inTransaction } from "source/app/util/sqlite-database";
import { systemErrorCause } from "source/app/util/system-error-cause";
import { trans } from "source/common/i18n-main";

const LEGACY_FILE = "document-lint-cache.json";

/** The value that each input had, by the name of the input. */
export type RecordedInputs = ReadonlyMap<string, string>;

export interface LintResult {
  /** sha256 of the linted text: the revision that the diagnostics are for. */
  revision: string;
  /** ISO 8601 time the run finished. */
  lintedAt: string;
  diagnostics: DocumentLintDiagnostic[];
}

interface UnwrittenResult {
  result: LintResult;
  inputs: RecordedInputs;
}

function isResult(value: unknown): value is LintResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<LintResult> & { complete?: unknown };
  return (
    typeof candidate.revision === "string" &&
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
  /** What the database refused to take: a result, or null for a removal. */
  private readonly unwritten = new Map<string, UnwrittenResult | null>();

  constructor(
    private readonly userDataDirectory: string,
    private readonly log: Pick<LogProvider, "warning">,
  ) {}

  private get file(): string {
    return derivedStateFile(this.userDataDirectory);
  }

  get(documentPath: string): LintResult | undefined {
    const held = this.unwritten.get(documentPath);
    if (held !== undefined) {
      return held?.result;
    }
    const row = this.open()
      .prepare("SELECT revision, linted_at, diagnostics FROM lint_result WHERE path = ?")
      .get(documentPath) as
      | { revision: string; linted_at: string; diagnostics: string }
      | undefined;
    return row === undefined
      ? undefined
      : {
          revision: row.revision,
          lintedAt: row.linted_at,
          diagnostics: JSON.parse(row.diagnostics) as DocumentLintDiagnostic[],
        };
  }

  /** What the result of a document was made with, without its diagnostics. */
  madeWith(documentPath: string): { revision: string; inputs: RecordedInputs } | undefined {
    const held = this.unwritten.get(documentPath);
    if (held !== undefined) {
      return held === null ? undefined : { revision: held.result.revision, inputs: held.inputs };
    }
    const database = this.open();
    const row = database
      .prepare("SELECT revision FROM lint_result WHERE path = ?")
      .get(documentPath) as { revision: string } | undefined;
    if (row === undefined) {
      return undefined;
    }
    const inputs = database
      .prepare("SELECT name, value FROM lint_input WHERE path = ?")
      .all(documentPath) as Array<{ name: string; value: string }>;
    return {
      revision: row.revision,
      inputs: new Map(inputs.map(({ name, value }) => [name, value])),
    };
  }

  /** The documents whose result was made with the input `name`. */
  madeWithInput(name: string): string[] {
    return this.dependents(
      this.open().prepare("SELECT path FROM lint_input WHERE name = ?").all(name),
      (candidate) => candidate === name,
    );
  }

  /** The documents whose result was made with an input of the kind `kind`. */
  madeWithInputOfKind(kind: string): string[] {
    // `;` is the character after `:`, so the range holds each name of the kind.
    return this.dependents(
      this.open()
        .prepare("SELECT DISTINCT path FROM lint_input WHERE name >= ? AND name < ?")
        .all(`${kind}:`, `${kind};`),
      (candidate) => candidate.startsWith(`${kind}:`),
    );
  }

  private dependents(rows: unknown[], matches: (name: string) => boolean): string[] {
    const stored = (rows as Array<{ path: string }>).map((row) => row.path);
    const held = [...this.unwritten]
      .filter(([, entry]) => entry !== null && [...entry.inputs.keys()].some(matches))
      .map(([documentPath]) => documentPath);
    return [...new Set([...stored, ...held])];
  }

  /** The documents that have a result. */
  paths(): string[] {
    const rows = this.open().prepare("SELECT path FROM lint_result").all() as Array<{
      path: string;
    }>;
    return rows.map((row) => row.path);
  }

  /** Writes the result of one document. A refused write keeps it in memory. */
  set(documentPath: string, result: LintResult, inputs: RecordedInputs): void {
    this.unwritten.set(documentPath, { result, inputs });
    this.writeHeld(documentPath);
  }

  /** Removes the result of one document. */
  delete(documentPath: string): void {
    this.unwritten.set(documentPath, null);
    this.writeHeld(documentPath);
  }

  /** Writes what the database refused before. */
  writeUnwritten(): void {
    for (const documentPath of [...this.unwritten.keys()]) {
      this.writeHeld(documentPath);
    }
  }

  close(): void {
    this.database?.close();
    this.database = undefined;
  }

  private writeHeld(documentPath: string): void {
    const held = this.unwritten.get(documentPath);
    if (held === undefined) {
      return;
    }
    const database = this.open();
    try {
      inTransaction(database, () => {
        this.write(database, documentPath, held);
      });
    } catch (error) {
      throw new Error(
        trans("Could not write the lint results to %s: %s.", this.file, causeText(error)),
        { cause: error },
      );
    }
    this.unwritten.delete(documentPath);
  }

  /** The inputs of a removed row go with it (`ON DELETE CASCADE`). */
  private write(database: DatabaseSync, documentPath: string, held: UnwrittenResult | null): void {
    database.prepare("DELETE FROM lint_result WHERE path = ?").run(documentPath);
    if (held === null) {
      return;
    }
    const { result, inputs } = held;
    database
      .prepare(
        "INSERT INTO lint_result (path, revision, linted_at, diagnostics) VALUES (?, ?, ?, ?)",
      )
      .run(documentPath, result.revision, result.lintedAt, JSON.stringify(result.diagnostics));
    const insert = database.prepare("INSERT INTO lint_input (path, name, value) VALUES (?, ?, ?)");
    for (const [name, value] of inputs) {
      insert.run(documentPath, name, value);
    }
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
        for (const [documentPath, result] of results) {
          if (isResult(result)) {
            this.write(database, documentPath, { result, inputs: new Map() });
          }
        }
      });
    }
    rmSync(file);
  }
}
