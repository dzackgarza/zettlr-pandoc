/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        openLintService
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The document lint of the workspace service in the process
 *                  of the spec, with the installed Flowmark and a client on
 *                  a port. The spec has a workspace, a home and a profile of
 *                  its own, and tells the lint of each document that it
 *                  writes, as the workspace index does.
 *
 * END HEADER
 */

// The harness must load before the file parser, which imports Electron.
import "./headless-electron-harness.cjs";
import type { ExternalDiagnostic } from "@common/diagnostics/external-linter";
import {
  DiagnosticSource,
  type WorkspaceLintPartialResult,
} from "@common/language-server/diagnostics";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";
import { LanguageClient } from "@common/modules/language-client/language-client";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { type PortEnd, pagePortEnd } from "@common/workspace-connection/port-end";
import { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import { TikzFigures } from "@dzack/tikz-render/figure-owner";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import {
  type ConfigOptions,
  getConfigTemplate,
} from "source/app/service-providers/config/get-config-template";
import * as FSALDirectory from "source/app/service-providers/fsal/fsal-directory";
import { resolveTikzRenderConfig } from "source/app/util/resolve-tikz-render-config";
import type { ServiceMessage, ServiceResponse } from "source/types/workspace-service/contract";
import { DocumentLint } from "source/workspace-service/document-lint";
import type {
  DocumentLintIPCContract,
  DocumentLintLookup,
  DocumentLintRecord,
} from "source/workspace-service/document-lint/ipc-contract";
import { FlowmarkServer } from "source/workspace-service/flowmark";
import { LanguageServer } from "source/workspace-service/language-server";
import { DocumentTexts } from "source/workspace-service/language-server/document-texts";
import { WorkspaceLinks } from "source/workspace-service/links";
import { ProcessQueue } from "source/workspace-service/process-queue";
import { WorkspaceReferences } from "source/workspace-service/references";
import { CitationReadings } from "source/workspace-service/references/pandoc-citations";
import { ServiceConfig } from "source/workspace-service/service-config";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import { parse as parseCodeFile } from "source/workspace-service/workspace-index/code-file";
import getMarkdownFileParser from "source/workspace-service/workspace-index/file-parser";
import type {
  IndexEvent,
  IndexedDescriptor,
  IndexedMarkdownFile,
} from "source/workspace-service/workspace-index/indexed-file";
import { parse as parseMarkdownFile } from "source/workspace-service/workspace-index/markdown-file";

import { openTestDocument, type TestDocument } from "./language-service-seam";

const FIXTURE_TIKZ_DATA = path.join(__dirname, "../packages/tikz-render/test/fixtures/tikz-data");

export interface LintHome {
  root: string;
  home: string;
  workspace: string;
  userData: string;
  config: ConfigOptions;
}

/** A workspace without documents, and a home with the files that a lint reads. */
export async function createLintHome(): Promise<LintHome> {
  const root = await mkdtemp(path.join(os.tmpdir(), "zettlr-document-lint-"));
  const home = path.join(root, "home");
  const workspace = path.join(root, "workspace");
  const userData = path.join(root, "user-data");
  const pandoc = path.join(home, ".pandoc");
  await mkdir(path.join(pandoc, "styles", "macros"), { recursive: true });
  await mkdir(path.join(pandoc, "templates", "css"), { recursive: true });
  await mkdir(workspace);
  await mkdir(userData);
  await writeFile(path.join(pandoc, "styles", "shortcuts.json"), "{}");
  await writeFile(
    path.join(pandoc, "styles", "macros", "base.tex"),
    "\\newcommand{\\ZZ}{\\mathbb{Z}}\n",
  );
  await writeFile(
    path.join(pandoc, "templates", "css", "mathjax-macros.json"),
    JSON.stringify({ ZZ: "\\mathbb{Z}" }),
  );
  await copyFile(
    path.join(FIXTURE_TIKZ_DATA, "templates", "standalone-tikz.tex"),
    path.join(pandoc, "templates", "standalone-tikz.tex"),
  );
  const config = getConfigTemplate("en-US");
  config.export.cslLibrary = "";
  config.app.openWorkspaces = [workspace];
  config.editor.lint.flowmark.timeoutMs = 60_000;
  return { root, home, workspace, userData, config };
}

/** One entry of the status bar. */
export interface ReportedTask {
  title: string;
  info: string;
  failure: Error | undefined;
  settled: boolean;
}

type Command = keyof DocumentLintIPCContract;

export class LintService {
  readonly errors: Array<{ message: string; cause: unknown }> = [];
  readonly tasks: ReportedTask[] = [];
  /** The document of each editor that heard of another lint of its text. */
  readonly refreshes: string[] = [];
  readonly lint: DocumentLint;
  /** Whether the index still reads files of the workspace. */
  reading = false;
  readonly queue = new ProcessQueue();
  readonly flowmark = new FlowmarkServer(process.env);
  readonly config: ServiceConfig;
  /** The connection of a client, as a window or the main process has one. */
  readonly client: WorkspaceServiceClient;
  /** The language client of a window. */
  readonly languageClient: LanguageClient;
  private readonly editors = new Map<string, TestDocument>();
  private readonly ends: PortEnd[] = [];
  private closed = false;
  /** The figures that the compiler has answered for. */
  checkedFigures = 0;
  /** What the workspace index lists, and who follows it. */
  private readonly listed = new Map<string, IndexedDescriptor>();
  private readonly followers: Array<(events: IndexEvent[]) => void> = [];

  constructor(readonly at: LintHome) {
    this.config = new ServiceConfig(at.config);
    const registry = new ServiceRegistry();
    const figures = new TikzFigures({
      config: async () =>
        await resolveTikzRenderConfig(
          { dataDir: FIXTURE_TIKZ_DATA, figuresDir: "" },
          at.home,
          at.userData,
          process.env,
        ),
      enqueue: (run, options) => this.queue.enqueue(run, options),
      invalidated: () => {},
      report: (error) => {
        this.errors.push({ message: "figure", cause: error });
      },
    });
    const index: ConstructorParameters<typeof WorkspaceLinks>[0] &
      ConstructorParameters<typeof WorkspaceReferences>[0] = {
      onEvents: (listener) => {
        this.followers.push(listener);
      },
      onIndexed: () => {},
      listedDescriptor: (listedPath) => this.listed.get(listedPath),
      listedDescriptors: () => this.listed.values(),
      findDescriptor: async (listedPath) => this.listed.get(listedPath) ?? null,
      onUnlistedLatex: () => {},
      unlistedLatexFile: () => undefined,
      whenIndexed: async () => {},
      isReading: () => this.reading,
    };
    const texts = new DocumentTexts();
    const links = new WorkspaceLinks(index, texts, this.config, registry);
    const references = new WorkspaceReferences(index, texts, this.config);
    const main: ConstructorParameters<typeof DocumentLint>[0]["main"] = {
      error: (message, cause) => {
        this.errors.push({ message, cause });
      },
      warning: () => {},
      startTask: (title) => {
        const task: ReportedTask = { title, info: "", failure: undefined, settled: false };
        this.tasks.push(task);
        return {
          update: ({ info }) => {
            task.info = info ?? task.info;
          },
          settle: (failure) => {
            task.failure = failure;
            task.settled = true;
          },
        };
      },
    };
    this.lint = new DocumentLint({
      main,
      config: this.config,
      service: registry,
      queue: this.queue,
      flowmark: this.flowmark,
      texts,
      links,
      references,
      directories: { getAnyDirectoryDescriptor: FSALDirectory.parse },
      readDocument: async (documentPath) => await this.read(documentPath),
      isReading: () => this.reading,
      figures: {
        check: async (request, call) => {
          const checked = await figures.check(request, call);
          this.checkedFigures += 1;
          return checked;
        },
        input: async (name, changed, unwatched) => await figures.input(name, changed, unwatched),
        contextHash: async () => await figures.contextHash(),
        documentGone: () => {},
        onContextChanged: () => {},
      },
      home: at.home,
      env: process.env,
      userDataDirectory: at.userData,
    });
    const languageServer = new LanguageServer({
      index: { isReading: () => this.reading, whileReading: async () => {} },
      texts,
      config: this.config,
      links,
      tags: { tags: () => [], coloredTag: () => undefined },
      references,
      rename: {
        preview: async () => {
          throw new Error("This service renames no reference");
        },
      },
      citations: new CitationReadings(this.queue),
      bibliographies: {
        worksOf: async () => [],
        labelSuffixesOf: async () => new Map(),
        onLabelsChanged: () => {},
      },
      dictionaries: { check: () => true, onChanged: () => {} },
      languageTool: { check: async () => ({ diagnostics: [] }) },
      flowmark: this.flowmark,
      lint: this.lint,
      main,
    });
    this.followers.push((events) => {
      this.lint.workspaceChanged(events);
    });
    this.client = new WorkspaceServiceClient(async () => {
      const { port1, port2 } = new MessageChannel();
      const end = pagePortEnd(port1);
      this.ends.push(end);
      const connection = createPortConnection(end);
      registry.add(connection);
      languageServer.connect(end);
      connection.listen();
      return pagePortEnd(port2);
    });
    this.languageClient = new LanguageClient((connect, refuse) => {
      this.client.onPort((end) => {
        if (!this.closed) {
          connect(end);
        }
      }, refuse);
    });
  }

  async invoke<K extends Command>(
    message: ServiceMessage<"document-lint", K>,
    signal?: AbortSignal,
  ): Promise<ServiceResponse<"document-lint", K>> {
    return await this.client.invoke("document-lint", message, signal);
  }

  /** Reads the document at `documentPath` for the lint, as the workspace index does. */
  async index(documentPath: string): Promise<void> {
    const descriptor = documentPath.endsWith(".tex")
      ? await parseCodeFile(documentPath, null)
      : await this.read(documentPath);
    this.listed.set(documentPath, descriptor);
    this.publish([{ event: "add", descriptor }]);
  }

  /** Takes a deleted document out of the index of the workspace. */
  unlisted(documentPath: string): void {
    this.listed.delete(documentPath);
    this.publish([{ event: "unlink", path: documentPath }]);
  }

  private publish(events: IndexEvent[]): void {
    for (const follow of this.followers) {
      follow(events);
    }
  }

  private async read(documentPath: string): Promise<IndexedMarkdownFile> {
    const { linkFormat, idRE } = this.config.get().zkn;
    return await parseMarkdownFile(documentPath, null, getMarkdownFileParser(idRE, linkFormat));
  }

  /** Writes a document of the workspace, and gives its path. */
  async write(name: string, text: string): Promise<string> {
    const documentPath = path.join(this.at.workspace, name);
    await writeFile(documentPath, text);
    await this.index(documentPath);
    return documentPath;
  }

  /** The lint that the author or an agent asks for by name. */
  async ask(documentPath: string, text: string): Promise<DocumentLintRecord> {
    return await this.invoke({ command: "lint-text", payload: { path: documentPath, text } });
  }

  /**
   * The lint that an editor shows of `text`. The editor of the document opens
   * with its first text, and the next one is a change of it.
   */
  async edit(documentPath: string, text: string): Promise<ExternalDiagnostic[] | undefined> {
    let editor = this.editors.get(documentPath);
    if (editor === undefined) {
      editor = openTestDocument(this.languageClient, documentPath, text);
      this.editors.set(documentPath, editor);
      this.editorOf(documentPath).onDiagnosticsChanged = () => {
        this.refreshes.push(documentPath);
      };
    } else if (editor.state.doc.toString() !== text) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text } });
    }
    return await this.shown(documentPath);
  }

  /** The lint that the editor of a document shows of its present text. */
  async shown(documentPath: string): Promise<ExternalDiagnostic[] | undefined> {
    return await this.editorOf(documentPath).diagnostics(DiagnosticSource.flowmark);
  }

  private editorOf(documentPath: string): LanguageDocument {
    const document = this.editors.get(documentPath)?.languageDocument;
    if (document === undefined) {
      throw new Error(`No editor has ${documentPath}`);
    }
    return document;
  }

  closeEditor(documentPath: string): void {
    this.editorOf(documentPath).close();
    this.editors.delete(documentPath);
  }

  /** Follows the problems of the workspace until `signal` aborts. */
  async problems(
    onResult: (result: WorkspaceLintPartialResult) => void,
    signal: AbortSignal,
  ): Promise<never> {
    return await this.languageClient.workspaceDiagnostics([], onResult, signal);
  }

  async known(documentPath: string): Promise<DocumentLintLookup> {
    const [lookup] = await this.invoke({ command: "results", payload: [{ path: documentPath }] });
    return lookup;
  }

  /** Waits until what is known of a document satisfies `holds`. */
  async until(
    documentPath: string,
    holds: (lookup: DocumentLintLookup) => boolean,
  ): Promise<DocumentLintLookup> {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const lookup = await this.known(documentPath);
      if (holds(lookup)) {
        return lookup;
      }
      if (Date.now() > deadline) {
        throw new Error(`${documentPath} stays ${JSON.stringify(lookup)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async current(documentPath: string): Promise<DocumentLintRecord> {
    const { record } = await this.until(documentPath, ({ current }) => current);
    if (record === undefined) {
      throw new Error(`${documentPath} is current without a result`);
    }
    return record;
  }

  /** Ends the service. A second call does nothing. */
  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      await this.lint.shutdown();
    } finally {
      await this.flowmark.shutdown();
      for (const end of this.ends) {
        end.close();
      }
    }
  }
}

/** Starts the lint service, whose index still reads the workspace. */
export async function openUnindexedLintService(at: LintHome): Promise<LintService> {
  const service = new LintService(at);
  await service.lint.boot();
  return service;
}

/**
 * Starts the lint service over the documents at `documentPaths`, which its
 * index has read when this returns.
 */
export async function openLintService(
  at: LintHome,
  documentPaths: string[] = [],
): Promise<LintService> {
  const service = await openUnindexedLintService(at);
  for (const documentPath of documentPaths) {
    await service.index(documentPath);
  }
  service.lint.workspaceIndexed();
  // The lint starts once it knows the installed Flowmark, as this answer does.
  await service.invoke({ command: "queue-stopped" });
  return service;
}

export async function removeLintHome(at: LintHome): Promise<void> {
  await rm(at.root, { recursive: true, force: true });
}
