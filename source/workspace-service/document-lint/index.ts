/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentLint
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The lint of every Markdown document of the application, in
 *                  the workspace service. Each run is a task of the one queue
 *                  for external programs (process-queue.ts): what the author
 *                  asks for by name runs first, then the document that is
 *                  edited, then what other editors show, then the rest of
 *                  the workspace. A run ends when no one needs it any more.
 *
 *                  A result is kept with the inputs that it was made with
 *                  (LintResultStore). A change of a document or of an input
 *                  asks only for the documents that read it; nothing goes
 *                  through the workspace to find out what is outdated.
 *
 *                  A run that gave no result is no result of the document.
 *                  Its cause is kept, and a reader gets it. The same text
 *                  with the same inputs does not run again in the background
 *                  until the author asks for it or another Flowmark is
 *                  installed. When Flowmark could not lint the document, the
 *                  failure is kept with the results; when the program ended
 *                  or the run stopped, which says nothing of the document,
 *                  it is kept for the session.
 *
 * END HEADER
 */

import { stat } from "node:fs/promises";
import { setImmediate as nextTurn } from "node:timers/promises";
import isErrnoException, { hasErrnoCode } from "@common/util/is-errno-exception";
import type { FixAllPlan } from "@dts/common/fix-all";
import type { ApplyProblemFixRequest } from "@dts/common/problems";
import type { TexCommandVocabulary } from "@dts/common/tex-vocabulary";
import { hashDocumentSource } from "@dzack/pandoc-editor/references/source-hash";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import {
  createDocumentLintContext,
  type DocumentLintDiagnostic,
  type DocumentLintOutcome,
  type DocumentLintSharedContext,
  flowmarkTimeLimit,
  lintDocumentText,
} from "source/app/util/document-lint";
import { flowmarkInstallIdentity } from "source/app/util/flowmark-runtime";
import { readTexCommandVocabulary } from "source/app/util/flowmark-tex-vocabulary";
import { runEachStep } from "source/app/util/run-each-step";
import {
  collectTikzCompilerFindings,
  type TikzCompilerFinding,
} from "source/app/util/tikz-compiler-findings";
import { trans } from "source/common/i18n-main";
import type { FlowmarkServer } from "../flowmark";
import type { DocumentTexts } from "../language-server/document-texts";
import type { WorkspaceLinks } from "../links";
import type { MainProcess, ServiceTask } from "../main-process";
import { PROCESS_PRIORITY, type ProcessQueue } from "../process-queue";
import type { WorkspaceReferences } from "../references";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";
import type { TikzCheckResult } from "../tikz/ipc-contract";
import type { IndexEvent, IndexedMarkdownFile } from "../workspace-index/indexed-file";
import { fixEdits } from "./fix-edits";
import type {
  DocumentLintFailure,
  DocumentLintLookup,
  DocumentLintRecord,
  DocumentText,
} from "./ipc-contract";
import { isLatexFile, LatexLint } from "./latex-lint";
import { type LintInputSources, LintInputs, type LintReading } from "./lint-inputs";
import {
  type LintFailure,
  type LintResult,
  LintResultStore,
  type RecordedInputs,
} from "./lint-result-store";
import { LintRun } from "./lint-run";

export interface DocumentLintDependencies {
  main: Pick<MainProcess, "error" | "warning" | "startTask">;
  config: Pick<ServiceConfig, "get" | "on">;
  service: Pick<ServiceRegistry, "handle">;
  queue: ProcessQueue;
  flowmark: Pick<FlowmarkServer, "diagnostics" | "bibliographyKeys" | "texVocabulary" | "restart">;
  /** The texts that the editors have open. */
  texts: Pick<DocumentTexts, "onChange" | "openText">;
  /** The directory descriptors of the workspace, which name the project of a document. */
  directories: LintInputSources["directories"];
  /** The links of the workspace. */
  links: Pick<WorkspaceLinks, "flowmarkResolution" | "resolveText" | "onNamesChanged">;
  /** The cross-reference labels of the workspace. */
  references: LintInputSources["definitions"] &
    Pick<WorkspaceReferences, "onDefinitionsChanged" | "onLatexChanged" | "readOpenLatex">;
  /** Reads a Markdown file for the workspace index: a failure is in its `readError`. */
  readDocument: (documentPath: string) => Promise<IndexedMarkdownFile>;
  /** Whether the index still reads files of the workspace. */
  isReading: () => boolean;
  /** The owner of the TikZ figures. */
  figures: {
    check: (
      request: TikzRenderRequest,
      call: { priority: number; signal: AbortSignal },
    ) => Promise<{ result: TikzCheckResult; inputs: Array<{ name: string; value: string }> }>;
    documentGone: (documentPath: string) => void;
    onContextChanged: (listener: () => void) => void;
  } & LintInputSources["figures"];
  home: string;
  env: NodeJS.ProcessEnv;
  userDataDirectory: string;
}

/**
 * A failure that says nothing of the document, so that it is kept for the
 * session. A run that stopped outside of Flowmark has no inputs and no
 * diagnostics; a file that gave no text has the revision "".
 */
type SessionFailure =
  LintFailure | (DocumentLintFailure & { revision: string; inputs?: undefined });

/** A finished run with the inputs that it read. */
interface FinishedRun {
  record: DocumentLintRecord;
  failure?: DocumentLintOutcome["failure"];
}

