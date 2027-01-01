/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The entry point of the workspace service
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The process that holds what the application derives from
 *                  the files of the author, and that answers the windows
 *                  about it: a utility process of Electron, as the shared
 *                  process of Visual Studio Code is one. The main process
 *                  starts it (@providers/workspace-service) and gives each
 *                  window a port of its own, so a request of a window does
 *                  not cross the main process.
 *
 *                  It is a Node process: `app`, `BrowserWindow`, `ipcMain`,
 *                  `dialog` and `shell` of Electron do not exist here.
 *
 * END HEADER
 */

import "vscode-jsonrpc/node";
import { loadData } from "@common/i18n-main";
import { installErrorReporter } from "@common/util/error-reporting";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { mainPortEnd } from "@common/workspace-connection/port-end";
import { ConfigNotification, type ServiceProcessMessage } from "@dts/workspace-service/host";
import type { MessageEvent, MessagePortMain } from "electron";
import path from "path";
import { BUNDLED_CITATION_RESOURCES, Citations } from "./citations";
import { DocumentBibliographies } from "./citations/document-bibliographies";
import { Dictionaries } from "./dictionary";
import { DocumentLint } from "./document-lint";
import { FlowmarkServer } from "./flowmark";
import { FragmentSourceReader } from "./fragment-sources";
import { LanguageServer } from "./language-server";
import { DocumentTexts } from "./language-server/document-texts";
import { LanguageTool } from "./language-tool";
import { WorkspaceLinks } from "./links";
import { MainProcess } from "./main-process";
import { ProcessQueue } from "./process-queue";
import { WorkspaceReferences } from "./references";
import { CitationReadings } from "./references/pandoc-citations";
import { ReferenceRename } from "./references/reference-rename";
import { WorkspaceSearch } from "./search";
import { ServiceConfig } from "./service-config";
import { answerShutdown, type ServiceProvider } from "./service-provider";
import { ServiceRegistry } from "./service-registry";
import { Statistics } from "./stats";
import { WorkspaceTags } from "./tags";
import { TikzFigureService } from "./tikz";
import { WorkspaceIndex } from "./workspace-index";
import { BUNDLED_WATCHER_THREAD } from "./workspace-index/root-watchers";

type StartMessage = Extract<ServiceProcessMessage, { type: "start" }>;

/** What each client of the service gets on its port. */
interface Service {
  registry: ServiceRegistry;
  languageServer: LanguageServer;
}

/**
 * Starts the providers. The promise settles when each one booted; no
 * connection answers a request before it.
 */
async function start(message: StartMessage, port: MessagePortMain): Promise<Service> {
  const connection = createPortConnection(mainPortEnd(port));
  const main = new MainProcess(connection);
  installErrorReporter((entry, details) => {
    main.error(entry, details);
  });
  const { userData, home, translationDirectories, clearDerivedState } = message.environment;
  const config = new ServiceConfig(message.config);
  connection.onNotification(ConfigNotification, (change) => {
    config.replace(change.config, change.option);
  });

  const registry = new ServiceRegistry();
  registry.add(connection);
  await loadData(config.get("appLang"), translationDirectories);

  const processes = new ProcessQueue();
  const index = new WorkspaceIndex(
    main,
    config,
    registry,
    userData,
    clearDerivedState,
    BUNDLED_WATCHER_THREAD,
  );
  const texts = new DocumentTexts();
  const links = new WorkspaceLinks(index, texts, config, registry);
  const tags = new WorkspaceTags(main, index, registry, userData);
  const references = new WorkspaceReferences(index, texts, config);
  const dictionaries = new Dictionaries(main, config, registry, userData, home, [
    path.join(userData, "dict"),
    path.join(__dirname, "dict"),
  ]);
  const flowmark = new FlowmarkServer(process.env);
  const languageTool = LanguageTool.forUser(
    { config, flowmark, dictionaries },
    userData,
    process.env,
  );
  const figures = new TikzFigureService(
    main,
    config,
    registry,
    processes,
    userData,
    home,
    process.env,
  );
  const lint = new DocumentLint({
    main,
    config,
    service: registry,
    queue: processes,
    flowmark,
    texts,
    directories: index,
    links,
    references,
    readDocument: async (documentPath) => await index.readMarkdownFile(documentPath),
    isReading: () => index.isReading(),
    figures,
    home,
    env: process.env,
    userDataDirectory: userData,
  });
  // The lint hears of each document from the index, before the index starts, and
  // after the owners of the links and references.
  index.onEvents((events) => {
    lint.workspaceChanged(events);
  });
  index.onIndexed(() => {
    lint.workspaceIndexed();
  });
  const citations = new Citations(main, config, registry, {
    userData,
    home,
    ...BUNDLED_CITATION_RESOURCES,
  });
  const bibliographies = new DocumentBibliographies(
    main,
    config,
    registry,
    index,
    texts,
    citations,
  );
  const languageServer = new LanguageServer({
    main,
    index,
    texts,
    config,
    links,
    tags,
    references,
    rename: new ReferenceRename(index, texts, references, config, registry),
    citations: new CitationReadings(processes),
    bibliographies,
    dictionaries,
    flowmark,
    languageTool,
    lint,
  });
  const providers: ServiceProvider[] = [
    // Before the owner of the figures at the shutdown: a run that an author
    // waits for can wait for a figure.
    lint,
    tags,
    index,
    new WorkspaceSearch(main, config, registry, index),
    new Statistics(main, registry, userData),
    citations,
    bibliographies,
    new FragmentSourceReader(registry, home),
    dictionaries,
    figures,
    languageTool,
    flowmark,
  ];
  answerShutdown(connection, providers);
  // The index starts to read the workspace, which takes the disk and this
  // process for a while, so it is the last one. clangd answers for the open
  // files first, too, and indexes the project in the background.
  for (const provider of [...providers.filter((other) => other !== index), index]) {
    await provider.boot();
  }
  connection.listen();
  return { registry, languageServer };
}

let service: Promise<Service> | undefined;

process.parentPort.on("message", ({ data, ports }: MessageEvent) => {
  const message: ServiceProcessMessage = data;
  const [port] = ports;
  if (message.type === "start") {
    // A failure of the start is an unhandled rejection, which ends the
    // process; the main process logs its exit and decides about the next one.
    service = start(message, port);
    return;
  }
  void service?.then(({ registry, languageServer }) => {
    const end = mainPortEnd(port);
    const connection = createPortConnection(end);
    registry.add(connection);
    // The port delivers nothing before the application's connection listens.
    languageServer.connect(end);
    connection.listen();
  });
});
