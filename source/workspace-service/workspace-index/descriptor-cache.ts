/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DescriptorCache
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The descriptor of each file that the workspace index
 *                  parsed: one row
 *                  of the derived-state database for each file, read when the
 *                  file is asked for the first time and written when the file
 *                  is parsed.
 *
 *                  The rows only spare a parse at the next start. When the
 *                  database fails, the cause is in the logfile and the
 *                  descriptors of this run stay in memory.
 *
 * END HEADER
 */

import type { DatabaseSync } from "node:sqlite";
import { rmSync } from "fs";
import path from "path";
import { openDerivedState } from "source/app/util/derived-state-database";
import { inTransaction } from "source/app/util/sqlite-database";
import type { CodeFileDescriptor, OtherFileDescriptor } from "source/types/common/fsal";
import type { ServiceLogger } from "../main-process";
import type { IndexedMarkdownFile } from "./indexed-file";

type CachedDescriptor = IndexedMarkdownFile | CodeFileDescriptor | OtherFileDescriptor;

export default class DescriptorCache {
  /** Undefined before the first use; null after the shutdown or a failed open. */
  private database: DatabaseSync | null | undefined;
  /** The descriptors that were asked for or made since the start. */
  private readonly descriptors = new Map<string, CachedDescriptor>();

  constructor(
    private readonly logger: ServiceLogger,
    private readonly userDataDirectory: string,
  ) {}

  get(key: string): CachedDescriptor | undefined {
    const known = this.descriptors.get(key);
    if (known !== undefined) {
      return known;
    }
    const stored = this.attempt(
      (database) =>
        database.prepare("SELECT descriptor FROM file_descriptor WHERE path = ?").get(key) as
          | { descriptor: string }
          | undefined,
    );
    if (stored === undefined) {
      return undefined;
    }
    const descriptor = JSON.parse(stored.descriptor) as CachedDescriptor;
    this.descriptors.set(key, descriptor);
    return descriptor;
  }

  set(key: string, value: CachedDescriptor): void {
    this.descriptors.set(key, value);
    this.attempt((database) =>
      database
        .prepare(
          `INSERT INTO file_descriptor (path, descriptor) VALUES (?, ?)
           ON CONFLICT (path) DO UPDATE SET descriptor = excluded.descriptor`,
        )
        .run(key, JSON.stringify(value)),
    );
  }

  del(key: string): void {
    this.descriptors.delete(key);
    this.attempt((database) =>
      database.prepare("DELETE FROM file_descriptor WHERE path = ?").run(key),
    );
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  clearCache(): void {
    this.descriptors.clear();
    this.attempt((database) => database.exec("DELETE FROM file_descriptor"));
  }

  /** Remove the rows that this run did not use, and close the database. */
  shutdown(): void {
    this.attempt((database) => {
      const rows = database.prepare("SELECT path FROM file_descriptor").all() as unknown as Array<{
        path: string;
      }>;
      const unused = rows.filter((row) => !this.descriptors.has(row.path));
      const remove = database.prepare("DELETE FROM file_descriptor WHERE path = ?");
      inTransaction(database, () => {
        for (const row of unused) {
          remove.run(row.path);
        }
      });
      this.logger.info(`[Descriptor cache] Removed ${unused.length} unused descriptors.`);
    });
    this.database?.close();
    this.database = null;
  }

  private attempt<T>(run: (database: DatabaseSync) => T): T | undefined {
    if (this.database === undefined) {
      this.database = this.open();
    }
    if (this.database === null) {
      return undefined;
    }
    try {
      return run(this.database);
    } catch (error) {
      this.logger.error("[Descriptor cache] The descriptor rows could not be used", error);
      return undefined;
    }
  }

  private open(): DatabaseSync | null {
    try {
      const database = openDerivedState(this.userDataDirectory, this.logger);
      // Earlier versions kept the descriptors in files of this directory.
      rmSync(path.join(this.userDataDirectory, "fsal"), { recursive: true, force: true });
      return database;
    } catch (error) {
      this.logger.error("[Descriptor cache] The derived-state database could not be opened", error);
      return null;
    }
  }
}