interface TrackedDocument {
  /** What the workspace index has of the file; undefined for a file outside of it. */
  descriptor: IndexedMarkdownFile | undefined;
  /** sha256 of the text of the file; undefined while it is not read. */
  saved: string | undefined;
  /** Text of an editor that is not that of the file. */
  open: { text: string; revision: string } | undefined;
  /** The last text whose lint an editor asked for. */
  asked: string | undefined;
  /** What the last look at the results found for the present text. */
  state: "unknown" | "current" | "failed" | "outdated";
  /** The run that the workspace wants, for no one in particular. */
  background: { revision: string; inputs?: RecordedInputs; stop: AbortController } | undefined;
}

interface Source {
  revision: string;
  text: () => Promise<string>;
  /** The text, when it is that of an editor and no file has to be read for it. */
  shown?: string;
}

/** What is known of the lint of one document of the workspace. */
export interface DocumentProblems {
  /** The last result; it can be of an earlier text. */
  result: LintResult | undefined;
  /** Whether the result is that of the present text with the present inputs. */
  current: boolean;
  /** Why the present text has no result; null when no run of it failed. */
  cause: string | null;
}

/** How many documents are looked at before other work of the process has its turn. */
const DOCUMENTS_PER_TURN = 16;

const SUPERSEDED = "The text of the document changed.";

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function runKey(documentPath: string, revision: string): string {
  return `${documentPath}\0${revision}`;
}

function recordOf(result: LintResult): DocumentLintRecord {
  return { ...result, complete: true };
}

export class DocumentLint implements ServiceProvider {
  private readonly store: LintResultStore;
  private readonly inputs: LintInputs;
  /** The lint of the open LaTeX files, which are no documents of the workspace. */
  private readonly latex: LatexLint;
  private readonly documents = new Map<string, TrackedDocument>();
  /** The failures of this session, in place of the one that the store has of the document. */
  private readonly failures = new Map<string, SessionFailure>();
  /** The runs under way, by document and revision. */
  private readonly runs = new Map<string, LintRun<FinishedRun>>();
  /** Runs that the author or an agent waits for; the shutdown waits for them too. */
  private readonly explicit = new Set<Promise<unknown>>();

  /** Settles when the installed Flowmark is known, or known to be missing. It never rejects. */
  private identified: Promise<void> = Promise.resolve();
  private flowmark: string | undefined;
  private flowmarkFailure: Error | undefined;
  /** Why results cannot be read or written; each reader gets it until the author retries. */
  private storeFailure: Error | undefined;
  private indexed = false;
  /** Ends when the index has read the workspace: a run before that would miss labels and links. */
  private readonly ready = Promise.withResolvers<void>();
  private stopped = false;
  private closed = false;

  /** The documents whose text or inputs changed since the last look. */
  private readonly outdated = new Set<string>();
  private looking = false;

  private readonly outdatedListeners = new Set<(documentPaths: string[] | null) => void>();
  private readonly problemListeners = new Set<(documentPath: string | null) => void>();

  /** The status bar task of the workspace runs, from the first until none is left. */
  private batch: { task: ServiceTask; total: number; done: number; failed: number } | undefined;

  constructor(private readonly deps: DocumentLintDependencies) {
    this.store = new LintResultStore(deps.userDataDirectory, deps.main);
    this.inputs = new LintInputs({
      home: deps.home,
      env: deps.env,
      settings: () => {
        const config = deps.config.get();
        return {
          mainLibrary: config.export.cslLibrary,
          linkFormat: config.zkn.linkFormat,
          timeLimitMs: config.editor.lint.flowmark.timeoutMs,
        };
      },
      flowmark: () => this.flowmark,
      bibliographyKeys: async (file, signal) => await this.bibliographyKeys(file, signal),
      figures: deps.figures,
      definitions: deps.references,
      links: deps.links,
      isReading: deps.isReading,
      directories: deps.directories,
      changed: (names) => {
        this.inputsChanged(names);
      },
      failed: (error) => {
        deps.main.error("[Document Lint] Could not read an input of the lint", error);
      },
    });
    this.latex = new LatexLint({
      texts: deps.texts,
      queue: deps.queue,
      inputs: this.inputs,
      isReading: deps.isReading,
      readOpenLatex: () => {
        deps.references.readOpenLatex();
      },
      lint: async (documentPath, text, options) =>
        await lintDocumentText(deps.flowmark, text, documentPath, this.sharedContext(), options),
      problemsChanged: (documentPath) => {
        this.problemsChanged(documentPath);
      },
      outdated: (documentPaths) => {
        this.tellOutdated(documentPaths);
      },
    });
    deps.references.onLatexChanged(() => {
      this.latex.check();
    });
    this.ready.promise.catch(() => {}); // Each run that waits for it hears of it.
    deps.references.onDefinitionsChanged((labels, documentPath) => {
      this.definitionsChanged(labels, documentPath);
    });
    deps.links.onNamesChanged(() => {
      this.linkNamesChanged();
    });
    deps.figures.onContextChanged(() => {
      this.inputs.tikzContextChanged();
    });
    deps.texts.onChange((documentPath) => {
      this.editorTextChanged(documentPath);
    });
    deps.service.handle("document-lint", {
      "lint-text": async ({ payload }, { signal }) => await this.lintText(payload, signal),
      results: async ({ payload }) => await this.results(payload),
      "plan-fixes": async ({ payload }, { signal }) =>
        await this.planFixes(payload.paths, payload.open, signal),
      "has-current-fix": async ({ payload }) => await this.hasCurrentFix(payload),
      retry: async () => {
        await this.retry();
      },
      "flowmark-updated": async () => {
        await this.flowmarkUpdated();
      },
      "queue-stopped": async () => {
        await this.identified;
        return this.queueStopped();
      },
    });
  }

