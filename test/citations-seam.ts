/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CitationsUnderTest, CitationSettings
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     The REAL citation engine of the workspace service, with the
 *                  locales that the app ships and the bibliographies of the
 *                  documents, over a real message channel: a
 *                  spec asks as a window or the main process asks, and hears
 *                  the events that they hear. The parse of a library runs on
 *                  the thread that the app gives it; the thread of a spec
 *                  inherits the TypeScript loader of the Mocha process. A
 *                  spec must import the headless Electron harness before this.
 *
 * END HEADER
 */

import path from "node:path";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { pagePortEnd } from "@common/workspace-connection/port-end";
import { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import { getConfigTemplate } from "source/app/service-providers/config/get-config-template";
import { parse as parseDirectory } from "source/app/service-providers/fsal/fsal-directory";
import LogProvider from "source/app/service-providers/log";
import {
  Citations,
  type CitationsConfig,
  type CitationsEnvironment,
} from "source/workspace-service/citations";
import { DocumentBibliographies } from "source/workspace-service/citations/document-bibliographies";
import { DocumentTexts } from "source/workspace-service/language-server/document-texts";
import { ProcessQueue } from "source/workspace-service/process-queue";
import { ServiceConfig } from "source/workspace-service/service-config";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import { userData } from "./headless-electron-harness.cjs";

/** The source of the program that the built app has as `database-loader-worker.cjs`. */
export const DATABASE_LOADER_THREAD = path.resolve(
  "source",
  "workspace-service",
  "citations",
  "util",
  "database-loader-worker.ts",
);

/** The style asset that the application ships and loads when none is configured. */
export const CHICAGO_STYLE = path.resolve("static", "csl-styles", "chicago-author-date.csl");

/** The settings of the engine, which a spec can change as the author does. */
export class CitationSettings implements CitationsConfig {
  private readonly listeners: Array<(option?: string) => void> = [];

  constructor(
    private readonly values: { cslLibrary: string; cslStyle: string },
    private readonly appLang = "en-US",
  ) {}

  on(_event: "update", callback: (option?: string) => void): void {
    this.listeners.push(callback);
  }

  get(): ReturnType<CitationsConfig["get"]> {
    return { appLang: this.appLang, export: this.values };
  }

  set(option: "cslLibrary" | "cslStyle", value: string): void {
    this.values[option] = value;
    for (const listener of this.listeners) {
      listener(`export.${option}`);
    }
  }
}

/** What the bibliographies of the documents take from the index of the workspaces. */
type FoldersAndBooks = ConstructorParameters<typeof DocumentBibliographies>[3];

/** The folders as they are on disk, and no Quarto book: a spec without an index. */
const FOLDERS_ON_DISK: FoldersAndBooks = {
  getAnyDirectoryDescriptor: async (dirPath) => await parseDirectory(dirPath),
  quartoBibliographies: () => [],
  onEvents: () => {},
};

/** The engine, not booted, and a client that is connected to it. */
export class CitationsUnderTest {
  readonly citations: Citations;
  readonly bibliographies: DocumentBibliographies;
  readonly service: WorkspaceServiceClient;
  readonly texts = new DocumentTexts();
  private readonly closePort: () => void;

  constructor(
    settings: CitationSettings,
    environment: Partial<CitationsEnvironment> = {},
    index: FoldersAndBooks = FOLDERS_ON_DISK,
  ) {
    const { port1, port2 } = new MessageChannel();
    const serviceEnd = pagePortEnd(port1);
    const connection = createPortConnection(serviceEnd);
    const registry = new ServiceRegistry();
    registry.add(connection);
    this.citations = new Citations(
      new LogProvider(),
      settings,
      registry,
      {
        userData,
        home: path.join(userData, "home"),
        localeDirectory: path.resolve("static", "csl-locales"),
        loaderThread: DATABASE_LOADER_THREAD,
        ...environment,
      },
      new ProcessQueue(),
    );
    this.bibliographies = new DocumentBibliographies(
      new LogProvider(),
      new ServiceConfig(getConfigTemplate("en-US")),
      registry,
      index,
      this.texts,
      this.citations,
      userData,
    );
    connection.listen();
    this.service = new WorkspaceServiceClient(async () => pagePortEnd(port2));
    this.closePort = () => {
      serviceEnd.close();
    };
  }

  async shutdown(): Promise<void> {
    await this.citations.shutdown();
    this.closePort();
  }
}

/** One service of an index and of a citation engine, as the application has it. */
export function serviceWithCitations(
  index: Pick<WorkspaceServiceClient, "invoke" | "on">,
  citations: Pick<WorkspaceServiceClient, "invoke">,
): Pick<WorkspaceServiceClient, "invoke" | "on"> {
  return {
    invoke: async (...request) =>
      await (request[0] === "workspace-index" ? index : citations).invoke(...request),
    on: index.on.bind(index),
  };
}
