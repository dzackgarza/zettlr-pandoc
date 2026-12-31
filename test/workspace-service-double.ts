/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        workspaceServiceDouble
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The workspace service for a spec that runs a provider of
 *                  the main process without an index: it answers with what
 *                  the spec gives it, and a spec sends its events. The specs
 *                  that need the real index take it from fsal-seam.ts.
 *
 * END HEADER
 */

import { EventEmitter } from "node:events";
import { readdirSync } from "node:fs";
import path from "node:path";
import type { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import type { DirectoryListing } from "source/types/common/fsal";
import type {
  ServiceChannel,
  ServiceCommand,
  ServiceEvent,
  ServiceEventContracts,
  ServiceMessage,
  ServiceResponse,
} from "source/types/workspace-service/contract";

/** The answers of a spec, for the commands of the index that its provider sends. */
export type IndexAnswers = {
  [K in ServiceCommand<"workspace-index">]?: (
    message: ServiceMessage<"workspace-index", K>,
  ) => ServiceResponse<"workspace-index", K> | Promise<ServiceResponse<"workspace-index", K>>;
};

export interface WorkspaceServiceDouble {
  invoke: WorkspaceServiceClient["invoke"];
  on: WorkspaceServiceClient["on"];
  /** Sends one event to the provider, as the service does. */
  emit<E extends ServiceEvent>(event: E, ...args: ServiceEventContracts[E]): void;
}

/** A directory and each file below it, without ignore rules. */
export function listDirectoryFromDisk({ payload }: { payload: string }): DirectoryListing {
  return {
    paths: readdirSync(payload, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name)),
    notListed: [],
  };
}

/** The Markdown files below open workspaces, as they are on disk at each request. */
export function markdownFilesOnDisk(roots: readonly string[]): IndexAnswers {
  const files = (): string[] =>
    roots
      .flatMap((root) => listDirectoryFromDisk({ payload: root }).paths)
      .filter((filePath) => filePath.endsWith(".md"));
  return {
    "list-files": () =>
      files().map((filePath) => ({
        type: "file",
        path: filePath,
        dir: path.dirname(filePath),
        name: path.basename(filePath),
        ext: ".md",
        yamlTitle: undefined,
        firstHeading: null,
        firstSentence: null,
      })),
    "filter-listed-files": ({ payload }) => {
      const listed = new Set(files());
      return payload.filter((filePath) => listed.has(filePath));
    },
  };
}

/**
 * A workspace service with an empty index, where each document cites from
 * the main library. It takes each other message and does nothing.
 */
export function workspaceServiceDouble(given: IndexAnswers = {}): WorkspaceServiceDouble {
  const answers: IndexAnswers = {
    "find-descriptor": () => null,
    "read-directory": () => [],
    "list-files": () => [],
    "filter-listed-files": () => [],
    "get-descriptor": ({ payload }) => {
      throw new Error(`The index of this spec has no ${payload}`);
    },
    ...given,
  };
  const emitter = new EventEmitter();
  return {
    invoke: async <C extends ServiceChannel, K extends ServiceCommand<C>>(
      channel: C,
      message: ServiceMessage<C, K>,
    ) => {
      if (channel === "document-bibliographies" && message.command === "get-database") {
        return CITEPROC_MAIN_DB as ServiceResponse<C, K>;
      }
      const answer = (answers as Record<string, ((message: unknown) => unknown) | undefined>)[
        message.command
      ];
      return (await (channel === "workspace-index"
        ? answer?.(message)
        : undefined)) as ServiceResponse<C, K>;
    },
    on: (event, listener) => {
      emitter.on(event, listener);
      return () => {
        emitter.off(event, listener);
      };
    },
    emit: (event, ...args) => {
      emitter.emit(event, ...args);
    },
  };
}