  async boot(): Promise<void> {
    let { linkFormat } = this.deps.config.get().zkn;
    let library = this.deps.config.get().export.cslLibrary;
    let { timeoutMs } = this.deps.config.get().editor.lint.flowmark;
    this.deps.config.on("update", () => {
      const config = this.deps.config.get();
      if (config.zkn.linkFormat !== linkFormat) {
        ({ linkFormat } = config.zkn);
        this.inputsChanged(["settings"]);
      }
      if (config.export.cslLibrary !== library) {
        library = config.export.cslLibrary;
        this.inputsChanged(["main-library"]);
      }
      if (config.editor.lint.flowmark.timeoutMs !== timeoutMs) {
        ({ timeoutMs } = config.editor.lint.flowmark);
        this.inputsChanged(["time-limit"]);
      }
    });
    // The service answers other requests meanwhile.
    this.identified = this.identifyFlowmark();
  }

  /** Ends what no one asked for by name, and waits for the rest. */
  async shutdown(): Promise<void> {
    this.stopped = true;
    this.ready.reject(new Error("The application quits."));
    for (const document of this.documents.values()) {
      document.background?.stop.abort(new Error("The application quits."));
    }
    this.problemsChanged(null);
    await Promise.allSettled(this.explicit);
    await runEachStep([
      async () => {
        await this.inputs.close();
      },
      async () => {
        this.store.writeUnwritten();
      },
      async () => {
        this.closed = true;
        this.store.close();
      },
    ]);
  }

  // ----- The documents of the workspace ------------------------------------

  /** Takes the changes of the paths that the workspace index lists. */
  workspaceChanged(events: IndexEvent[]): void {
    for (const payload of events) {
      if ("path" in payload) {
        if (payload.event === "unlink") {
          this.documentRemoved(payload.path);
        } else {
          this.inputs.directoryChanged(payload.path);
        }
      } else if (payload.descriptor.type === "directory") {
        this.inputs.directoryChanged(payload.descriptor.path);
      } else if (payload.descriptor.type === "file") {
        this.documentIndexed(payload.descriptor);
      }
    }
  }

  private documentIndexed(descriptor: IndexedMarkdownFile): void {
    const document = this.track(descriptor.path);
    document.descriptor = descriptor;
    const { sourceHash } = descriptor.references;
    // The index does not read a very large file; its first lint does.
    document.saved = sourceHash === "" ? undefined : sourceHash.slice("sha256-".length);
    this.takeOpenText(descriptor.path, document);
    this.textChanged(descriptor.path, document);
  }

  /** An editor opened, changed or closed the text of a document. */
  private editorTextChanged(documentPath: string): void {
    if (this.stopped) {
      return;
    }
    if (isLatexFile(documentPath)) {
      this.latex.textChanged(documentPath);
    }
    if (!hasMarkdownExt(documentPath)) {
      return;
    }
    const isOpen = this.isOpen(documentPath);
    const document = isOpen ? this.track(documentPath) : this.documents.get(documentPath);
    if (document === undefined) {
      return;
    }
    if (!isOpen && document.descriptor === undefined) {
      this.forget(documentPath, document);
      return;
    }
    const before = document.open?.revision ?? document.saved;
    this.takeOpenText(documentPath, document);
    if (!isOpen) {
      document.asked = undefined;
    }
    if ((document.open?.revision ?? document.saved) !== before) {
      this.textChanged(documentPath, document);
    }
  }

  private isOpen(documentPath: string): boolean {
    return this.deps.texts.openText(documentPath) !== undefined;
  }

  private takeOpenText(documentPath: string, document: TrackedDocument): void {
    const text = this.deps.texts.openText(documentPath)?.text.toString();
    const revision = text === undefined ? undefined : sha256Text(text);
    document.open =
      text === undefined || revision === undefined || revision === document.saved
        ? undefined
        : { text, revision };
  }

  /** Takes a document out that is no longer in the workspace. */
  private documentRemoved(documentPath: string): void {
    const document = this.documents.get(documentPath);
    if (document?.descriptor === undefined) {
      return;
    }
    document.descriptor = undefined;
    document.saved = undefined;
    if (this.isOpen(documentPath)) {
      this.takeOpenText(documentPath, document);
      this.problemsChanged(documentPath);
    } else {
      this.forget(documentPath, document);
    }
  }

  /**
   * Call when the index has read the workspace, also each time that it has read
   * a folder that was opened later. Then a label or a link that no document has
   * is a missing one, so the documents whose lint could not say that yet are
   * looked at again.
   */
  workspaceIndexed(): void {
    void this.identified.then(() => {
      if (!this.stopped) {
        this.start();
      }
    });
  }

  private start(): void {
    this.indexed = true;
    this.guardStore(() => {
      for (const documentPath of this.store.paths()) {
        if (!this.documents.has(documentPath)) {
          this.store.delete(documentPath);
        }
      }
    });
    this.ready.resolve();
    this.inputsChanged(["workspace"]);
    this.problemsChanged(null);
  }

  private track(documentPath: string): TrackedDocument {
    let document = this.documents.get(documentPath);
    if (document === undefined) {
      document = {
        descriptor: undefined,
        saved: undefined,
        open: undefined,
        asked: undefined,
        state: "unknown",
        background: undefined,
      };
      this.documents.set(documentPath, document);
    }
    return document;
  }

  private forget(documentPath: string, document: TrackedDocument): void {
    this.endBackground(document, new Error("The document left the workspace."));
    this.deps.figures.documentGone(documentPath);
    this.documents.delete(documentPath);
    this.outdated.delete(documentPath);
    this.failures.delete(documentPath);
    this.guardStore(() => {
      this.store.delete(documentPath);
    });
    this.problemsChanged(documentPath);
  }

