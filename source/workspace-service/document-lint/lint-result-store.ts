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
 *                  the results that read it. A run that Flowmark could not
 *                  finish for its document is kept in the same way, beside
 *                  the last result, so that it does not run again for the
 *                  same text and inputs.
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
import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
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

/** A run that gave no result for its document. */
export interface LintFailure {
  /** sha256 of the text of the run. */
  revision: string;
  kind: FlowmarkLintFailureKind;
  message: string;
  /** ISO 8601 time the run ended. */
  failedAt: string;
  /** The failure as an editor shows it. */
  diagnostics: DocumentLintDiagnostic[];
  inputs: RecordedInputs;
}

interface MadeResult {
  result: LintResult;
  inputs: RecordedInputs;
}

/** What to write for one document: a value, null for a removal, undefined for no change. */
interface Unwritten {
  result?: MadeResult | null;
  failure?: LintFailure | null;
}

/** The tables of the inputs of the results and of the failures. */
type InputTable = "lint_input" | "lint_failure_input";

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
  /** What the database refused to take. */
  private readonly unwritten = new Map<string, Unwritten>();

  constructor(
    private readonly userDataDirectory: string,
    private readonly log: Pick<LogProvider, "warning">,
  ) {}

  private get file(): string {
    return derivedStateFile(this.userDataDirectory);
  }

  get(documentPath: string): LintResult | undefined {
    const held = this.unwritten.get(documentPath)?.result;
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
    const held = this.unwritten.get(documentPath)?.result;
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
    return {
      revision: row.revision,
      inputs: this.recordedInputs(database, "lint_input", documentPath),
    };
  }

  /** The last run of a document that gave no result, when no later one gave one. */
  failure(documentPath: string): LintFailure | undefined {
    const held = this.unwritten.get(documentPath)?.failure;
    if (held !== undefined) {
      return held ?? undefined;
    }
    const database = this.open();
    const row = database
      .prepare(
        "SELECT revision, kind, message, failed_at, diagnostics FROM lint_failure WHERE path = ?",
      )
      .get(documentPath) as
      | {
          revision: string;
          kind: FlowmarkLintFailureKind;
          message: string;
          failed_at: string;
          diagnostics: string;
        }
      | undefined;
    return row === undefined
      ? undefined
      : {
          revision: row.revision,
          kind: row.kind,
          message: row.message,
          failedAt: row.failed_at,
          diagnostics: JSON.parse(row.diagnostics) as DocumentLintDiagnostic[],
          inputs: this.recordedInputs(database, "lint_failure_input", documentPath),
        };
  }

  private recordedInputs(
    database: DatabaseSync,
    table: InputTable,
    documentPath: string,
  ): RecordedInputs {
    const inputs = database
      .prepare(`SELECT name, value FROM ${table} WHERE path = ?`)
      .all(documentPath) as Array<{ name: string; value: string }>;
    return new Map(inputs.map(({ name, value }) => [name, value]));
  }

  /** The documents whose last result or failure was made with the input `name`. */
  madeWithInput(name: string): string[] {
    return this.dependents("name = ?", [name], (candidate) => candidate === name);
  }

  /** The documents whose last result or failure was made with an input of the kind `kind`. */
  madeWithInputOfKind(kind: string): string[] {
    // `;` is the character after `:`, so the range holds each name of the kind.
    return this.dependents("name >= ? AND name < ?", [`${kind}:`, `${kind};`], (candidate) =>
      candidate.startsWith(`${kind}:`),
    );
  }

  private dependents(
    condition: string,
    values: string[],
    matches: (name: string) => boolean,
  ): string[] {
    const rows = this.open()
      .prepare(
        `SELECT path FROM lint_input WHERE ${condition}
         UNION SELECT path FROM lint_failure_input WHERE ${condition}`,
      )
      .all(...values, ...values) as Array<{ path: string }>;
    const held = [...this.unwritten]
      .filter(([, { result, failure }]) =>
        [...(result?.inputs.keys() ?? []), ...(failure?.inputs.keys() ?? [])].some(matches),
      )
      .map(([documentPath]) => documentPath);
    return [...new Set([...rows.map((row) => row.path), ...held])];
  }

  /** The documents that have a result or a failure. */
  paths(): string[] {
    const rows = this.open()
      .prepare("SELECT path FROM lint_result UNION SELECT path FROM lint_failure")
      .all() as Array<{ path: string }>;
    return rows.map((row) => row.path);
  }

  /** Writes the result of one document. A refused write keeps it in memory. */
  set(documentPath: string, result: LintResult, inputs: RecordedInputs): void {
    this.change(documentPath, { result: { result, inputs }, failure: null });
  }

  /** Writes that a run of one document gave no result. Its last result stays. */
  setFailure(documentPath: string, failure: LintFailure): void {
    this.change(documentPath, { failure });
  }

  deleteFailure(documentPath: string): void {
    this.change(documentPath, { failure: null });
  }

  /** Removes the failure of each document. */
  deleteFailures(): void {
    const rows = this.open().prepare("SELECT path FROM lint_failure").all() as Array<{
      path: string;
    }>;
    for (const documentPath of new Set([
      ...rows.map((row) => row.path),
      ...this.unwritten.keys(),
    ])) {
      this.deleteFailure(documentPath);
    }
  }

  /** Removes what is kept of one document. */
  delete(documentPath: string): void {
    this.change(documentPath, { result: null, failure: null });
  }

  private change(documentPath: string, change: Unwritten): void {
    this.unwritten.set(documentPath, { ...this.unwritten.get(documentPath), ...change });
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
  private write(
    database: DatabaseSync,
    documentPath: string,
    { result: made, failure }: Unwritten,
  ): void {
    if (made !== undefined) {
      database.prepare("DELETE FROM lint_result WHERE path = ?").run(documentPath);
    }
    if (made) {
      const { result, inputs } = made;
      database
        .prepare(
          "INSERT INTO lint_result (path, revision, linted_at, diagnostics) VALUES (?, ?, ?, ?)",
        )
        .run(documentPath, result.revision, result.lintedAt, JSON.stringify(result.diagnostics));
      this.writeInputs(database, "lint_input", documentPath, inputs);
    }
    if (failure !== undefined) {
      database.prepare("DELETE FROM lint_failure WHERE path = ?").run(documentPath);
    }
    if (failure) {
      const { revision, kind, message, failedAt, diagnostics, inputs } = failure;
      database
        .prepare(
          `INSERT INTO lint_failure (path, revision, kind, message, failed_at, diagnostics)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(documentPath, revision, kind, message, failedAt, JSON.stringify(diagnostics));
      this.writeInputs(database, "lint_failure_input", documentPath, inputs);
    }
  }

  private writeInputs(
    database: DatabaseSync,
    table: InputTable,
    documentPath: string,
    inputs: RecordedInputs,
  ): void {
    const insert = database.prepare(`INSERT INTO ${table} (path, name, value) VALUES (?, ?, ?)`);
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
            this.write(database, documentPath, { result: { result, inputs: new Map() } });
          }
        }
      });
    }
    rmSync(file);
  }
}
