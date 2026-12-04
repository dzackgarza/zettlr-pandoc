import { hashDocumentSource } from "@common/pandoc-util/extract-references";
import { hasMarkdownExt } from "@common/util/file-extention-checks";
import isErrnoException from "@common/util/is-errno-exception";
import { isAtOrInsideRoot } from "@common/util/renderer-path-polyfill";
import { sha256Text } from "@common/util/sha256";
import type { WikilinkIndex, WikilinkReading } from "@common/util/wikilink-resolution";
import type { FixAllEdit, FixAllPlan } from "@dts/common/fix-all";
import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
import type { DirDescriptor } from "@dts/common/fsal";
import type {
  ApplyProblemFixRequest,
  ListProblemsRequest,
  ProblemDocument,
  UnlintedDocument,
  WorkspaceProblems,
} from "@dts/common/problems";
import type { TexCommandVocabulary } from "@dts/common/tex-vocabulary";
import { tikzTemplateDependencyHash } from "@dzack/tikz-render/tikz-render";
import type { ConfigOptions } from "@providers/config/get-config-template";
import type FSAL from "@providers/fsal";
import type { FSALEventPayload } from "@providers/fsal";
import type LogProvider from "@providers/log";
import type LongRunningTaskProvider from "@providers/long-running-tasks";
import type { LongRunningTask } from "@providers/long-running-tasks/task";
import type { WorkspaceReferenceState } from "@providers/references/reference-index";
import { createHash } from "crypto";
import { readdir, readFile, stat } from "fs/promises";
import { availableParallelism } from "os";
import path from "path";
import { trans } from "source/common/i18n-main";
import writeFileAtomic from "write-file-atomic";
import { documentLintAuthority } from "../../util/document-bibliographies";
import {
  createDocumentLintContext,
  type DocumentLintDiagnostic,
  type DocumentLintSharedContext,
  lintDocumentText,
  macroAliasPath,
} from "../../util/document-lint";
import {
  FLOWMARK_HOST_VOCABULARY,
  type FlowmarkReferenceContext,
  flowmarkReferenceContext,
  type WorkspaceDefinitions,
  wikilinkResolutions,
  workspaceDefinitions,
} from "../../util/flowmark-lint-context";
import { flowmarkInstallIdentity } from "../../util/flowmark-runtime";
import { readTexCommandVocabulary } from "../../util/flowmark-tex-vocabulary";
import { resolveTikzRenderConfig } from "../../util/resolve-tikz-render-config";
import { systemErrorCause } from "../../util/system-error-cause";
import { workspaceLintRows } from "../../util/workspace-lint-results";
import ProviderContract from "../provider-contract";

export interface DocumentLintRecord {
  revision: string;

  inputs: string;

  lintedAt: string;
  diagnostics: DocumentLintDiagnostic[];

  complete: boolean;
}

export interface DocumentLintFailure {
  kind: FlowmarkLintFailureKind | "lint-error" | "unreadable";
  message: string;

  failedAt: string;
}

export interface DocumentLintLookup {
  record?: DocumentLintRecord;

  current: boolean;

  failure?: DocumentLintFailure;
}

interface FailedRun extends DocumentLintFailure {
  revision: string;

  inputs?: string;
}

export type DocumentLintSource =
  | { path: string; text: string }
  | { path: string; unreadable: string };

export interface DocumentLintDependencies {
  log: LogProvider;
  config: {
    get: () => {
      export: { cslLibrary: string };
      tikz: Pick<ConfigOptions["tikz"], "dataDir" | "figuresDir">;
      zkn: Pick<ConfigOptions["zkn"], "linkFormat">;
      editor: {
        lint: { flowmark: ConfigOptions["editor"]["lint"]["flowmark"] };
      };
    };
  };

  buffers: {
    readMarkdownBufferContent: (filePath: string) => string | undefined;

    lastEditorInputAt: () => number;
  };
  references?: { getSnapshot: () => WorkspaceReferenceState };

  links?: { index: WikilinkIndex };
  fsal?: Pick<FSAL, "getAnyDirectoryDescriptor" | "getAllLoadedDescriptors" | "on" | "off">;