  // ----- What a change makes outdated ---------------------------------------

  /** Another text of a document: a run of the earlier one is of no use. */
  private textChanged(documentPath: string, document: TrackedDocument): void {
    const revision = document.open?.revision ?? document.saved;
    if (document.background !== undefined && document.background.revision !== revision) {
      this.endBackground(document, new Error(SUPERSEDED));
    }
    this.outdate([documentPath]);
  }

  private inputsChanged(names: Iterable<string>): void {
    const changed = new Set(names);
    this.latex.check();
    this.guardStore(() => {
      this.outdate([
        ...[...changed].flatMap((name) => this.store.madeWithInput(name)),
        ...this.failedWith((candidate) => changed.has(candidate)),
      ]);
    });
  }

  private definitionsChanged(labels: string[], documentPath: string): void {
    if (labels.length === 0 || !this.indexed) {
      return;
    }
    this.guardStore(() => {
      const names = new Set(["labels", ...labels.map((label) => `reference:${label}`)]);
      this.outdate(
        [
          ...[...names].flatMap((name) => this.store.madeWithInput(name)),
          ...this.failedWith((candidate) => names.has(candidate)),
        ].filter((other) => other !== documentPath),
      );
    });
  }

  private linkNamesChanged(): void {
    if (!this.indexed) {
      return;
    }
    this.guardStore(() => {
      this.outdate([
        ...this.store.madeWithInputOfKind("wikilink"),
        ...this.failedWith((candidate) => candidate.startsWith("wikilink:")),
      ]);
    });
  }

  private failedWith(matches: (name: string) => boolean): string[] {
    return [...this.failures]
      .filter(([, failure]) => [...(failure.inputs?.keys() ?? [])].some(matches))
      .map(([documentPath]) => documentPath);
  }

  /** A run under way for a document reads its inputs again when it ends. */
  private outdate(documentPaths: Iterable<string>): void {
    for (const documentPath of documentPaths) {
      if (this.documents.has(documentPath)) {
        this.outdated.add(documentPath);
      }
    }
    this.look();
  }

  /** Looks at each document that changed, one after the other. */
  private look(): void {
    if (this.looking || !this.indexed || this.stopped || this.outdated.size === 0) {
      return;
    }
    this.looking = true;
    void this.lookAtOutdated().finally(() => {
      this.looking = false;
      this.look();
    });
  }

  private async lookAtOutdated(): Promise<void> {
    const refresh: string[] = [];
    let looked = 0;
    // A document that changes meanwhile is added again, at the end.
    for (const documentPath of this.outdated) {
      this.outdated.delete(documentPath);
      if (looked % DOCUMENTS_PER_TURN === 0) {
        await nextTurn();
      }
      looked += 1;
      if (this.stopped) {
        return;
      }
      try {
        if (await this.lookAt(documentPath)) {
          refresh.push(documentPath);
        }
      } catch (error) {
        this.storeFailed(asError(error));
        this.outdated.clear();
        return;
      }
    }
    if (refresh.length > 0) {
      this.tellOutdated(refresh);
    }
  }

  /**
   * Finds whether the last result of a document is that of its present text
   * and inputs, and starts a run where it is not.
   *
   * @return  Whether an editor has a result of this text that is outdated
   */
  private async lookAt(documentPath: string): Promise<boolean> {
    const document = this.documents.get(documentPath);
    if (document === undefined) {
      return false;
    }
    if (document.open === undefined && document.descriptor?.readError !== undefined) {
      this.endBackground(document, new Error("The file gave no text."));
      this.settle(documentPath, document, "failed");
      return false;
    }
    const source = await this.sourceOf(documentPath, document);
    if (source === undefined) {
      return false;
    }
    const { revision } = source;
    const made = this.store.madeWith(documentPath);
    let state: TrackedDocument["state"] = "outdated";
    if ((await this.presentFailure(documentPath, revision)) !== undefined) {
      state = "failed";
    } else if (made?.revision === revision && (await this.inputs.same(documentPath, made.inputs))) {
      state = "current";
    }
    if (
      this.documents.get(documentPath) !== document ||
      (document.open?.revision ?? document.saved) !== revision
    ) {
      return false; // The text changed meanwhile, and the document waits again.
    }
    this.settle(documentPath, document, state);
    if (state !== "outdated") {
      this.endBackground(document, new Error("The document has a result."));
      return false;
    }
    if (this.flowmark === undefined) {
      return false; // No result could be kept.
    }
    const { background } = document;
    if (
      background !== undefined &&
      background.inputs !== undefined &&
      !(await this.inputs.same(documentPath, background.inputs))
    ) {
      this.endBackground(document, new Error("An input of the lint changed."));
    }
    if (this.runs.has(runKey(documentPath, revision))) {
      return false; // The document is looked at again when the run ends.
    }
    // The editor asks for a text that is not saved.
    if (
      document.descriptor !== undefined &&
      document.open === undefined &&
      document.background === undefined
    ) {
      this.startBackground(documentPath, document, source);
    }
    return document.asked === revision;
  }

  /** The last failure of a document. */
  private lastFailure(documentPath: string): SessionFailure | undefined {
    return this.failures.get(documentPath) ?? this.store.failure(documentPath);
  }

  /** The failure of this text with the present inputs. */
  private async presentFailure(
    documentPath: string,
    revision: string,
  ): Promise<SessionFailure | undefined> {
    const failure = this.lastFailure(documentPath);
    return failure?.revision === revision &&
      (failure.inputs === undefined || (await this.inputs.same(documentPath, failure.inputs)))
      ? failure
      : undefined;
  }

