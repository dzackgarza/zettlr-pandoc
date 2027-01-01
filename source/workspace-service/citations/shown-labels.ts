/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ShownLabels
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The labels that LaTeX last gave the works of each document:
 *                  rows of the derived-state database. A document that opens
 *                  again shows them while `CitationLabels` asks LaTeX.
 *
 * END HEADER
 */

import type { DatabaseSync } from "node:sqlite";
import { openDerivedState } from "source/app/util/derived-state-database";
import type { ServiceLogger } from "../main-process";
import type { WorkLabels } from "./citation-labels";

export class ShownLabels {
  private database: DatabaseSync | undefined;

  constructor(
    private readonly log: ServiceLogger,
    private readonly userDataDirectory: string,
  ) {}

  /** The last labels of the document, when they have one for each of these works. */
  of(documentPath: string, works: string[]): WorkLabels | undefined {
    const row = this.attempt(
      (database) =>
        database.prepare("SELECT labels FROM shown_labels WHERE path = ?").get(documentPath) as
          | { labels: string }
          | undefined,
    );
    const labels = row && new Map<string, string>(JSON.parse(row.labels));
    return labels && works.every((work) => labels.has(work)) ? labels : undefined;
  }

  set(documentPath: string, labels: WorkLabels): void {
    this.attempt((database) =>
      database
        .prepare(
          `INSERT INTO shown_labels (path, labels) VALUES (?, ?)
           ON CONFLICT (path) DO UPDATE SET labels = excluded.labels
           WHERE labels IS NOT excluded.labels`,
        )
        .run(documentPath, JSON.stringify([...labels])),
    );
  }

  /** Without these rows a document waits for LaTeX, so a failure stops nothing. */
  private attempt<T>(run: (database: DatabaseSync) => T): T | undefined {
    try {
      this.database ??= openDerivedState(this.userDataDirectory, this.log);
      return run(this.database);
    } catch (error) {
      this.log.error("[Citation labels] The derived-state database could not be used", error);
      return undefined;
    }
  }
}