  lrt?: Pick<LongRunningTaskProvider, "registerTask" | "settleTask">;
  homeDirectory: string;
  env: NodeJS.ProcessEnv;
  userDataDirectory: string;
  onDrain?: () => void;
}

interface CacheFile {
  entries: Record<string, DocumentLintRecord>;
}

const CACHE_FILE = "document-lint-cache.json";

const RECONCILE_DEBOUNCE_MS = 1_000;
const PERSIST_DEBOUNCE_MS = 2_000;

const INPUT_IDLE_MS = 1_000;

const WORKER_COUNT = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));

const FLOWMARK_CONFIG_NAMES = [".flowmark.toml", "flowmark.toml", "pyproject.toml"];

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function fixEdits(diagnostics: readonly DocumentLintDiagnostic[]): FixAllEdit[] {
  const edits: FixAllEdit[] = [];
  let cursor = 0;
  const fixable = diagnostics
    .filter((diagnostic) => diagnostic.fix !== undefined)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  for (const diagnostic of fixable) {
    if (diagnostic.fix === undefined || diagnostic.from < cursor) {
      continue;
    }
    edits.push({
      from: diagnostic.from,
      to: diagnostic.to,
      insert: diagnostic.fix.replacement,
      rule: diagnostic.rule,
    });
    cursor = diagnostic.to;
  }
  return edits;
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

type DirectoryReader = Pick<FSAL, "getAnyDirectoryDescriptor">;

interface DocumentInputs {
  bibliographies?: string[];
  projectRoots?: string[];
  references?: FlowmarkReferenceContext;
}

class ContentHashes {
  private readonly known = new Map<string, { mtimeMs: number; size: number; hash: string }>();

  async of(filePath: string): Promise<string> {
    const info = await stat(filePath);
    const known = this.known.get(filePath);
    if (known !== undefined && known.mtimeMs === info.mtimeMs && known.size === info.size) {
      return known.hash;
    }
    const hash = createHash("sha256")
      .update(await readFile(filePath))
      .digest("hex");
    this.known.set(filePath, { mtimeMs: info.mtimeMs, size: info.size, hash });
    return hash;
  }
}

class LintPass {
  constructor(private readonly contentHashes: ContentHashes) {}

  private readonly stamps = new Map<string, Promise<string>>();
  private aliasStamp: Promise<string> | undefined;
  private readonly trees = new Map<string, Promise<string[]>>();
  private readonly directories = new Map<string, Promise<DirDescriptor>>();
  private tikzHash: string | undefined;
  private definitions: WorkspaceDefinitions | undefined;

  directoryReader(fsal: DirectoryReader): DirectoryReader {
    return {
      getAnyDirectoryDescriptor: async (absPath) => {
        let pending = this.directories.get(absPath);
        if (pending === undefined) {
          pending = fsal.getAnyDirectoryDescriptor(absPath);
          this.directories.set(absPath, pending);
        }
        return await pending;
      },
    };
  }

  tikzTemplate(templatePath: string): string {
    this.tikzHash ??= tikzTemplateDependencyHash(templatePath);
    return this.tikzHash;
  }

  workspaceDefinitions(references: {
    getSnapshot: () => WorkspaceReferenceState;
  }): WorkspaceDefinitions {
    this.definitions ??= workspaceDefinitions(references.getSnapshot());
    return this.definitions;
  }

  async stamp(filePath: string): Promise<string> {
    let pending = this.stamps.get(filePath);
    if (pending === undefined) {
      pending = this.contentHashes.of(filePath).then(
        (hash) => `${filePath}\0${hash}`,
        () => `${filePath}\0absent`,
      );
      this.stamps.set(filePath, pending);
    }
    return await pending;
  }

  async macroAliasStamp(filePath: string): Promise<string> {
    this.aliasStamp ??= readFile(filePath).then(
      (bytes) => `${filePath}\0${createHash("sha256").update(bytes).digest("hex")}`,
      (error: unknown) => {
        if (!isErrnoException(error)) {
          throw error;
        }
        return `${filePath}\0${error.code === "ENOENT" ? "absent" : `error:${error.code}`}`;
      },
    );
    return await this.aliasStamp;
  }

  async tree(root: string): Promise<string[]> {
    let pending = this.trees.get(root);
    if (pending === undefined) {
      pending = this.readTree(root);
      this.trees.set(root, pending);
    }
    return await pending;
  }

  private async readTree(root: string): Promise<string[]> {
    let entries;
    try {
      entries = await readdir(root, { recursive: true, withFileTypes: true });
    } catch {
      return [await this.stamp(root)];
    }
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .sort();
    return await Promise.all(files.map(async (file) => await this.stamp(file)));
  }

  async flowmarkConfig(documentPath: string): Promise<string[]> {
    const candidates: string[] = [];
    let directory = path.dirname(documentPath);
    for (;;) {
      candidates.push(...FLOWMARK_CONFIG_NAMES.map((name) => path.join(directory, name)));
      const parent = path.dirname(directory);
      if (parent === directory) {
        break;
      }
      directory = parent;
    }
    const stamps = await Promise.all(candidates.map(async (file) => await this.stamp(file)));
    return stamps.filter((stamp) => !stamp.endsWith("\0absent"));
  }
}

export default class DocumentLintProvider extends ProviderContract {
  private readonly entries = new Map<string, DocumentLintRecord>();

  private readonly failures = new Map<string, FailedRun>();
  private readonly contentHashes = new ContentHashes();

  private readonly queue = new Map<string, LintPass>();
  private readonly inFlight = new Map<string, Promise<DocumentLintRecord>>();
  private activeWorkers = 0;

  private readonly idleWaits = new Set<() => void>();

  private batch: { task: LongRunningTask; total: number; done: number; failed: number } | undefined;
  private flowmarkIdentity: string | undefined;

  private flowmarkIdentityFailure: Error | undefined;
  private reconcileTimer: NodeJS.Timeout | undefined;
  private persistTimer: NodeJS.Timeout | undefined;
  private readonly backgroundTasks = new Set<Promise<void>>();
  private backgroundFailure: Error | undefined;
  private booted = false;
  private stopped = false;

  private readonly onFsalEvents = (events: FSALEventPayload[]): void => {
    for (const payload of events) {
      if (payload.event === "unlink") {
        this.failures.delete(payload.path);
        if (this.entries.delete(payload.path)) {
          this.schedulePersist();
        }
      } else if (
        (payload.event === "add" || payload.event === "change") &&
        hasMarkdownExt(payload.descriptor.path)
      ) {
        this.scheduleReconcile();
      }
    }
  };

  constructor(private readonly deps: DocumentLintDependencies) {
    super();
  }

  private get cachePath(): string {
    return path.join(this.deps.userDataDirectory, CACHE_FILE);
  }

  async boot(): Promise<void> {
    await this.loadCache();
    await this.refreshFlowmarkIdentity();
    this.deps.fsal?.on("fsal-events", this.onFsalEvents);
    this.booted = true;
    this.scheduleReconcile();
  }

  async shutdown(): Promise<void> {
    this.stopped = true;
    for (const endWait of [...this.idleWaits]) {
      endWait();
    }
    this.deps.fsal?.off("fsal-events", this.onFsalEvents);
    clearTimeout(this.reconcileTimer);
    clearTimeout(this.persistTimer);
    await Promise.all(this.backgroundTasks);
    await this.persist();
    this.assertBackgroundHealthy();
  }

  async flowmarkUpdated(): Promise<void> {
    if (!this.booted) {
      return;
    }
    await this.refreshFlowmarkIdentity();

    this.failures.clear();
    this.scheduleReconcile();
  }

  async retry(): Promise<void> {
    this.failures.clear();
    this.backgroundFailure = undefined;
    if (this.flowmarkIdentity === undefined) {
      await this.refreshFlowmarkIdentity();
    }
    this.schedulePersist();
    this.scheduleReconcile();
  }

  async lint(documentPath: string, text: string): Promise<DocumentLintRecord> {
    this.assertBackgroundHealthy();
    return await this.lintIn(new LintPass(this.contentHashes), documentPath, text);
  }

  private async lintIn(
    pass: LintPass,
    documentPath: string,
    text: string,
  ): Promise<DocumentLintRecord> {
    const document = await this.documentInputs(documentPath, text, pass);
    if (documentPath === "") {
      return await this.run(documentPath, text, document, "");
    }
    const revision = sha256Text(text);
    const inputs = await this.inputsKey(documentPath, text, document, pass);
    const cached = this.entries.get(documentPath);
    if (cached !== undefined && cached.revision === revision && cached.inputs === inputs) {
      return cached;
    }
    return await this.runOnce(documentPath, text, document, revision, inputs);
  }

  async lookup(sources: DocumentLintSource[]): Promise<DocumentLintLookup[]> {
    this.assertBackgroundHealthy();
    const pass = new LintPass(this.contentHashes);
    return await Promise.all(
      sources.map(async (source) => {
        if ("unreadable" in source) {
          return {
            current: false,
            failure: {
              kind: "unreadable" as const,
              message: source.unreadable,
              failedAt: new Date().toISOString(),
            },
          };
        }
        const record = this.entries.get(source.path);
        const failedRun = this.failures.get(source.path);
        const revision = sha256Text(source.text);
        const recordOfText = record !== undefined && record.revision === revision;
        const failureOfText = failedRun !== undefined && failedRun.revision === revision;

        const inputs =
          recordOfText || (failureOfText && failedRun.inputs !== undefined)
            ? await this.inputsKey(
                source.path,
                source.text,
                await this.documentInputs(source.path, source.text, pass),
                pass,
              )
            : undefined;
        const current = recordOfText && record.inputs === inputs;
        const failed =
          failureOfText && (failedRun.inputs === undefined || failedRun.inputs === inputs);
        if (!current && !failed) {
          this.enqueue(source.path, pass);
        }
        if (!failed) {
          return { record, current };
        }
        return {
          record,
          current,
          failure: {
            kind: failedRun.kind,
            message: failedRun.message,
            failedAt: failedRun.failedAt,
          },
        };
      }),
    );
  }

  private async runOnce(
    documentPath: string,
    text: string,
    document: DocumentInputs,
    revision: string,
    inputs: string,
  ): Promise<DocumentLintRecord> {
    const flightKey = `${documentPath}\0${revision}\0${inputs}`;
    let pending = this.inFlight.get(flightKey);
    if (pending === undefined) {
      pending = this.run(documentPath, text, document, inputs).finally(() => {
        this.inFlight.delete(flightKey);
      });
      this.inFlight.set(flightKey, pending);
    }
    return await pending;
  }

  async texCommandVocabulary(): Promise<TexCommandVocabulary> {
    return await readTexCommandVocabulary(await this.sharedContext());
  }

  private async sharedContext(): Promise<DocumentLintSharedContext> {
    return await createDocumentLintContext({
      homeDirectory: this.deps.homeDirectory,
      env: this.deps.env,
      wikilinks: this.wikilinkReading(),
      tikzRenderConfig: this.tikzRenderConfig(),
      flowmarkLintTimeoutMs: this.deps.config.get().editor.lint.flowmark.timeoutMs,
    });
  }

  private async run(
    documentPath: string,
    text: string,
    document: DocumentInputs,
    inputs: string,
  ): Promise<DocumentLintRecord> {
    const context = await this.sharedContext();
    const outcome = await lintDocumentText(text, documentPath, context, document);
    const record: DocumentLintRecord = {
      revision: sha256Text(text),
      inputs,
      lintedAt: new Date().toISOString(),
      diagnostics: outcome.diagnostics,
      complete: outcome.complete,
    };
    if (documentPath === "") {
      return record;
    }

    if (outcome.failure !== undefined) {
      this.failures.set(documentPath, {
        ...outcome.failure,
        failedAt: record.lintedAt,
        revision: record.revision,
        inputs,
      });
      return record;
    }
    this.failures.delete(documentPath);
    if (this.flowmarkIdentity !== undefined) {
      this.entries.set(documentPath, record);
      this.schedulePersist();
    }
    return record;
  }

  private wikilinkReading(): WikilinkReading | undefined {
    if (this.deps.links === undefined) {
      return undefined;
    }
    return { index: this.deps.links.index, linkFormat: this.deps.config.get().zkn.linkFormat };
  }

  private tikzRenderConfig(): ReturnType<typeof resolveTikzRenderConfig> {
    const config = this.deps.config.get();
    return resolveTikzRenderConfig(
      config.tikz.dataDir,
      config.tikz.figuresDir,
      this.deps.homeDirectory,
      this.deps.userDataDirectory,
      this.deps.env,
    );
  }

  private async documentInputs(
    documentPath: string,
    text: string,
    pass: LintPass,
  ): Promise<DocumentInputs> {
    const references =
      this.deps.references === undefined
        ? undefined
        : flowmarkReferenceContext(
            documentPath,
            text,
            pass.workspaceDefinitions(this.deps.references),
          );
    return { ...(await this.authority(documentPath, text, pass)), references };
  }

  private async authority(
    documentPath: string,
    text: string,
    pass: LintPass,
  ): Promise<{ bibliographies?: string[]; projectRoots?: string[] }> {
    const mainLibrary = this.deps.config.get().export.cslLibrary;
    if (documentPath === "") {
      return { bibliographies: mainLibrary === "" ? [] : [mainLibrary] };
    }
    if (this.deps.fsal === undefined) {
      return {};
    }
    return await documentLintAuthority(
      pass.directoryReader(this.deps.fsal),
      mainLibrary,
      documentPath,
      text,
    );
  }

  private async inputsKey(
    documentPath: string,
    text: string,
    document: DocumentInputs,
    pass: LintPass,
  ): Promise<string> {
    const wikilinks = this.wikilinkReading();
    const macroRoot = path.join(this.deps.homeDirectory, ".pandoc", "styles", "macros");
    const mathJaxMacros = path.join(
      this.deps.homeDirectory,
      ".pandoc",
      "templates",
      "css",
      "mathjax-macros.json",
    );
    return digest({
      vocabulary: FLOWMARK_HOST_VOCABULARY,
      flowmark: this.flowmarkIdentity,
      macros: [...(await pass.tree(macroRoot)), await pass.stamp(mathJaxMacros)],
      macroAliases: await pass.macroAliasStamp(macroAliasPath(this.deps.homeDirectory)),
      tikz: pass.tikzTemplate(this.tikzRenderConfig().templatePath),
      texinputs: this.deps.env.TEXINPUTS ?? null,

      references: document.references === undefined ? null : document.references.resolutions,
      wikilinks:
        wikilinks === undefined ? null : digest(wikilinkResolutions(text, documentPath, wikilinks)),
      bibliographies:
        document.bibliographies === undefined
          ? null
          : await Promise.all(document.bibliographies.map(async (file) => await pass.stamp(file))),
      projectRoots: document.projectRoots === undefined ? null : document.projectRoots,
      flowmarkConfig: await pass.flowmarkConfig(documentPath),
    });
  }

  private async refreshFlowmarkIdentity(): Promise<void> {
    await flowmarkInstallIdentity().then(
      (identity) => {
        this.flowmarkIdentity = identity;
        this.flowmarkIdentityFailure = undefined;
      },
      (error: unknown) => {
        this.flowmarkIdentity = undefined;
        this.flowmarkIdentityFailure = error instanceof Error ? error : new Error(String(error));
        this.deps.log.error(
          "[Document Lint] Results are not cached: the installed Flowmark is unknown",
          error,
        );
      },
    );
  }

  private scheduleReconcile(): void {
    if (this.stopped) {
      return;
    }
    clearTimeout(this.reconcileTimer);
    this.reconcileTimer = setTimeout(() => {
      this.startBackground(this.reconcile(), "Reconcile workspace lint cache");
    }, RECONCILE_DEBOUNCE_MS);
  }

  private assertBackgroundHealthy(): void {
    if (this.backgroundFailure !== undefined) {
      throw this.backgroundFailure;
    }
  }

  private startBackground(operation: Promise<void>, title: string): void {
    const task = operation
      .catch((error: unknown) => {
        const failure = error instanceof Error ? error : new Error(String(error));
        this.backgroundFailure = failure;
        this.deps.log.error(`[Document Lint] ${title} failed`, failure);

        this.deps.onDrain?.();
        if (this.deps.lrt !== undefined) {
          const status = this.deps.lrt.registerTask(trans(title), "Flowmark", undefined, false);
          this.deps.lrt.settleTask(status, failure);
        }
      })
      .finally(() => {
        this.backgroundTasks.delete(task);
      });
    this.backgroundTasks.add(task);
  }

  private async reconcile(): Promise<void> {
    if (this.deps.fsal === undefined || this.flowmarkIdentity === undefined) {
      return;
    }
    const paths = await this.workspaceDocuments();
    const known = new Set(paths);
    for (const entryPath of [...this.entries.keys()]) {
      if (
        !known.has(entryPath) &&
        this.deps.buffers.readMarkdownBufferContent(entryPath) === undefined
      ) {
        this.entries.delete(entryPath);
        this.schedulePersist();
      }
    }
    const sources = await Promise.all(
      paths.map(async (documentPath) => await this.source(documentPath)),
    );
    await this.lookup(sources);
  }

  async workspaceDocuments(): Promise<string[]> {
    if (this.deps.fsal === undefined) {
      throw new Error("[Document Lint] The workspace documents need the FSAL");
    }
    return (await this.deps.fsal.getAllLoadedDescriptors())
      .filter((descriptor) => descriptor.type === "file" && hasMarkdownExt(descriptor.path))
      .map((descriptor) => descriptor.path);
  }

  queueStopped(): string | null {
    return this.flowmarkIdentityFailure === undefined ? null : this.flowmarkIdentityFailure.message;
  }

  async workspaceProblems(request: ListProblemsRequest): Promise<WorkspaceProblems> {
    this.assertBackgroundHealthy();
    const allPaths = await this.workspaceDocuments();
    const workspacePath = request.workspacePath;
    const paths =
      request.scope === "all"
        ? allPaths
        : workspacePath === undefined
          ? []
          : allPaths.filter((filePath) => isAtOrInsideRoot(filePath, workspacePath));
    const sources = await Promise.all(paths.map(async (filePath) => await this.source(filePath)));
    const lookups = await workspaceLintRows(this, sources);
    const documents: ProblemDocument[] = [];
    const pendingPaths: string[] = [];
    const failed: UnlintedDocument[] = [];
    lookups.forEach((lookup, index) => {
      const filePath = paths[index];
      const source = sources[index];
      const record = lookup.record;
      if (lookup.failure !== undefined) {
        failed.push({
          path: filePath,
          name: path.basename(filePath),
          cause: lookup.failure.message,
        });
      }
      if (record === undefined || "unreadable" in source) {
        if (lookup.failure === undefined) {
          pendingPaths.push(filePath);
        }
        return;
      }
      if (record.diagnostics.length === 0) {
        return;
      }
      const counts = { error: 0, warning: 0, info: 0 };
      const diagnostics = record.diagnostics.map((diagnostic) => {
        counts[diagnostic.severity] += 1;
        return {
          severity: diagnostic.severity,
          rule: diagnostic.rule,
          source: diagnostic.source,
          message: diagnostic.message,
          line: diagnostic.line,
          column: diagnostic.column,
          from: diagnostic.from,
          to: diagnostic.to,
          fix: diagnostic.fix === undefined ? null : diagnostic.fix,
        };
      });
      documents.push({
        path: filePath,
        name: path.basename(filePath),
        state: lookup.current ? "current" : "stale",
        sourceHash: hashDocumentSource(source.text),
        diagnostics,
        counts,
      });
    });
    documents.sort((a, b) => a.path.localeCompare(b.path));
    pendingPaths.sort();
    failed.sort((a, b) => a.path.localeCompare(b.path));
    return {
      documents,
      pendingPaths,
      failed,
      queueStopped: this.queueStopped(),
      documentCount: paths.length,
      queueActive: this.activeWorkers > 0 || this.queue.size > 0,
    };
  }

  async hasCurrentFix(request: ApplyProblemFixRequest): Promise<boolean> {
    this.assertBackgroundHealthy();
    if (!(await this.workspaceDocuments()).includes(request.documentPath)) {
      return false;
    }
    const text = await this.currentText(request.documentPath);
    if (hashDocumentSource(text) !== request.sourceHash) {
      return false;
    }
    const [lookup] = await this.lookup([{ path: request.documentPath, text }]);
    if (!lookup.current || lookup.record === undefined) {
      return false;
    }
    return lookup.record.diagnostics.some(
      (diagnostic) =>
        diagnostic.from === request.from &&
        diagnostic.to === request.to &&
        diagnostic.fix?.replacement === request.replacement,
    );
  }

  async planFixes(documentPaths: string[]): Promise<FixAllPlan> {
    this.assertBackgroundHealthy();
    const task = this.deps.lrt?.registerTask(trans("Finding fixes"), "Flowmark", undefined, false);
    const plan: FixAllPlan = {
      documents: [],
      documentsChecked: documentPaths.length,
      unlinted: [],
    };
    const pass = new LintPass(this.contentHashes);
    let next = 0;
    let done = 0;
    const worker = async (): Promise<void> => {
      while (next < documentPaths.length) {
        const documentPath = documentPaths[next];
        next += 1;
        const source = await this.source(documentPath);
        if ("unreadable" in source) {
          this.deps.log.error(
            `[Document Lint] Could not read ${documentPath}: ${source.unreadable}`,
          );
          plan.unlinted.push(documentPath);
          done += 1;
          continue;
        }
        const text = source.text;
        const record = await this.lintIn(pass, documentPath, text);
        if (!record.complete) {
          plan.unlinted.push(documentPath);
        } else {
          const edits = fixEdits(record.diagnostics);
          if (edits.length > 0) {
            plan.documents.push({
              documentPath,
              sourceHash: hashDocumentSource(text),
              edits,
            });
          }
        }
        done += 1;
        task?.update({
          info: trans("%s of %s documents", done, documentPaths.length),
          percentage: done / documentPaths.length,
        });
      }
    };
    try {
      await Promise.all(Array.from({ length: WORKER_COUNT }, worker));
    } catch (error) {
      if (task !== undefined) {
        this.deps.lrt?.settleTask(task, error instanceof Error ? error : new Error(String(error)));
      }
      throw error;
    }
    if (task !== undefined) {
      this.deps.lrt?.settleTask(task);
    }
    plan.documents.sort((a, b) => a.documentPath.localeCompare(b.documentPath));
    plan.unlinted.sort();
    return plan;
  }

  private async source(documentPath: string): Promise<DocumentLintSource> {
    return await this.currentText(documentPath).then(
      (text) => ({ path: documentPath, text }),
      (error: unknown) => {
        if (!isErrnoException(error)) {
          throw error;
        }
        return { path: documentPath, unreadable: error.message };
      },
    );
  }

  private async currentText(documentPath: string): Promise<string> {
    return (
      this.deps.buffers.readMarkdownBufferContent(documentPath) ??
      (await readFile(documentPath, "utf8"))
    );
  }

  private enqueue(documentPath: string, pass: LintPass): void {
    if (this.stopped || this.flowmarkIdentity === undefined) {
      return;
    }
    if (!this.queue.has(documentPath)) {
      this.countQueued();
    }

    this.queue.set(documentPath, pass);
    while (this.activeWorkers < WORKER_COUNT && this.queue.size > 0) {
      this.activeWorkers += 1;
      this.startBackground(this.work(), "Lint workspace documents");
    }
  }

  private async editorsIdle(): Promise<void> {
    for (;;) {
      const remaining = INPUT_IDLE_MS - (Date.now() - this.deps.buffers.lastEditorInputAt());
      if (remaining <= 0 || this.stopped) {
        return;
      }
      if (this.batch !== undefined) {
        this.batch.task.update({
          info: trans(
            "%s of %s documents; waiting for a pause in the editor",
            this.batch.done,
            this.batch.total,
          ),
          percentage: this.batch.done / this.batch.total,
        });
      }
      await new Promise<void>((resolve) => {
        const endWait = (): void => {
          clearTimeout(timer);
          this.idleWaits.delete(endWait);
          resolve();
        };
        const timer = setTimeout(endWait, remaining);
        this.idleWaits.add(endWait);
      });
      if (this.batch !== undefined) {
        this.showProgress(this.batch);
      }
    }
  }

  private async work(): Promise<void> {
    try {
      while (!this.stopped && this.queue.size > 0) {
        await this.editorsIdle();

        const next = this.queue.entries().next();
        if (this.stopped || next.done === true) {
          break;
        }
        const [documentPath, pass] = next.value;
        this.queue.delete(documentPath);
        const linted = await this.lintQueued(pass, documentPath);
        if (!linted && this.batch !== undefined) {
          this.batch.failed += 1;
        }
        if (this.batch !== undefined) {
          this.batch.done += 1;
          this.showProgress(this.batch);
        }
      }
    } finally {
      this.activeWorkers -= 1;
      if (this.activeWorkers === 0 && this.queue.size === 0) {
        this.settleBatch();
        this.deps.onDrain?.();
      }
    }
  }

  private async lintQueued(pass: LintPass, documentPath: string): Promise<boolean> {
    const text = await this.currentText(documentPath).catch((error: unknown) => {
      this.deps.log.error(`[Document Lint] Could not read ${documentPath}`, error);
      return undefined;
    });
    if (text === undefined) {
      return false;
    }
    return await this.lintIn(pass, documentPath, text).then(
      (record) => {
        if (!record.complete) {
          this.deps.log.error(
            `[Document Lint] Flowmark could not lint ${documentPath}`,
            this.failures.get(documentPath),
          );
        }
        return record.complete;
      },
      (error: unknown) => {
        const failure = error instanceof Error ? error : new Error(String(error));
        this.deps.log.error(`[Document Lint] Could not lint ${documentPath}`, failure);
        this.failures.set(documentPath, {
          kind: "lint-error",
          message: failure.message,
          failedAt: new Date().toISOString(),
          revision: sha256Text(text),
        });
        return false;
      },
    );
  }

  private countQueued(): void {
    if (this.deps.lrt === undefined) {
      return;
    }
    if (this.batch === undefined) {
      const task = this.deps.lrt.registerTask(
        trans("Linting workspace documents"),
        undefined,
        undefined,
        false,
      );
      this.batch = { task, total: 0, done: 0, failed: 0 };
    }
    this.batch.total += 1;
    this.showProgress(this.batch);
  }

  private showProgress(batch: { task: LongRunningTask; total: number; done: number }): void {
    batch.task.update({
      info: trans("%s of %s documents", batch.done, batch.total),
      percentage: batch.done / batch.total,
    });
  }

  private settleBatch(): void {
    const batch = this.batch;
    if (batch === undefined || this.deps.lrt === undefined) {
      return;
    }
    this.batch = undefined;
    this.deps.lrt.settleTask(
      batch.task,
      batch.failed === 0
        ? undefined
        : new Error(
            trans(
              "%s documents could not be linted; the Problems view names each one",
              batch.failed,
            ),
          ),
    );
  }

  private async loadCache(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(this.cachePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return;
      }
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      this.deps.log.warning(
        `[Document Lint] Discarding the unreadable lint cache ${this.cachePath}`,
        error,
      );
      return;
    }
    const entries = (parsed as Partial<CacheFile> | null)?.entries;
    if (typeof entries !== "object" || entries === null) {
      this.deps.log.warning(
        `[Document Lint] Discarding the malformed lint cache ${this.cachePath}`,
      );
      return;
    }
    for (const [documentPath, record] of Object.entries(entries)) {
      if (isRecord(record)) {
        this.entries.set(documentPath, record);
      }
    }
  }

  private schedulePersist(): void {
    if (this.stopped) {
      return;
    }
    clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.startBackground(this.persist(), "Write the workspace lint cache");
    }, PERSIST_DEBOUNCE_MS);
  }

  private async persist(): Promise<void> {
    const file: CacheFile = { entries: Object.fromEntries(this.entries) };
    await writeFileAtomic(this.cachePath, JSON.stringify(file), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        throw new Error(
          trans(
            "Could not write the lint results to %s: %s.",
            this.cachePath,
            systemErrorCause(error),
          ),
          { cause: error },
        );
      },
    );
  }
}