  private settle(
    documentPath: string,
    document: TrackedDocument,
    state: TrackedDocument["state"],
  ): void {
    if (document.state !== state) {
      document.state = state;
      this.problemsChanged(documentPath);
    }
  }

  /** The present text of a document; undefined, with the cause kept, when its file gives none. */
  private async sourceOf(
    documentPath: string,
    document: TrackedDocument,
  ): Promise<Source | undefined> {
    const { open } = document;
    if (open !== undefined) {
      return { revision: open.revision, text: async () => open.text, shown: open.text };
    }
    try {
      document.saved ??= sha256Text((await readDocumentFile(documentPath)).text);
      if (this.failures.get(documentPath)?.kind === "unreadable") {
        this.failures.delete(documentPath); // It can be read now.
      }
    } catch (error) {
      this.unreadable(documentPath, document, error);
      return undefined;
    }
    return {
      revision: document.saved,
      text: async () => (await readDocumentFile(documentPath)).text,
    };
  }

  /** Reads each of these files again that gave no text: no event tells that it can be read now. */
  private async readRefused(documentPaths: Iterable<string>): Promise<void> {
    for (const documentPath of documentPaths) {
      const document = this.documents.get(documentPath);
      if (document?.descriptor?.readError === undefined) {
        continue;
      }
      let descriptor: IndexedMarkdownFile;
      try {
        descriptor = await this.deps.readDocument(documentPath);
      } catch (error) {
        this.deps.main.error(`[Document Lint] Could not read ${documentPath}`, error);
        continue; // The file is gone, and the index hears of the removal.
      }
      if (descriptor.readError === undefined && document.descriptor !== undefined) {
        this.documentIndexed(descriptor);
      }
    }
  }

  private unreadable(documentPath: string, document: TrackedDocument, error: unknown): void {
    if (!isErrnoException(error)) {
      throw error;
    }
    this.deps.main.error(`[Document Lint] Could not read ${documentPath}`, error);
    if (hasErrnoCode(error, "ENOENT", "ENOTDIR")) {
      return; // The index hears of the removal.
    }
    this.failures.set(documentPath, {
      kind: "unreadable",
      message: error.message,
      failedAt: new Date().toISOString(),
      revision: "",
    });
    this.settle(documentPath, document, "failed");
    this.problemsChanged(documentPath);
  }

  // ----- The runs -----------------------------------------------------------

  private startBackground(documentPath: string, document: TrackedDocument, source: Source): void {
    const stop = new AbortController();
    const background: NonNullable<TrackedDocument["background"]> = {
      revision: source.revision,
      stop,
    };
    document.background = background;
    if (this.batch === undefined) {
      const task = this.deps.main.startTask(trans("Linting workspace documents"));
      this.batch = { task, total: 0, done: 0, failed: 0 };
    }
    const { batch } = this;
    batch.total += 1;
    this.showProgress();
    this.run(documentPath, source, PROCESS_PRIORITY.workspace, stop.signal, (inputs) => {
      background.inputs = inputs;
    })
      .then(
        ({ record }) => {
          batch.done += 1;
          batch.failed += record.complete ? 0 : 1;
        },
        () => {
          if (stop.signal.aborted) {
            batch.total -= 1;
            return;
          }
          batch.done += 1;
          batch.failed += 1;
        },
      )
      .finally(() => {
        if (document.background === background) {
          document.background = undefined;
        }
        if (
          batch.done >= batch.total &&
          ![...this.documents.values()].some((other) => other.background !== undefined)
        ) {
          this.batch = undefined;
          batch.task.settle(
            batch.failed === 0
              ? undefined
              : new Error(
                  trans(
                    "%s documents could not be linted; the Problems view names each one",
                    batch.failed,
                  ),
                ),
          );
        } else {
          this.showProgress();
        }
        this.outdate([documentPath]);
      });
  }

  private endBackground(document: TrackedDocument, reason: Error): void {
    document.background?.stop.abort(reason);
    document.background = undefined;
  }

  private showProgress(): void {
    if (this.batch !== undefined) {
      const { task, done, total } = this.batch;
      task.update({
        info: trans("%s of %s documents", done, total),
        percentage: total === 0 ? 0 : done / total,
      });
    }
  }

  /** A run that stopped outside of the Flowmark process. */
  private runStopped(documentPath: string, revision: string, error: Error): void {
    this.deps.main.error(`[Document Lint] Could not lint ${documentPath}`, error);
    const document = this.documents.get(documentPath);
    if (document === undefined || (document.open?.revision ?? document.saved) !== revision) {
      return;
    }
    this.failures.set(documentPath, {
      kind: "lint-error",
      message: error.message,
      failedAt: new Date().toISOString(),
      revision,
    });
    this.problemsChanged(documentPath);
    this.outdate([documentPath]);
  }

  /** The kept result of a text, or a run of it, shared with whoever else asks for it. */
  private async lint(
    documentPath: string,
    source: Source,
    priority: number,
    signal?: AbortSignal,
  ): Promise<DocumentLintRecord> {
    this.assertStore();
    if (documentPath !== "") {
      const made = this.store.madeWith(documentPath);
      if (
        made?.revision === source.revision &&
        (await this.inputs.same(documentPath, made.inputs))
      ) {
        const result = this.store.get(documentPath);
        if (result?.revision === source.revision) {
          return recordOf(result);
        }
      }
    }
    return (await this.run(documentPath, source, priority, signal)).record;
  }

