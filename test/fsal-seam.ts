/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FSAL test seam
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Boots the REAL file operations of the main process and the
 *                  REAL workspace index, search and document
 *                  bibliographies over one workspace directory, with its watcher on the real files. They talk
 *                  over a real
 *                  message channel, as they do across their processes. A
 *                  spec must import the headless Electron harness before
 *                  this.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { pagePortEnd } from "@common/workspace-connection/port-end";
import { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import ConfigProvider from "source/app/service-providers/config";
import FSAL from "source/app/service-providers/fsal";
import LogProvider from "source/app/service-providers/log";
import type { AnyDescriptor, DirectoryListing } from "source/types/common/fsal";
import { LogNotification, TaskNotification } from "source/types/workspace-service/host";
import { CitationLabels } from "source/workspace-service/citations/citation-labels";
import { DocumentBibliographies } from "source/workspace-service/citations/document-bibliographies";
import { DocumentTexts } from "source/workspace-service/language-server/document-texts";
import { WorkspaceLinks } from "source/workspace-service/links";
import { MainProcess } from "source/workspace-service/main-process";
import { ProcessQueue } from "source/workspace-service/process-queue";
import { WorkspaceReferences } from "source/workspace-service/references";
import { ReferenceRename } from "source/workspace-service/references/reference-rename";
import { WorkspaceSearch } from "source/workspace-service/search";
import { ServiceConfig } from "source/workspace-service/service-config";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import { WorkspaceTags } from "source/workspace-service/tags";
import { WorkspaceIndex } from "source/workspace-service/workspace-index";
import type { IndexEvent } from "source/workspace-service/workspace-index/indexed-file";
import type { NotificationType } from "vscode-jsonrpc";
import { unexpectedStoreWriteFailure } from "./store-write-failure";
import { workspaceServiceDouble } from "./workspace-service-double";

/** The source of the program that the built app has as `watcher-thread.cjs`. */
const WATCHER_THREAD = path.resolve(
  "source",
  "workspace-service",
  "workspace-index",
  "watcher-thread.ts",
);

type TaskMessage = typeof TaskNotification extends NotificationType<infer P> ? P : never;

/** The file operations and the index of one booted workspace. */
export class BootedWorkspace {
  /** What the index said of its tasks, in the order in which it came. */
  readonly tasks: TaskMessage[] = [];

  constructor(
    readonly fsal: FSAL,
    readonly service: WorkspaceServiceClient,
    readonly index: WorkspaceIndex,
    readonly config: ConfigProvider,
    readonly references: WorkspaceReferences,
    /** The previews of renames, which a window asks for at the language server. */
    readonly rename: ReferenceRename,
    readonly shutdown: () => Promise<void>,
  ) {}

  /** The descriptor that the index has for a path. */
  async descriptorOf(absPath: string): Promise<AnyDescriptor> {
    return await this.service.invoke("workspace-index", {
      command: "get-descriptor",
      payload: absPath,
    });
  }

  /** The paths that the index lists below a directory. */
  async list(directoryPath: string): Promise<DirectoryListing> {
    return await this.service.invoke("workspace-index", {
      command: "list-directory",
      payload: directoryPath,
    });
  }

  /** The descriptor of each path of the workspace, once it is indexed. */
  async indexed(): Promise<AnyDescriptor[]> {
    await this.index.whenIndexed();
    // An answer arrives after each message that the index sent before it, so
    // `tasks` is complete.
    await this.service.invoke("workspace-index", { command: "find-descriptor", payload: "/" });
    return [...this.index.listedDescriptors()];
  }
}

/**
 * A booted workspace `root`. The file filters are off, so the index lists
 * every path: the temporary file of an atomic write is a listed path like any
 * other file.
 */
export async function bootFsal(root: string): Promise<BootedWorkspace> {
  return await boot(root, true, () => {});
}

/**
 * A booted workspace `root` with the file filters of the configuration
 * template on, as the application starts.
 */
export async function bootFilteredFsal(
  root: string,
  configure: (config: ConfigProvider) => void = () => {},
): Promise<BootedWorkspace> {
  return await boot(root, false, configure);
}

/**
 * The workspace service over the files as they are on disk at each request:
 * the index of the workspaces boots for one request, because a spec writes a
 * file and asks about it before a watcher reports it.
 */
export function workspaceServiceOnDisk(
  openWorkspaces: () => string[],
  configure: (config: ConfigProvider) => void = () => {},
): Pick<WorkspaceServiceClient, "invoke"> {
  return {
    invoke: async (...request) => {
      const roots = openWorkspaces();
      const workspace = await boot(roots[0], true, (config) => {
        config.set("app.openWorkspaces", roots);
        configure(config);
      });
      try {
        return await workspace.service.invoke(...request);
      } finally {
        await workspace.shutdown();
      }
    },
  };
}

/** The file operations of the main process for a spec without an index. */
export function fileOperations(): FSAL {
  const log = new LogProvider();
  return new FSAL(log, templateConfig(log), workspaceServiceDouble());
}

/**
 * The real provider with the values of the configuration template. It is not
 * booted: a boot reads the configuration file and opens the onboarding window.
 */
function templateConfig(log: LogProvider): ConfigProvider {
  return new ConfigProvider(log, [path.resolve("static", "lang")], unexpectedStoreWriteFailure);
}

async function boot(
  root: string,
  showIgnored: boolean,
  configure: (config: ConfigProvider) => void,
): Promise<BootedWorkspace> {
  const log = new LogProvider();
  const config = templateConfig(log);
  config.set("app.openWorkspaces", [root]);
  config.set("fileManager.showIgnored", showIgnored);
  configure(config);

  const { port1, port2 } = new MessageChannel();
  const serviceEnd = pagePortEnd(port1);
  const connection = createPortConnection(serviceEnd);
  const registry = new ServiceRegistry();
  registry.add(connection);
  const serviceConfig = new ServiceConfig(structuredClone(config.get()));
  config.on("update", (option?: string) => {
    serviceConfig.replace(structuredClone(config.get()), option ?? null);
  });
  const userData = await mkdtemp(path.join(tmpdir(), "zettlr-index-user-data-"));
  const main = new MainProcess(connection);
  const index = new WorkspaceIndex(main, serviceConfig, registry, userData, false, WATCHER_THREAD);
  // They answer on their channels of the registry.
  new WorkspaceSearch(main, serviceConfig, registry, index);
  const texts = new DocumentTexts();
  new WorkspaceLinks(index, texts, serviceConfig, registry);
  const references = new WorkspaceReferences(index, texts, serviceConfig);
  const rename = new ReferenceRename(index, texts, references, serviceConfig, registry);
  const tags = new WorkspaceTags(main, index, registry, userData);
  // No engine: this workspace answers which files a document cites from.
  new DocumentBibliographies(
    main,
    serviceConfig,
    registry,
    index,
    texts,
    {
      synchronizeDatabases: async () => {},
      itemsOf: async () => [],
      labelledWorks: () => undefined,
      awaitsLibrary: () => false,
      labelsByKey: () => new Map(),
      labels: new CitationLabels(new ProcessQueue(), userData, () => {}),
      onChanged: () => {},
    },
    userData,
  );

  const service = new WorkspaceServiceClient(
    async () => pagePortEnd(port2),
    (toService) => {
      toService.onNotification(LogNotification, ({ level, message, details }) => {
        log[level](message, details);
      });
      toService.onNotification(TaskNotification, (message) => {
        workspace.tasks.push(message);
      });
    },
  );
  const workspace = new BootedWorkspace(
    new FSAL(log, config, service),
    service,
    index,
    config,
    references,
    rename,
    async () => {
      // A running index sends its progress on the port.
      await index.whenIndexed();
      await index.shutdown();
      await tags.shutdown();
      serviceEnd.close();
      await rm(userData, { recursive: true });
    },
  );
  await service.connect();
  await tags.boot();
  await index.boot();
  connection.listen();
  return workspace;
}

/**
 * Resolves when the watcher of the index reports a file in `root`. The
 * watcher reports nothing before its first scan ends, and the boot does not
 * wait for that scan, so a spec that changes a file one time (a removal)
 * waits for this first. The probe file is removed again.
 */
export async function untilWatching(workspace: BootedWorkspace, root: string): Promise<void> {
  const probe = path.join(root, "watcher-probe.md");
  let reported = false;
  workspace.index.onEvents((events: IndexEvent[]): void => {
    if (events.some((event) => "descriptor" in event && event.descriptor.path === probe)) {
      reported = true;
    }
  });
  const deadline = Date.now() + 20_000;
  let writes = 0;
  while (!reported && Date.now() < deadline) {
    writes += 1;
    await writeFile(probe, `# Probe ${writes}\n`);
    await sleep(250);
  }
  await rm(probe);
  assert.ok(reported, `the watcher of the index must report ${probe}`);
}