  private async run(
    documentPath: string,
    source: Source,
    priority: number,
    signal?: AbortSignal,
    onInputs?: (inputs: RecordedInputs) => void,
  ): Promise<FinishedRun> {
    signal?.throwIfAborted();
    const key = runKey(documentPath, source.revision);
    let run = this.runs.get(key);
    if (run === undefined) {
      const forget = (): void => {
        if (this.runs.get(key) === run) {
          this.runs.delete(key);
        }
      };
      run = new LintRun<FinishedRun>(
        this.deps.queue,
        async (self) => {
          try {
            return await this.work(self, documentPath, source, onInputs);
          } catch (error) {
            if (!self.signal.aborted && !this.stopped) {
              this.runStopped(documentPath, source.revision, asError(error));
            }
            throw error;
          } finally {
            forget();
          }
        },
        () => {
          forget();
          this.outdate([documentPath]);
        },
      );
      this.runs.set(key, run);
    }
    return await run.join(priority, signal);
  }

  /** One run: the inputs, the figures of the document, and Flowmark with both. */
  private async work(
    run: LintRun<FinishedRun>,
    documentPath: string,
    source: Source,
    onInputs?: (inputs: RecordedInputs) => void,
  ): Promise<FinishedRun> {
    // The figures need nothing of the workspace, so those of a text that an
    // editor shows do not wait until the index has read it. The answers of
    // clangd for an open file do not wait for the index of the project either.
    const ahead = new Map<string, string>();
    const shown =
      source.shown === undefined
        ? undefined
        : this.checkFigures(run, documentPath, source.shown, ahead);
    shown?.catch(() => {}); // The run hears of it below.
    await this.ready.promise;
    const readInputs = async (): Promise<{ text: string } & LintReading> => {
      const { text: read, reading } = await run.inQueue(0, async () => {
        const present = await source.text();
        return { text: present, reading: await this.inputs.read(documentPath, present) };
      });
      if ("unread" in reading) {
        // Flowmark's reading of a bibliography waits in the queue on its own.
        await this.inputs.readBibliographies(reading.unread);
        return await readInputs();
      }
      return { text: read, ...reading };
    };
    const { text, inputs, options } = await readInputs();
    onInputs?.(inputs);
    const tikzFindings = await (shown ?? this.checkFigures(run, documentPath, text, inputs));
    for (const [name, value] of ahead) {
      inputs.set(name, value);
    }
    const outcome = await run.inQueue(
      1,
      async (signal) =>
        await lintDocumentText(this.deps.flowmark, text, documentPath, this.sharedContext(), {
          ...options,
          tikzFindings,
          signal,
        }),
    );
    const record: DocumentLintRecord = {
      revision: sha256Text(text),
      lintedAt: new Date().toISOString(),
      diagnostics: outcome.diagnostics,
      complete: outcome.complete,
    };
    if (outcome.failure?.kind === "flowmark-timeout") {
      inputs.set("time-limit", await this.inputs.timeLimit());
    }
    if (documentPath !== "") {
      this.keep(documentPath, record, inputs, outcome.failure);
    }
    return { record, failure: outcome.failure };
  }

  /**
   * What the compiler finds in the figures of a text. A figure waits in the
   * queue on its own, so the run holds no place meanwhile.
   *
   * @param  {Map}  inputs  Gets the inputs of the figures
   */
  private async checkFigures(
    run: LintRun<FinishedRun>,
    documentPath: string,
    text: string,
    inputs: Map<string, string>,
  ): Promise<TikzCompilerFinding[]> {
    let figures = 0;
    return await collectTikzCompilerFindings(text, documentPath, async (request) => {
      figures += 1;
      if (figures === 1) {
        inputs.set("tikz-context", await this.inputs.tikzContext());
      }
      const figure = await run.fromOwner(
        async (priority, signal) => await this.deps.figures.check(request, { priority, signal }),
      );
      for (const input of figure.inputs) {
        const name = `figure:${input.name}`;
        const other = inputs.get(name) ?? input.value;
        // A file that changed between two figures: no present value is that of both.
        inputs.set(name, other === input.value ? input.value : "changed");
      }
      return figure.result;
    });
  }

  /** Keeps what a run gave, and looks whether it is the present result of the document. */
  private keep(
    documentPath: string,
    record: DocumentLintRecord,
    inputs: RecordedInputs,
    failure: FinishedRun["failure"],
  ): void {
    const document = this.documents.get(documentPath);
    if (document === undefined) {
      return; // A text of no document of the workspace, or of one that left it.
    }
    const present = document.open?.revision ?? document.saved;
    if (present !== undefined && present !== record.revision) {
      return; // The author sees another text by now, whose run is another one.
    }
    const { revision, lintedAt, diagnostics } = record;
    this.failures.delete(documentPath);
    if (failure !== undefined) {
      const { kind, message, ofProgram } = failure;
      const failed = { revision, kind, message, failedAt: lintedAt, diagnostics, inputs };
      if (ofProgram || this.flowmark === undefined) {
        this.failures.set(documentPath, failed);
      } else {
        this.guardStore(() => {
          this.store.setFailure(documentPath, failed);
        });
      }
      this.deps.main.error(`[Document Lint] Flowmark could not lint ${documentPath}`, {
        kind,
        message,
        revision,
      });
    } else {
      if (this.flowmark !== undefined) {
        this.guardStore(() => {
          this.store.set(documentPath, { revision, lintedAt, diagnostics }, inputs);
        });
      }
    }
    this.problemsChanged(documentPath);
    this.outdate([documentPath]);
  }

  /** Flowmark's reading of a bibliography, a task of its own among the external programs. */
  private async bibliographyKeys(file: string, signal: AbortSignal): Promise<string[]> {
    let length = 0;
    try {
      ({ size: length } = await stat(file));
    } catch (error) {
      if (!isErrnoException(error)) {
        throw error; // Flowmark names the defect of the file.
      }
    }
    const timeoutMs = flowmarkTimeLimit(
      this.deps.config.get().editor.lint.flowmark.timeoutMs,
      length,
    );
    return await this.deps.queue.enqueue(
      async (turn) =>
        await this.deps.flowmark.bibliographyKeys(file, { timeoutMs, signal: turn.signal }),
      { priority: PROCESS_PRIORITY.visible, signal },
    ).result;
  }

  private sharedContext(): DocumentLintSharedContext {
    return createDocumentLintContext({
      homeDirectory: this.deps.home,
      env: this.deps.env,
      flowmarkLintTimeoutMs: this.deps.config.get().editor.lint.flowmark.timeoutMs,
    });
  }

  // ----- The requests --------------------------------------------------------

  /**
   * The lint of the text that an editor shows. An abort of `signal` ends the
   * run, if no one else waits for it.
   *
   * @param  {boolean}  again  Whether the editor has the lint of this text and
   *                           asks if there is another one: a run that failed
   *                           with these inputs does not start again
   */
  async diagnostics(
    documentPath: string,
    text: string,
    { priority, again, signal }: { priority: number; again: boolean; signal: AbortSignal },
  ): Promise<DocumentLintDiagnostic[]> {
    if (isLatexFile(documentPath)) {
      await this.ready.promise;
      return await this.latex.diagnostics(documentPath, { priority, again, signal });
    }
    const source: Source = { revision: sha256Text(text), text: async () => text, shown: text };
    const document = this.documents.get(documentPath);
    if (document !== undefined) {
      document.asked = source.revision;
    }
    if (again) {
      this.assertStore();
      const failure = await this.presentFailure(documentPath, source.revision);
      if (failure?.inputs !== undefined) {
        return failure.diagnostics;
      }
    }
    return (await this.lint(documentPath, source, priority, signal)).diagnostics;
  }

  private async lintText(
    { path: documentPath, text }: DocumentText,
    signal: AbortSignal,
  ): Promise<DocumentLintRecord> {
    return await this.asked(
      this.lint(
        documentPath,
        { revision: sha256Text(text), text: async () => text, shown: text },
        PROCESS_PRIORITY.explicit,
        signal,
      ),
    );
  }

  private async asked<T>(work: Promise<T>): Promise<T> {
    this.explicit.add(work);
    try {
      return await work;
    } finally {
      this.explicit.delete(work);
    }
  }

  private async results(
    requests: Array<{ path: string; revision?: string }>,
  ): Promise<DocumentLintLookup[]> {
    this.assertStore();
    await this.readRefused(requests.map(({ path: documentPath }) => documentPath));
    const lookups: DocumentLintLookup[] = [];
    for (const { path: documentPath, revision } of requests) {
      const document = this.documents.get(documentPath);
      if (document === undefined) {
        lookups.push({ current: false });
        continue;
      }
      await this.lookAt(documentPath);
      const present = document.open?.revision ?? document.saved;
      const result = this.store.get(documentPath);
      const ofText = revision === undefined || revision === present;
      lookups.push({
        ...(result === undefined ? {} : { record: recordOf(result) }),
        current: ofText && document.state === "current",
        ...(ofText && document.state === "failed"
          ? { failure: this.failureOf(documentPath, document) }
          : {}),
      });
    }
    return lookups;
  }

  private failureOf(
    documentPath: string,
    document: TrackedDocument,
  ): DocumentLintFailure | undefined {
    const readError = document.open === undefined ? document.descriptor?.readError : undefined;
    if (readError !== undefined) {
      return {
        kind: "unreadable",
        message: readError.message,
        failedAt: new Date().toISOString(),
      };
    }
    const failure = this.lastFailure(documentPath);
    return failure === undefined
      ? undefined
      : { kind: failure.kind, message: failure.message, failedAt: failure.failedAt };
  }

  private async hasCurrentFix(request: ApplyProblemFixRequest): Promise<boolean> {
    this.assertStore();
    const document = this.documents.get(request.documentPath);
    if (document?.descriptor === undefined) {
      return false;
    }
    await this.lookAt(request.documentPath);
    const result = this.store.get(request.documentPath);
    return (
      document.state === "current" &&
      result !== undefined &&
      `sha256-${result.revision}` === request.sourceHash &&
      result.diagnostics.some(
        (diagnostic) =>
          diagnostic.from === request.from &&
          diagnostic.to === request.to &&
          diagnostic.fix?.replacement === request.replacement,
      )
    );
  }

  private async planFixes(
    paths: string[] | null,
    open: DocumentText[],
    signal: AbortSignal,
  ): Promise<FixAllPlan> {
    this.assertStore();
    const texts = new Map(open.map((document) => [document.path, document.text]));
    const documentPaths =
      paths ??
      [...this.documents]
        .filter(([, document]) => document.descriptor !== undefined)
        .map(([documentPath]) => documentPath);
    const plan: FixAllPlan = {
      documents: [],
      documentsChecked: documentPaths.length,
      unlinted: [],
    };
    const task = this.deps.main.startTask(trans("Finding fixes"));
    let done = 0;
    const planOne = async (documentPath: string): Promise<void> => {
      let text = texts.get(documentPath);
      try {
        text ??= (await readDocumentFile(documentPath)).text;
      } catch (error) {
        if (!isErrnoException(error)) {
          throw error;
        }
        this.deps.main.error(
          `[Document Lint] Could not read ${documentPath}: ${error.message}`,
          error,
        );
        plan.unlinted.push(documentPath);
        return;
      }
      const record = await this.lintText({ path: documentPath, text }, signal);
      if (!record.complete) {
        plan.unlinted.push(documentPath);
        return;
      }
      const edits = fixEdits(record.diagnostics);
      if (edits.length > 0) {
        plan.documents.push({ documentPath, sourceHash: hashDocumentSource(text), edits });
      }
    };
    try {
      await Promise.all(
        documentPaths.map(async (documentPath) => {
          await planOne(documentPath);
          done += 1;
          task.update({
            info: trans("%s of %s documents", done, documentPaths.length),
            percentage: done / documentPaths.length,
          });
        }),
      );
    } catch (error) {
      task.settle(asError(error));
      throw error;
    }
    task.settle();
    plan.documents.sort((a, b) => a.documentPath.localeCompare(b.documentPath));
    plan.unlinted.sort();
    return plan;
  }

  /**
   * The TeX vocabulary of the lint context, from which the language server
   * completes the commands that `tex/unknown-command` accepts.
   */
  async texCommandVocabulary(): Promise<TexCommandVocabulary> {
    return await readTexCommandVocabulary(this.deps.flowmark, this.sharedContext());
  }

  // ----- What the language server reads --------------------------------------

  /**
   * Listens for the documents whose last lint is outdated though their text is
   * the same. Null stands for each document: the author asked again.
   */
  onOutdated(listener: (documentPaths: string[] | null) => void): void {
    this.outdatedListeners.add(listener);
  }

  private tellOutdated(documentPaths: string[] | null): void {
    for (const listener of this.outdatedListeners) {
      listener(documentPaths);
    }
  }

  /**
   * Listens for each document whose `problemsOf` changed, and with null for a
   * change of `problemState`. Returns the removal of the listener.
   */
  onProblemsChanged(listener: (documentPath: string | null) => void): () => void {
    this.problemListeners.add(listener);
    return () => {
      this.problemListeners.delete(listener);
    };
  }

  private problemsChanged(documentPath: string | null): void {
    for (const listener of this.problemListeners) {
      listener(documentPath);
    }
  }

  /**
   * Whether the lint knows the documents of the workspace, and why it does not
   * lint them; null while it does. It throws when it cannot give their results.
   */
  problemState(): { indexed: boolean; queueStopped: string | null } {
    if (this.stopped) {
      throw new Error("The application quits.");
    }
    this.assertStore();
    return { indexed: this.indexed, queueStopped: this.queueStopped() };
  }

  /**
   * The Markdown documents of the workspace, after another try to read the ones
   * that gave no text, and the open LaTeX files.
   */
  async workspaceDocuments(): Promise<string[]> {
    const listed = (): string[] =>
      [...this.documents]
        .filter(([, { descriptor }]) => descriptor !== undefined)
        .map(([documentPath]) => documentPath);
    await this.readRefused(listed());
    return [...listed(), ...this.latex.paths()];
  }

  /** What is known of a document; undefined for one that is not in the workspace. */
  problemsOf(documentPath: string): DocumentProblems | undefined {
    if (isLatexFile(documentPath)) {
      return this.latex.problemsOf(documentPath);
    }
    const document = this.documents.get(documentPath);
    if (document?.descriptor === undefined) {
      return undefined;
    }
    const failure =
      document.state === "failed" ? this.failureOf(documentPath, document) : undefined;
    return {
      result: failure?.kind === "unreadable" ? undefined : this.store.get(documentPath),
      current: document.state === "current",
      cause: failure === undefined ? null : failure.message,
    };
  }

  // ----- What stops the lint, and how it starts again ------------------------

  private queueStopped(): string | null {
    return this.flowmarkFailure === undefined ? null : this.flowmarkFailure.message;
  }

  private async identifyFlowmark(): Promise<void> {
    try {
      this.flowmark = await flowmarkInstallIdentity();
      this.flowmarkFailure = undefined;
    } catch (error) {
      // Without an identity no result can be kept; lints still run and
      // report the Flowmark failure themselves.
      this.flowmark = undefined;
      this.flowmarkFailure = asError(error);
      this.deps.main.error(
        "[Document Lint] Results are not cached: the installed Flowmark is unknown",
        error,
      );
    }
    this.problemsChanged(null);
  }

  private async flowmarkUpdated(): Promise<void> {
    this.deps.flowmark.restart();
    await this.identifyFlowmark();
    // Another Flowmark can lint what the last one could not.
    await this.forgetFailures();
    this.outdate(this.documents.keys());
    this.look();
  }

  private async retry(): Promise<void> {
    this.deps.flowmark.restart(); // An editable install can have other code by now.
    this.storeFailure = undefined;
    await this.forgetFailures();
    if (this.flowmark === undefined) {
      await this.identifyFlowmark();
    }
    this.guardStore(() => {
      this.store.writeUnwritten();
    });
    await this.readRefused([...this.documents.keys()]);
    this.outdate(this.documents.keys());
    this.tellOutdated(null);
    this.problemsChanged(null);
  }

  private async forgetFailures(): Promise<void> {
    this.failures.clear();
    this.latex.forgetFailures();
    this.guardStore(() => {
      this.store.deleteFailures();
    });
    await this.inputs.retry();
  }

  private assertStore(): void {
    if (this.storeFailure !== undefined) {
      throw this.storeFailure;
    }
  }

  private guardStore(use: () => void): void {
    if (this.closed) {
      return;
    }
    try {
      use();
    } catch (error) {
      this.storeFailed(asError(error));
    }
  }

  private storeFailed(error: Error): void {
    this.storeFailure = error;
    this.deps.main.error("[Document Lint] The lint results are out of reach", error);
    this.problemsChanged(null); // A reader that waits gets the failure.
  }
}
