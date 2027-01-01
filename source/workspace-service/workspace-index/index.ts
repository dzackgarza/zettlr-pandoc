/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceIndex
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The descriptor of each path of the open roots: which paths
 *                  the ignore rules list, what the parser found in each file,
 *                  and each change that a watcher reports.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { authoredTitle } from "@common/util/document-title";
import { examinePath, statPath } from "@common/util/examine-path";
import { hasCodeExt, LATEX_EXT } from "@common/util/file-extention-checks";
import { FileSearch, type SearchedFile } from "@common/util/file-search";
import {
  createIgnoreFilter,
  EVERY_FILE_TYPE,
  type IgnoreFilter,
  type IgnoreRuleSources,
  movePathRules,
  removePathRules,
  rulesTextOf,
  setPathIgnored,
  WORKSPACE_RULES_FILE,
} from "@common/util/ignore-rules";
import { hasErrnoCode } from "@common/util/is-errno-exception";
import matchQuery from "@common/util/match-query";
import type {
  AnyDescriptor,
  CodeFileDescriptor,
  DirDescriptor,
  DirectoryListing,
  DirectoryMetadataProblem,
  ListedFile,
  OtherFileDescriptor,
  ProjectDirDescriptor,
} from "@dts/common/fsal";
import { hasExt, hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  innermostRoot,
  isAtOrInsideRoot,
  isInsideRoot,
  relativePath,
} from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import {
  getDirNotFoundDescriptor,
  parse as parseDirectory,
  QUARTO_MANIFEST_NAME,
  quartoManifestLocation,
} from "@providers/fsal/fsal-directory";
import { writeTextFile } from "@providers/fsal/util/write-text-file";
import type { EventName } from "chokidar/handler.js";
import EventEmitter from "events";
import { promises as fs } from "fs";
import path from "path";
import { runEachStep } from "source/app/util/run-each-step";
import _ from "underscore";
import type { MainProcess, ServiceTask } from "../main-process";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import type { RequestContext, ServiceRegistry } from "../service-registry";
import { parse as parseAttachment } from "./attachment";
import { codeFileReader, parse as parseCodeFile } from "./code-file";
import DescriptorCache from "./descriptor-cache";
import { documentPreview } from "./document-preview";
import getMarkdownFileParser, { type MarkdownFileParser } from "./file-parser";
import { answerAsRead, type GrowingAnswer } from "./growing-answer";
import {
  describe,
  type IndexEvent,
  type IndexedCodeFile,
  type IndexedDescriptor,
  type IndexedMarkdownFile,
  type IndexRemoval,
} from "./indexed-file";
import type {
  FileMatches,
  FileQuery,
  FolderChildren,
  PathMatches,
  PathQuery,
} from "./ipc-contract";
import { parse as parseMarkdownFile } from "./markdown-file";
import { projectInfoOf } from "./project-info";
import {
  readDirectoryFromDisk,
  readDirectoryRecursivelyFromDisk,
  visibilityChanges,
} from "./read-directory";
import { type RootWatcher, RootWatchers, type WatchedStats } from "./root-watchers";
import { UnlistedLatex } from "./unlisted-latex";
import { generateStats } from "./workspace-statistics";

/**
 * The time in which the index collects events for one publication. A burst of
 * watcher events (a render into the workspace, a branch switch) reaches each
 * consumer as one batch.
 */
const EVENT_BATCH_MS = 50;

/** The files that no list shows and that say how their folder is listed. */
const SETTINGS_FILES: ReadonlySet<string> = new Set([WORKSPACE_RULES_FILE, QUARTO_MANIFEST_NAME]);

/** Reads the rules file of a workspace root. A root without one has no rules. */
async function readRulesFile(root: string): Promise<string> {
  try {
    return await fs.readFile(path.join(root, WORKSPACE_RULES_FILE), "utf-8");
  } catch (err: unknown) {
    if (err instanceof Error && (err as NodeJS.ErrnoException).code === "ENOENT") {
      return "";
    }
    throw err;
  }
}

/** Writes the rules file of a workspace root. A root without rules has no file. */
async function writeRulesFile(root: string, text: string): Promise<void> {
  const rulesFile = path.join(root, WORKSPACE_RULES_FILE);
  if (text === "") {
    await fs.rm(rulesFile, { force: true });
  } else {
    await writeTextFile(rulesFile, text);
  }
}

function sameIgnoreSources(a: IgnoreRuleSources, b: IgnoreRuleSources): boolean {
  return (
    a.showIgnored === b.showIgnored &&
    _.isEqual(a.fileTypes, b.fileTypes) &&
    _.isEqual(a.globalRules, b.globalRules) &&
    _.isEqual([...a.workspaceRules], [...b.workspaceRules])
  );
}

function isProjectDirectory(
  descriptor: IndexedDescriptor | undefined,
): descriptor is ProjectDirDescriptor {
  return descriptor?.type === "directory" && descriptor.settings.project !== null;
}

/** The filter of the same rules that lists the LaTeX files, and no other file. */
function latexFilterOf(sources: IgnoreRuleSources): IgnoreFilter {
  return createIgnoreFilter({
    ...sources,
    fileTypes: { ...sources.fileTypes, include: LATEX_EXT },
  });
}

/** An open root that had no list, as a walk found it, before any file is read. */
interface FoundRoot {
  rootPath: string;
  /** A missing workspace has none. */
  watcher: RootWatcher | undefined;
  /** The root and each listed path below it, in the order of the walk. */
  paths: string[];
}

export class WorkspaceIndex implements ServiceProvider {
  private readonly _cache: DescriptorCache;
  private readonly _emitter = new EventEmitter();
  /**
   * The descriptor of each listed path, as the last index or the last
   * published event has it. Its order is the order of the walk, then the
   * order in which later paths appeared.
   */
  private readonly listed = new Map<string, IndexedDescriptor>();
  /** The listed files as "Go to file" searches them, until a listed path changes. */
  private fileSearch: FileSearch | undefined;
  /**
   * The Markdown and code files that a running index found in the folders and
   * has not read yet. Only their names are known.
   */
  private readonly unreadFiles = new Set<string>();
  /**
   * The last queued walk of the open roots. It never rejects. A walk waits
   * only for the walks before it: reading the files takes many times as long.
   */
  private discovered: Promise<unknown> = Promise.resolve();
  /** The last queued index of the open roots. It never rejects. */
  private indexed: Promise<void> = Promise.resolve();
  /** The number of the queued indexes that did not end */
  private unfinishedIndexes = 0;
  private readonly rootWatchers: RootWatchers;
  private readonly watchers = new Map<string, RootWatcher>();
  /**
   * The roots that a walk for an index found, each with the watcher that
   * reports its changes. A root with another watcher was closed between.
   */
  private readonly indexedRoots = new Map<string, RootWatcher>();
  /**
   * Each workspace that is listed as missing, with the causes that its row
   * shows. A missing workspace has no children, no watcher and no rules.
   */
  private readonly deadWorkspaces = new Map<string, DirectoryMetadataProblem[]>();
  /** The files whose last read of the text failed. */
  private readonly unreadableFiles = new Set<string>();
  /**
   * The manifest of each directory that is bound to a Quarto manifest. The
   * watcher names a changed manifest, and this map gives the directories
   * that the manifest describes.
   */
  private readonly boundManifests = new Map<string, string>();
  /** The events that wait for the next publication, in the order they happened */
  private readonly pendingEvents: IndexEvent[] = [];
  /** The pending events that come from an index and not from a change of the files */
  private readonly pendingIndexEvents = new Set<IndexEvent>();
  /**
   * The directories that are read again, and whether each one can have changed
   * since its read began
   */
  private readonly directoryReads = new Map<string, boolean>();
  /** Whether a pending event is of a directory that is or was a Project */
  private projectsChanged = false;
  private readonly publishPendingEvents = _.throttle(
    () => {
      this.publishNow();
    },
    EVENT_BATCH_MS,
    { leading: false },
  );

  /**
   * The ignore rules the index lists with, and the filter made from them. Both
   * are replaced together and never changed in place.
   */
  private ignoreSources: IgnoreRuleSources = {
    globalRules: [],
    workspaceRules: new Map(),
    showIgnored: false,
    fileTypes: EVERY_FILE_TYPE,
  };
  private ignoreFilter: IgnoreFilter = createIgnoreFilter(this.ignoreSources);
  private latexFilter: IgnoreFilter = latexFilterOf(this.ignoreSources);
  private readonly unlistedLatex = new UnlistedLatex(
    async (absPath) => await this.readUnlistedLatex(absPath),
  );
  /** The last queued change of the ignore rules. Changes run one after the other. */
  private ignoreUpdate: Promise<void> = Promise.resolve();

  /**
   * @param  {boolean}  clearCache  Whether the stored descriptors are of
   *                                another version of the application
   * @param  {string}   watcherThread  The program of the thread of the watchers
   */
  constructor(
    private readonly _logger: MainProcess,
    private readonly _config: ServiceConfig,
    private readonly _registry: ServiceRegistry,
    userDataDirectory: string,
    private readonly clearCache: boolean,
    watcherThread: string,
  ) {
    this.rootWatchers = new RootWatchers(watcherThread, this._logger);
    this._cache = new DescriptorCache(this._logger, userDataDirectory);

    _registry.handle("workspace-index", {
      "list-directory": async ({ payload }) => await this.readDirectoryRecursively(payload),
      "read-directory": async ({ payload }) => (await this.readDirectory(payload)).map(describe),
      "read-folders": async ({ payload }) => {
        await this.whenIndexed();
        return this.readFolders(payload);
      },
      "get-descriptor": async ({ payload }) => describe(await this.getDescriptorFor(payload)),
      "get-document-preview": async ({ payload }) => await documentPreview(payload),
      "find-descriptor": async ({ payload }) => {
        const found = await this.findDescriptor(payload);
        return found === null ? null : describe(found);
      },
      "get-projects": async () => {
        await this.whenIndexed();
        return [...this.listed.values()].filter(isProjectDirectory);
      },
      "find-paths": async ({ payload }, context) => await this.searchPaths(payload, context),
      "find-files": async ({ payload }, context) => {
        // The walk of the folders gives every name. Before its end the best
        // match need not be among those that are known.
        await this.discovered;
        context.signal.throwIfAborted();
        return await answerAsRead(this, this.fileAnswer(payload), context);
      },
      "list-files": async ({ payload: { inside } }) => {
        await this.whenIndexed();
        return this.listFiles(inside);
      },
      "filter-listed-files": async ({ payload }) => {
        await this.whenIndexed();
        return payload.filter((absPath) => this.listed.get(absPath)?.type === "file");
      },
      "get-project-info": async ({ payload }) => {
        await this.whenIndexed();
        return projectInfoOf(payload, (absPath) => this.listed.get(absPath));
      },
      "get-statistics": async () => {
        await this.whenIndexed();
        return generateStats([...this.listed.values()]);
      },
      "load-missing-workspace": async ({ payload }) => {
        await this.loadMissingWorkspace(payload);
      },
      "file-written": ({ payload }) => {
        this._cache.del(payload);
      },
      "files-changed": async ({ payload }) => {
        // A running index lists the files as it found them.
        await this.whenIndexed();
        await Promise.all(payload.map((filePath) => this.publishChange(filePath)));
        this.publishNow();
      },
      "directory-changed": ({ payload }) => {
        this.publishDirectory(payload);
      },
      "path-moved": async ({ payload: { from, to } }) => {
        await this.editRulesFiles(({ workspaceRules }) => movePathRules(workspaceRules, from, to));
        this.publishRemoval(from);
        await this.publishArrival(to);
      },
      "path-removed": async ({ payload }) => {
        await this.editRulesFiles(({ workspaceRules }) => removePathRules(workspaceRules, payload));
        this.publishRemoval(payload);
      },
      "get-ignore-rules": () => this.ignoreSources,
      "set-workspace-ignore-rules": async ({ payload: { root, text } }) => {
        await this.editRulesFiles(() => new Map([[root, text]]));
      },
      "set-path-ignored": async ({ payload }) => {
        await this.setPathIgnored(payload.path, payload.isDirectory, payload.ignored);
      },
    });
  }

  /**
   * Reads the ignore rules and watches the open roots. The files are indexed
   * after it: a request for one path does not wait for the others.
   */
  async boot(): Promise<void> {
    if (this.clearCache) {
      this._logger.info("[Workspace index] Clearing the stored descriptors ...");
      this._cache.clearCache();
    }

    const synchronized = this.syncRoots().then(async () => {
      this.useIgnoreSources(await this.readIgnoreSources());
      return true;
    });
    this.reindex(
      synchronized.catch(() => false), // The boot fails with the cause.
    );
    await synchronized;

    this._config.on("update", (which?: string) => {
      if (
        which === "openPaths" ||
        which === "fileManager.ignoreRules" ||
        which === "fileManager.showIgnored" ||
        which === "attachmentExtensions" ||
        which?.startsWith("fileManager.filters") === true ||
        which?.startsWith("files.") === true
      ) {
        this.refreshIgnoreRules();
      }

      if (which === "openPaths") {
        this.reindex(
          this.syncRoots().then(
            () => true,
            (err: Error) => {
              this._logger.error(
                `[Workspace index] Could not synchronize paths: ${err.message}`,
                err,
              );
              return false;
            },
          ),
        );
      }

      if (which === "zkn.idRE" || which === "zkn.linkFormat") {
        this.indexedRoots.clear(); // The parser reads the files another way.
        this.reindex();
      }
    });
  }

  /**
   * Listens for the events of the index, for a provider of this process. Such
   * a provider gets an event for each path that an index lists for the first
   * time, lists as another file, or no longer lists. A window reads what it
   * shows again at `workspace-indexed`.
   */
  onEvents(listener: (events: IndexEvent[]) => void): void {
    this._emitter.on("fsal-events", listener);
  }

  /** Listens for the end of each index, after its events. */
  onIndexed(listener: () => void): void {
    this._emitter.on("workspace-indexed", listener);
  }

  /** Waits for the end of the last queued index, after which each open path is listed. */
  async whenIndexed(): Promise<void> {
    await this.indexed;
  }

  /** Whether files of the open paths are still being read: what is not found yet can be in one. */
  isReading(): boolean {
    return this.unfinishedIndexes > 0;
  }

  /**
   * Calls `listener` with the events of each batch until each open path is
   * read. It rejects when `signal` aborts.
   */
  async whileReading(
    listener: (events: readonly IndexEvent[]) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const stop = (): void => {
      this._emitter.off("fsal-events", listener);
    };
    this.onEvents(listener);
    signal.addEventListener("abort", stop, { once: true });
    while (this.isReading() && !signal.aborted) {
      await this.whenIndexed(); // Another index can be queued meanwhile.
    }
    stop();
    signal.removeEventListener("abort", stop);
    signal.throwIfAborted();
  }

  /** The descriptors of the listed paths, as far as they are indexed. */
  listedDescriptors(): Iterable<IndexedDescriptor> {
    return this.listed.values();
  }

  /** The descriptor of a path, if it is listed. */
  listedDescriptor(absPath: string): IndexedDescriptor | undefined {
    return this.listed.get(absPath);
  }

  /**
   * Listens for the paths of LaTeX files that the file type settings keep out
   * of the lists (`UnlistedLatex`), when one appeared, changed or went.
   */
  onUnlistedLatex(listener: (paths: string[]) => void): void {
    this.unlistedLatex.onChange(listener);
  }

  /** Such a LaTeX file, with its labels and its references. */
  unlistedLatexFile(absPath: string): IndexedCodeFile | undefined {
    return this.unlistedLatex.get(absPath);
  }

  /**
   * Records an event, and adds it to the next batch that the index publishes
   * to the providers of this process. The main process and every window get
   * the names of what the batch changed.
   *
   * @param   {IndexEvent}  payload  The event
   */
  private publishEvent(payload: IndexEvent): void {
    const known = this.listed.get("path" in payload ? payload.path : payload.descriptor.path);
    if (
      isProjectDirectory(known) ||
      ("descriptor" in payload && isProjectDirectory(payload.descriptor))
    ) {
      this.projectsChanged = true;
    }
    this.fileSearch = undefined;
    this.unreadFiles.delete("path" in payload ? payload.path : payload.descriptor.path);
    if ("path" in payload) {
      this.listed.delete(payload.path);
    } else {
      this.listed.set(payload.descriptor.path, payload.descriptor);
    }
    this.pendingEvents.push(payload);
    this.publishPendingEvents();
  }

  /** Adds an event of an index, which the providers of this process get. */
  private publishIndexEvent(payload: IndexEvent): void {
    this.pendingIndexEvents.add(payload);
    this.publishEvent(payload);
  }

  /** Takes the files among the paths that the walk of a running index found. */
  private receiveFoundFiles(paths: readonly string[]): void {
    for (const absPath of paths) {
      if ((hasMarkdownExt(absPath) || hasCodeExt(absPath)) && !this.listed.has(absPath)) {
        this.unreadFiles.add(absPath);
      }
    }
    this.fileSearch = undefined;
  }

  /** Forgets the files at or below a path that is gone or closed. */
  private forgetUnreadFiles(goneOrClosed: string): void {
    for (const absPath of this.unreadFiles) {
      if (isAtOrInsideRoot(absPath, goneOrClosed)) {
        this.unreadFiles.delete(absPath);
        this.fileSearch = undefined;
      }
    }
  }

  private publishNow(): void {
    const events = this.pendingEvents.splice(0);
    if (events.length === 0) {
      return;
    }
    this._emitter.emit("fsal-events", events);
    const changes = events.filter((event) => !this.pendingIndexEvents.has(event));
    this.pendingIndexEvents.clear();
    if (this.projectsChanged) {
      this.projectsChanged = false;
      this._registry.broadcast("projects-changed");
    }

    const folders = new Set<string>();
    const added = new Set<string>();
    const removed = new Set<string>();
    for (const event of changes) {
      if ("path" in event) {
        added.delete(event.path);
        removed.add(event.path);
        folders.add(path.dirname(event.path));
      } else {
        const { path: absPath, dir } = event.descriptor;
        removed.delete(absPath);
        if (event.event !== "change") {
          added.add(absPath);
        }
        folders.add(dir);
      }
    }
    if (added.size > 0 || removed.size > 0) {
      this._registry.broadcast("listing-changed", { added: [...added], removed: [...removed] });
    }
    const changedFolders = [...folders].filter((folder) => !removed.has(folder));
    if (changedFolders.length > 0) {
      this._registry.broadcast("folders-changed", changedFolders);
    }
  }

  /** The descriptor of a path, or null when the path is not on disk. */
  private async findDescriptor(absPath: string): Promise<IndexedDescriptor | null> {
    if (!this.deadWorkspaces.has(absPath)) {
      const examination = examinePath(absPath, true);
      if (examination.examined && examination.stats === undefined) {
        return null;
      }
    }
    return await this.getDescriptorFor(absPath);
  }

  /** The listed children of a directory and of each directory below it. */
  private readFolders(directoryPath: string): FolderChildren[] {
    const folders = new Map<string, AnyDescriptor[]>();
    for (const descriptor of this.listed.values()) {
      if (!isInsideRoot(descriptor.path, directoryPath)) {
        continue;
      }
      const siblings = folders.get(descriptor.dir);
      if (siblings === undefined) {
        folders.set(descriptor.dir, [describe(descriptor)]);
      } else {
        siblings.push(describe(descriptor));
      }
    }
    return [...folders].map(([folder, children]) => ({ folder, children }));
  }

  /** Finds the listed paths that match a query, and sends those of a running index as it finds them. */
  private async searchPaths(
    query: PathQuery,
    { signal, sendProgress }: RequestContext<PathMatches>,
  ): Promise<PathMatches> {
    if (this.isReading()) {
      sendProgress(this.matchesAmong(this.listed.values(), query));
      await this.whileReading((events) => {
        const found = this.matchesAmong(
          events.flatMap((event) => ("descriptor" in event ? [event.descriptor] : [])),
          query,
        );
        if (found.matches.length > 0) {
          sendProgress(found);
        }
      }, signal);
    }
    return this.matchesAmong(this.listed.values(), query);
  }

  /** Those of some listed paths that match a query, and the folders on the way to them. */
  private matchesAmong(
    candidates: Iterable<IndexedDescriptor>,
    { query, filesOnly }: PathQuery,
  ): PathMatches {
    const matchesQuery = matchQuery(query, ({ path: absPath, dir }) => {
      const root = innermostRoot(absPath, this.ignoreSources.workspaceRules.keys());
      return root === undefined ? "" : dir.slice(root.length);
    });
    const matches: string[] = [];
    const descriptors = new Map<string, IndexedDescriptor>();
    for (const descriptor of candidates) {
      if ((filesOnly && descriptor.type === "directory") || !matchesQuery(descriptor)) {
        continue;
      }
      matches.push(descriptor.path);
      descriptors.set(descriptor.path, descriptor);
      let folder = this.listed.get(descriptor.dir);
      while (folder !== undefined && !descriptors.has(folder.path)) {
        descriptors.set(folder.path, folder);
        folder = this.listed.get(folder.dir);
      }
    }
    return { matches, descriptors: [...descriptors.values()].map(describe) };
  }

  /**
   * The Markdown and code files that a query of "Go to file" matches. A file
   * that is not read yet is found by its name and its path, and by its title
   * once it is read.
   */
  private fileAnswer(query: FileQuery): GrowingAnswer<FileMatches> {
    let matching = new Set<string>();
    return {
      whole: () => {
        this.fileSearch ??= new FileSearch(
          this.searchedFiles([...this.listed.keys(), ...this.unreadFiles]),
        );
        const found = this.fileSearch.find(query);
        matching = new Set(found.matching.map((file) => file.path));
        return { files: found.files, total: matching.size };
      },
      // A file comes before another whatever the others are, so the best files
      // are among the best so far and these. Most files have a name that said
      // already what their title says, and change nothing.
      extended: (answer, paths) => {
        const known = new Map(answer.files.map((file) => [file.path, file]));
        for (const absPath of paths) {
          known.delete(absPath);
          matching.delete(absPath);
        }
        const read = new Map(this.searchedFiles(paths).map((file) => [file.path, file]));
        for (const file of new FileSearch([...read.values()]).find(query).matching) {
          known.set(file.path, file);
          matching.add(file.path);
        }
        // Without a typed word the files keep the order that they have.
        const inOrder = answer.files.flatMap(({ path: absPath }) => {
          const file = known.get(absPath);
          known.delete(absPath);
          return file === undefined ? [] : [file];
        });
        const { files } = new FileSearch([...inOrder, ...known.values()]).find(query);
        const next = { files, total: matching.size };
        return _.isEqual(next, answer) ? undefined : next;
      },
    };
  }

  /** The Markdown and code files among some paths of the index, as "Go to file" searches them. */
  private searchedFiles(paths: Iterable<string>): SearchedFile[] {
    const roots = this._config.get().app.openWorkspaces;
    const files: SearchedFile[] = [];
    for (const absPath of paths) {
      const known = this.listed.get(absPath);
      if (
        known === undefined
          ? !this.unreadFiles.has(absPath)
          : known.type !== "file" && known.type !== "code"
      ) {
        continue;
      }
      const root = innermostRoot(absPath, roots);
      files.push({
        path: absPath,
        name: path.basename(absPath),
        shownPath: root === undefined ? absPath : relativePath(root, absPath),
        title: known?.type === "file" ? (authoredTitle(known) ?? "") : "",
      });
    }
    return files;
  }

  /** The Markdown and code files among the listed paths, or those of one directory. */
  private listFiles(inside: string | undefined): ListedFile[] {
    const files: ListedFile[] = [];
    for (const descriptor of this.listed.values()) {
      if (descriptor.type !== "file" && descriptor.type !== "code") {
        continue;
      }
      if (inside !== undefined && !isAtOrInsideRoot(descriptor.path, inside)) {
        continue;
      }
      const { path: filePath, dir, name, ext } = descriptor;
      if (descriptor.type === "code") {
        files.push({ type: "code", path: filePath, dir, name, ext });
      } else {
        const { yamlTitle, firstHeading, firstSentence } = descriptor;
        files.push({
          type: "file",
          path: filePath,
          dir,
          name,
          ext,
          yamlTitle,
          firstHeading,
          firstSentence,
        });
      }
    }
    return files;
  }

  /**
   * Takes a path that the application moved or removed, and each path below
   * it, out of the index. The answer to the application comes after it, so
   * what the application asks next is of the files as they are now. The
   * watcher reports the same removal later.
   */
  private publishRemoval(removedPath: string): void {
    this.forgetUnreadFiles(removedPath);
    for (const descriptor of [...this.listed.values()]) {
      if (!isAtOrInsideRoot(descriptor.path, removedPath)) {
        continue;
      }
      this._cache.del(descriptor.path);
      this.unreadableFiles.delete(descriptor.path);
      this.boundManifests.delete(descriptor.path);
      this.publishEvent({
        event: descriptor.type === "directory" ? "unlinkDir" : "unlink",
        path: descriptor.path,
      });
    }
  }

  /**
   * Adds a path that the application moved here, and each path below it, to
   * the index. A path outside the open roots is not listed: when it becomes
   * a root, the index of the new roots lists it.
   */
  private async publishArrival(newPath: string): Promise<void> {
    const root = innermostRoot(newPath, this.ignoreSources.workspaceRules.keys());
    const isDirectory = this.isDir(newPath);
    if (root === undefined || !this.isListed(newPath, isDirectory)) {
      return;
    }
    const paths = isDirectory ? (await this.readDirectoryRecursively(newPath)).paths : [newPath];
    for (const absPath of paths) {
      try {
        const descriptor = await this.getDescriptorFor(absPath, false);
        this.publishEvent({
          event: descriptor.type === "directory" ? "addDir" : "add",
          descriptor,
        });
      } catch (cause: unknown) {
        this._logger.error(`[Workspace index] Could not index the moved path ${absPath}`, cause);
      }
    }
  }

  /** Reads a file again and publishes its change. A file that no open root lists has none. */
  private async publishChange(filePath: string): Promise<void> {
    this._cache.del(filePath);
    if (this.isListed(filePath, false)) {
      this.publishEvent({
        event: "change",
        descriptor: await this.getDescriptorFor(filePath, false),
      });
    } else if (this.isUnlistedLatex(filePath)) {
      await this.unlistedLatex.follow([filePath]);
    }
  }

  /**
   * Convenience function for emitting chokidar-related events from the watcher.
   *
   * @param   {EventName}  event    The event name
   * @param   {string}     absPath  The absolute path for this event
   */
  private emitChokidarEvent(event: EventName, absPath: string, stats?: WatchedStats): void {
    if (event === "all" || event === "raw") {
      return this._logger.error(
        '[Workspace index] Cannot emit events "all" or "raw" -- wrong chokidar setup!',
      );
    }

    if (event === "ready") {
      return this._logger.verbose("[Workspace index] Ignoring ready event.");
    }

    if (event === "error") {
      return this._logger.error(
        `[Workspace index] Chokidar reported an error for path "${absPath}"`,
      );
    }

    if (stats?.isSymbolicLink === true) {
      return this._logger.error(
        `[Workspace index] Ignoring event "${event}" for path "${absPath}" because it is a symbolic link.`,
      );
    }

    // Regardless of the event, it will invalidate that particular cache entry.
    this._cache.del(absPath);

    if (
      path.basename(absPath) === WORKSPACE_RULES_FILE &&
      this.ignoreSources.workspaceRules.has(path.dirname(absPath))
    ) {
      this.refreshIgnoreRules();
    }

    if (event === "add" || event === "change" || event === "unlink") {
      this.publishManifestOwners(absPath);
    }
    if (event === "unlinkDir") {
      this.boundManifests.delete(absPath);
    }

    if (this.isUnlistedLatex(absPath)) {
      void this.unlistedLatex.follow([absPath]);
      return;
    }

    // A path that the ignore rules hide is not listed, so its events stay
    // here. The other event names say whether the path is a directory; a
    // `change` names a file or a directory (the watchdog reports a change of
    // `.ztr-directory` as a change of its folder), so it stays here only
    // when it is hidden as both, and its descriptor decides below.
    const listed =
      event === "change"
        ? this.isListed(absPath, false) || this.isListed(absPath, true)
        : this.isListed(absPath, event === "addDir" || event === "unlinkDir");
    if (!listed) {
      return;
    }

    // The watcher reports a folder whose content the filesystem refuses as
    // removed. The folder is still there: its descriptor names the cause.
    if ((event === "unlinkDir" || event === "change") && this.isStillDirectory(absPath)) {
      this.publishDirectory(absPath);
      return;
    }

    // In unlink-events, there won't be a descriptor.
    if (event === "unlink" || event === "unlinkDir") {
      this.unreadableFiles.delete(absPath);
      this.publishEvent({ event, path: absPath });
      return;
    }

    // But in any other case (change & add), we should be able to get one.
    this.getDescriptorFor(absPath, false)
      .then((descriptor) => {
        // A `change` can name a directory, and the rules can change while the
        // descriptor loads, so the descriptor decides.
        if (this.isListed(descriptor.path, descriptor.type === "directory")) {
          this.publishEvent({ event, descriptor });
        }
      })
      .catch(async (err: Error) => {
        // A rename or a removal can take a file away before its `add` or
        // `change` is handled, as the temporary file of an atomic write
        // shows. Such a file has no descriptor, and its `unlink` event
        // reports the removal. Any other failure is an error.
        const gone = await fs.lstat(absPath).then(
          () => false,
          (statError: Error) => hasErrnoCode(statError, "ENOENT", "ENOTDIR"),
        );
        if (gone) {
          this._logger.verbose(
            `[Workspace index] No event ${event} for path "${absPath}": the path is gone.`,
          );
          return;
        }
        this._logger.error(
          `[Workspace index] Could not emit event ${event} for path "${absPath}": ${err.message}`,
          err,
        );
      });
  }

  /**
   * Publishes a change of each listed directory that the Quarto manifest at
   * a path describes: the directory that holds the manifest, and each
   * directory that is bound to it. The Project and the manifest problem of a
   * directory are read from its manifest, and the watcher reports a manifest
   * edit as a change of the manifest file only.
   */
  private publishManifestOwners(absPath: string): void {
    const owners = new Set(
      [...this.boundManifests]
        .filter(([, manifest]) => manifest === absPath)
        .map(([directory]) => directory),
    );
    if (path.basename(absPath) === QUARTO_MANIFEST_NAME) {
      owners.add(path.dirname(absPath));
    }

    for (const directory of owners) {
      this.publishDirectory(directory);
    }
  }

  /**
   * Publishes a listed directory again after a change of a file that describes
   * it. One read of a directory runs at a time and a change during it causes
   * another one, so the last descriptor that is published is of the files as
   * they are now.
   */
  private publishDirectory(directory: string): void {
    if (this.directoryReads.has(directory)) {
      this.directoryReads.set(directory, true);
      return;
    }
    if (!this.isListed(directory, true)) {
      return;
    }
    // A directory that went away with its manifest has its own event.
    if (!this.isDir(directory)) {
      return;
    }
    this.directoryReads.set(directory, false);
    this.getAnyDirectoryDescriptor(directory)
      .finally(() => {
        const isOutdated = this.directoryReads.get(directory) === true;
        this.directoryReads.delete(directory);
        if (isOutdated) {
          this.publishDirectory(directory);
        }
      })
      .then((descriptor) => {
        this.publishEvent({ event: "change", descriptor });
      })
      .catch((err: Error) => {
        this._logger.error(
          `[Workspace index] Could not read "${directory}" again after a change of its settings: ${err.message}`,
          err,
        );
      });
  }

  /** Records which manifest a directory is bound to. */
  private rememberBoundManifest(directory: DirDescriptor): void {
    if (directory.settings.quartoManifest === null) {
      this.boundManifests.delete(directory.path);
    } else {
      this.boundManifests.set(directory.path, quartoManifestLocation(directory));
    }
  }

  /**
   * Whether the app lists a path: an open workspace root is listed, and any
   * other path is listed unless the ignore rules hide it.
   */
  private isListed(absPath: string, isDirectory: boolean): boolean {
    return (
      this.ignoreSources.workspaceRules.has(absPath) ||
      !this.ignoreFilter.hides(absPath, isDirectory)
    );
  }

  private useIgnoreSources(sources: IgnoreRuleSources): void {
    this.ignoreSources = sources;
    this.ignoreFilter = createIgnoreFilter(sources);
    this.latexFilter = latexFilterOf(sources);
  }

  /** Whether a path is a LaTeX file that only the file type settings hide. */
  private isUnlistedLatex(absPath: string): boolean {
    return (
      hasExt(absPath, LATEX_EXT) &&
      !this.isListed(absPath, false) &&
      !this.latexFilter.hides(absPath, false)
    );
  }

  private async readUnlistedLatex(absPath: string): Promise<IndexedCodeFile | undefined> {
    if (!this.isUnlistedLatex(absPath)) {
      return undefined;
    }
    const file = await parseCodeFile(absPath, this._cache).catch((cause: Error) => cause);
    if (!(file instanceof Error)) {
      return this.noteReadResult(file);
    }
    const examination = examinePath(absPath, true);
    if (!examination.examined || examination.stats !== undefined) {
      this._logger.error(`[Workspace index] Could not read ${absPath}`, file);
    }
    return undefined;
  }

  /** Forgets the LaTeX files of each workspace that is closed or missing. */
  private forgetUnlistedLatex(): void {
    this.unlistedLatex.keepBelow(
      this._config.get().app.openWorkspaces.filter((root) => !this.deadWorkspaces.has(root)),
    );
  }

  /** Reads the LaTeX files below a workspace root that the lists leave out. */
  private async followUnlistedLatex(root: string): Promise<void> {
    const { paths } = await readDirectoryRecursivelyFromDisk(root, this.latexFilter, this._logger);
    await this.unlistedLatex.followRoot(
      root,
      paths.filter((absPath) => this.isUnlistedLatex(absPath)),
    );
  }

  /**
   * Reads the ignore rules from their sources: the configuration and the rules
   * file of each open workspace. A workspace whose rules file cannot be read
   * is listed as missing (`loseWorkspace`), so the other workspaces keep
   * their rules.
   */
  private async readIgnoreSources(): Promise<IgnoreRuleSources> {
    const {
      app: { openWorkspaces },
      fileManager,
      files,
      attachmentExtensions,
    } = this._config.get();
    const workspaceRules = new Map<string, string>();
    for (const root of openWorkspaces) {
      if (this.deadWorkspaces.has(root)) {
        workspaceRules.set(root, "");
        continue;
      }
      const rules = await readRulesFile(root).catch((cause: Error) => cause);
      if (rules instanceof Error) {
        await this.loseWorkspace(root, {
          source: "rules",
          path: path.join(root, WORKSPACE_RULES_FILE),
          message: rules.message,
        });
        workspaceRules.set(root, "");
        continue;
      }
      workspaceRules.set(root, rules);
    }
    return {
      globalRules: [...fileManager.ignoreRules],
      workspaceRules,
      showIgnored: fileManager.showIgnored,
      fileTypes: {
        include: [...fileManager.filters.include],
        images: files.images.showInFilemanager,
        pdf: files.pdf.showInFilemanager,
        msoffice: files.msoffice.showInFilemanager,
        openOffice: files.openOffice.showInFilemanager,
        dataFiles: files.dataFiles.showInFilemanager,
        dotFiles: files.dotFiles.showInFilemanager,
        attachmentExtensions: [...attachmentExtensions],
      },
    };
  }

  /**
   * Runs a change of the ignore rules after the changes queued before it. A
   * change reads the rules, so two at once could apply the older reading last.
   */
  private async queueIgnoreUpdate(update: () => Promise<void>): Promise<void> {
    const run = async (): Promise<void> => {
      await update();
    };
    this.ignoreUpdate = this.ignoreUpdate.then(run, run);
    await this.ignoreUpdate;
  }

  /**
   * Reads the ignore rules again after one of their sources changed.
   */
  private refreshIgnoreRules(): void {
    this.queueIgnoreUpdate(async () => {
      await this.applyIgnoreSources(await this.readIgnoreSources());
    }).catch((err) =>
      this._logger.error(
        `[Workspace index] Could not read the ignore rules: ${String(err.message)}`,
        err,
      ),
    );
  }

  /**
   * Makes the given rules the current ones, sends them to the windows, and
   * publishes what they change as ordinary events: an `unlink` for each path
   * the rules now hide, an `add` for each path they now show. No consumer has
   * to know that a rule, not the disk, changed.
   */
  private async applyIgnoreSources(sources: IgnoreRuleSources): Promise<void> {
    if (sameIgnoreSources(this.ignoreSources, sources)) {
      return;
    }

    const before = this.ignoreFilter;
    this.useIgnoreSources(sources);
    this._registry.broadcast("fsal-ignore-rules", sources);

    const roots = new Set(sources.workspaceRules.keys());
    for (const root of roots) {
      if (this.deadWorkspaces.has(root)) {
        continue;
      }

      for (const change of await visibilityChanges(
        root,
        roots,
        before,
        this.ignoreFilter,
        this._logger,
      )) {
        if (!change.visible) {
          this.publishEvent({
            event: change.isDirectory ? "unlinkDir" : "unlink",
            path: change.path,
          });
          continue;
        }

        try {
          const descriptor = await this.getDescriptorFor(change.path);
          this.publishEvent({
            event: change.isDirectory ? "addDir" : "add",
            descriptor,
          });
        } catch (err: unknown) {
          this._logger.error(
            `[Workspace index] Could not list ${change.path} after an ignore rule change`,
            err,
          );
        }
      }
      await this.followUnlistedLatex(root);
    }
  }

  /**
   * Changes rules files and applies the result. `edit` receives the text of
   * the rules file of each open workspace and returns the new text of each
   * file that changes.
   */
  private async editRulesFiles(
    edit: (sources: IgnoreRuleSources) => Map<string, string>,
  ): Promise<void> {
    await this.queueIgnoreUpdate(async () => {
      const sources = await this.readIgnoreSources();
      for (const [root, text] of edit(sources)) {
        if (!sources.workspaceRules.has(root)) {
          throw new Error(
            `[Workspace index] Cannot write ignore rules for ${root}: Not an open workspace`,
          );
        }
        // The text of a rules file that cannot be read is not known, and a
        // write would replace it.
        if (this.deadWorkspaces.has(root)) {
          throw new Error(
            trans(
              'The file filters of the workspace "%s" cannot be changed while it is missing.',
              root,
            ),
          );
        }
        await writeRulesFile(root, text);
      }
      await this.applyIgnoreSources(await this.readIgnoreSources());
    });
  }

  /**
   * Hides one path of a workspace, or shows it again, with a rule in the rules
   * file of the workspace that contains it.
   *
   * @param  {string}   absPath      The file or folder
   * @param  {boolean}  isDirectory  Whether it is a folder
   * @param  {boolean}  ignored      True to hide it, false to show it again
   */
  private async setPathIgnored(
    absPath: string,
    isDirectory: boolean,
    ignored: boolean,
  ): Promise<void> {
    await this.editRulesFiles(({ globalRules, workspaceRules }) => {
      const root = innermostRoot(absPath, workspaceRules.keys());
      if (root === undefined) {
        throw new Error(
          `[Workspace index] Cannot change the ignore rules for ${absPath}: Not inside an open workspace`,
        );
      }
      const text = rulesTextOf(workspaceRules, root);
      return new Map([
        [root, setPathIgnored(text, globalRules, root, absPath, isDirectory, ignored)],
      ]);
    });
  }

  /**
   * Synchronizes the loaded roots with the configuration's openPaths property.
   * This ensures that every path is always watched and events are properly
   * emitted.
   */
  private async syncRoots(): Promise<void> {
    let { openFiles, openWorkspaces } = this._config.get().app;

    // An open file can go missing between two sessions. Removing missing
    // files here prevents errors on boot. Unlike workspaces, the files are
    // removed. (Workspaces can be marked as "dead" so that users don't
    // lose them.) A file that the filesystem cannot examine stays in the
    // configuration, as the config check keeps it, and is not loaded.
    const workingOpenFiles: string[] = [];
    const unexaminedFiles = new Set<string>();
    for (const file of openFiles) {
      const examination = examinePath(file, true);
      if (!examination.examined) {
        this._logger.error(
          `[Workspace index] Not loading the open file ${file}: ${examination.error.message}`,
          examination.error,
        );
        unexaminedFiles.add(file);
        workingOpenFiles.push(file);
      } else if (examination.stats?.isFile() === true) {
        workingOpenFiles.push(file);
      }
    }

    if (workingOpenFiles.length < openFiles.length) {
      const deadCount = openFiles.length - workingOpenFiles.length;
      const deadFiles = [...new Set(openFiles).difference(new Set(workingOpenFiles))];
      this._logger.warning(
        `[Workspace index] Discovered ${deadCount} dead standalone files while synchronizing root paths: ${deadFiles.join(", ")}`,
      );
      this._logger.openFilesGone(deadFiles);
      openFiles = workingOpenFiles;
    }

    const allRoots = openFiles.concat(openWorkspaces);

    // A workspace that is missing stays missing until the author asks for it
    // (`loadMissingWorkspace`), which tells the windows.
    for (const rootPath of allRoots) {
      if (
        this.watchers.has(rootPath) ||
        this.deadWorkspaces.has(rootPath) ||
        unexaminedFiles.has(rootPath)
      ) {
        continue;
      }

      try {
        const descriptor = await this.getDescriptorFor(rootPath, false);
        if (descriptor.type === "directory" && descriptor.dirNotFoundFlag === true) {
          const examination = examinePath(rootPath, true);
          const problems: DirectoryMetadataProblem[] = examination.examined
            ? []
            : [{ source: "directory", path: rootPath, message: examination.error.message }];
          this.markMissing(rootPath, problems);
          continue;
        }
        if (descriptor.type === "directory") {
          // Without its rules the application does not know which paths of
          // the workspace the author hid, so it lists none of them.
          const rulesFile = path.join(rootPath, WORKSPACE_RULES_FILE);
          const rules = await readRulesFile(rootPath).catch((cause: Error) => cause);
          if (rules instanceof Error) {
            this.markMissing(rootPath, [
              { source: "rules", path: rulesFile, message: rules.message },
            ]);
            continue;
          }
        }
        this.watchRoot(rootPath);
      } catch (err: unknown) {
        this._logger.error(`Could not load root ${rootPath}.`, err);
        this.markMissing(rootPath, [
          {
            source: "directory",
            path: rootPath,
            message: err instanceof Error ? err.message : String(err),
          },
        ]);
      }
    }

    for (const rootPath of this.deadWorkspaces.keys()) {
      if (!allRoots.includes(rootPath)) {
        this.deadWorkspaces.delete(rootPath);
      }
    }

    // Before finishing up, unwatch all roots that are no longer part of the
    // config
    for (const [rootPath, watcher] of this.watchers) {
      if (!allRoots.includes(rootPath)) {
        this.watchers.delete(rootPath);
        await watcher.shutdown();
        this.forgetUnreadFiles(rootPath);
      }
    }
  }

  /** Lists a workspace as missing, with the causes that its row shows. */
  private markMissing(rootPath: string, problems: DirectoryMetadataProblem[]): void {
    this._logger.error(
      `[Workspace index] The workspace ${rootPath} is listed as missing: ${problems.map((problem) => `${problem.path}: ${problem.message}`).join("; ")}`,
    );
    this.deadWorkspaces.set(rootPath, problems);
  }

  /**
   * Lists a loaded workspace as missing: each window removes its paths and
   * shows its root with the cause.
   */
  private async loseWorkspace(rootPath: string, problem: DirectoryMetadataProblem): Promise<void> {
    const listed = (await this.readDirectoryRecursively(rootPath)).paths.filter(
      (listedPath) => listedPath !== rootPath,
    );
    const removals: IndexRemoval[] = [];
    for (const listedPath of listed.reverse()) {
      const descriptor = await this.getDescriptorFor(listedPath);
      removals.push({
        event: descriptor.type === "directory" ? "unlinkDir" : "unlink",
        path: listedPath,
      });
    }

    const watcher = this.watchers.get(rootPath);
    this.watchers.delete(rootPath);
    await watcher?.shutdown();
    this.markMissing(rootPath, [problem]);
    this.forgetUnlistedLatex();
    for (const removal of removals) {
      this.publishEvent(removal);
    }
    this.publishEvent({
      event: "change",
      descriptor: this.missingWorkspaceDescriptor(rootPath, [problem]),
    });
  }

  /**
   * Compares a path that the first scan of a watcher found with the list. The
   * scan finds each path of the root, and it starts when the walk of the index
   * has them, because both read the same folders and the walk alone is many
   * times as fast. A file that another program adds or writes behind the
   * walk and before the scan is in the scan alone, and the watcher reports
   * each later change, so the list misses none.
   */
  private async receiveFoundPath(
    event: "add" | "addDir",
    absPath: string,
    stats?: WatchedStats,
  ): Promise<void> {
    if (stats?.isSymbolicLink === true) {
      return; // The index follows none.
    }
    // A walk that runs has not listed all of its paths.
    await this.indexed;
    const isDirectory = event === "addDir";
    const known = this.listed.get(absPath) ?? this.unlistedLatex.get(absPath);
    const isKnown =
      known === undefined
        ? !this.isListed(absPath, isDirectory) &&
          !this.isUnlistedLatex(absPath) &&
          !SETTINGS_FILES.has(path.basename(absPath))
        : isDirectory
          ? known.type === "directory"
          : known.type !== "directory" && known.modtime === stats?.mtimeMs;
    if (!isKnown) {
      this.emitChokidarEvent(event, absPath, stats);
    }
  }

  /**
   * Drops the listed paths of a root that went before the first scan of its
   * watcher reached them: no event names them.
   */
  private async dropVanishedPaths(rootPath: string, found: ReadonlySet<string>): Promise<void> {
    await this.indexed;
    for (const { path: absPath, type } of [...this.listed.values()]) {
      if (found.has(absPath) || !isInsideRoot(absPath, rootPath)) {
        continue;
      }
      // A path that the scan leaves out can still be there.
      const examination = examinePath(absPath, false);
      if (examination.examined && examination.stats === undefined) {
        this.emitChokidarEvent(type === "directory" ? "unlinkDir" : "unlink", absPath);
      }
    }
  }

  /**
   * Makes the watcher of a root. It starts with `watchPath`, after the walk of
   * the root. A watched root is not missing.
   */
  private watchRoot(rootPath: string): void {
    // The paths that the first scan found, until it ends.
    let found: Set<string> | undefined = new Set();
    const watcher = this.rootWatchers.create(this._config.get(), {
      onEvent: (event, absPath, stats) => {
        if (found !== undefined && (event === "add" || event === "addDir")) {
          found.add(absPath);
          void this.receiveFoundPath(event, absPath, stats);
        } else {
          this.emitChokidarEvent(event, absPath, stats);
        }
      },
      onScanned: () => {
        if (found !== undefined) {
          void this.dropVanishedPaths(rootPath, found);
        }
        found = undefined;
      },
    });
    this.watchers.set(rootPath, watcher);
    this.deadWorkspaces.delete(rootPath);
  }

  /**
   * Loads a workspace whose folder was missing when the roots were loaded.
   * The root and each path below it reach the consumers as `addDir` and `add`
   * events, as a folder that appears does.
   *
   * @throws when the path is not a missing workspace, its folder is still
   *         not there, or its rules file cannot be read
   */
  private async loadMissingWorkspace(rootPath: string): Promise<void> {
    if (!this.deadWorkspaces.has(rootPath)) {
      throw new Error(`[Workspace index] Cannot load ${rootPath}: It is not a missing workspace`);
    }
    if (!this.isDir(rootPath)) {
      throw new Error(trans('The folder "%s" of the workspace is still missing.', rootPath));
    }
    await readRulesFile(rootPath);

    const listing = (async () => {
      this.watchRoot(rootPath);
      // The rules of the workspace apply before its paths are listed, so a
      // path that a rule hides reaches no consumer.
      await this.queueIgnoreUpdate(async () => {
        await this.applyIgnoreSources(await this.readIgnoreSources());
      });
      const { paths } = await this.readDirectoryRecursively(rootPath);
      this.watchers.get(rootPath)?.watchPath(rootPath);
      for (const childPath of paths) {
        const descriptor = await this.getDescriptorFor(childPath, false);
        this.publishEvent({
          event: descriptor.type === "directory" ? "addDir" : "add",
          descriptor,
        });
      }
      await this.followUnlistedLatex(rootPath);
    })();
    this.indexed = Promise.allSettled([this.indexed, listing]).then(() => undefined);
    await listing;
  }

  /**
   * Queues an index of the open roots. It is a task of the status bar.
   *
   * @param  {Promise<boolean>}  rootsSynchronized  False when the open roots
   *                                                could not be read, so there is nothing to index.
   */
  private reindex(rootsSynchronized: Promise<boolean> = Promise.resolve(true)): void {
    this.unfinishedIndexes++;
    const found = this.discovered.then(async () =>
      (await rootsSynchronized) ? await this.findPaths() : undefined,
    );
    this.discovered = found.catch(() => undefined); // The index has the cause.
    this.indexed = this.indexed.then(async () => {
      if (!(await rootsSynchronized)) {
        this.endIndex();
        return;
      }
      // The task ends with the index: a success leaves the list, a failure
      // stays with its cause.
      const task = this._logger.startTask(
        trans("Indexing files"),
        trans("Discovering paths to index…"),
      );
      await this.indexFoundPaths(task, found).then(
        () => {
          task.settle();
        },
        (cause: Error) => {
          task.settle(cause);
        },
      );
      this.publishNow();
      this.endIndex();
    });
  }

  /** Tells everybody who was told that files are still being read (`isReading`). */
  private endIndex(): void {
    this.unfinishedIndexes--;
    this._emitter.emit("workspace-indexed");
    this._registry.broadcast("workspace-indexed");
  }

  /**
   * Finds each path of the open roots that have no list yet, and then starts
   * their watchers. The list of any other root is complete: its watcher
   * reports each change. So an opened file costs the read of this file, not
   * that of each open folder. "Go to file" has the names from here on.
   */
  private async findPaths(): Promise<FoundRoot[]> {
    const { openFiles, openWorkspaces } = this._config.get().app;
    const isNew = (rootPath: string): boolean => {
      const watcher = this.watchers.get(rootPath);
      return watcher === undefined || this.indexedRoots.get(rootPath) !== watcher;
    };
    const roots: FoundRoot[] = [...openFiles, ...openWorkspaces]
      .filter(isNew)
      .map((rootPath) => ({ rootPath, watcher: this.watchers.get(rootPath), paths: [] }));
    const workspaces = new Set(openWorkspaces);
    try {
      for (const { rootPath, paths } of roots) {
        if (workspaces.has(rootPath)) {
          const listing = await this.readDirectoryRecursively(rootPath);
          for (const absPath of listing.paths) {
            paths.push(absPath);
          }
          this.receiveFoundFiles(paths);
          continue;
        }
        const examination = examinePath(rootPath, true);
        if (examination.examined && examination.stats?.isFile() === true) {
          paths.push(rootPath);
          this.receiveFoundFiles(paths);
        } else {
          this._logger.warning(
            `[Workspace index] Not indexing the open file ${rootPath}: It cannot be read.`,
          );
        }
      }
    } finally {
      for (const { rootPath, watcher } of roots) {
        // A root that was closed meanwhile has no watcher any more.
        if (watcher !== undefined && this.watchers.get(rootPath) === watcher) {
          this.indexedRoots.set(rootPath, watcher);
          watcher.watchPath(rootPath);
        }
      }
    }
    return roots;
  }

  /** Reads the descriptor of each found path, and drops the listed paths that are gone. */
  private async indexFoundPaths(
    task: ServiceTask,
    found: Promise<FoundRoot[] | undefined>,
  ): Promise<void> {
    // A path that a watcher adds during the walk is not in this set, so it
    // stays listed when the walk did not see it.
    const listedBefore = [...this.listed.values()];
    const walked = (await found) ?? [];
    try {
      await this.readFoundPaths(task, listedBefore, walked);
    } finally {
      // What is left cannot be read.
      for (const absPath of walked.flatMap(({ paths }) => paths)) {
        this.unreadFiles.delete(absPath);
      }
      this.fileSearch = undefined;
    }
  }

  private async readFoundPaths(
    task: ServiceTask,
    listedBefore: readonly IndexedDescriptor[],
    walked: readonly FoundRoot[],
  ): Promise<void> {
    const { openFiles, openWorkspaces } = this._config.get().app;
    const openRoots = [...openFiles, ...openWorkspaces];
    // A root that was closed since the walk, or that is no longer missing,
    // has another index of its own.
    const roots = new Map(
      walked
        .filter(
          ({ rootPath, watcher }) =>
            openRoots.includes(rootPath) && this.watchers.get(rootPath) === watcher,
        )
        .map(({ rootPath, paths }) => [rootPath, paths]),
    );
    const kept = openRoots.filter((rootPath) => !roots.has(rootPath));
    const paths = new Set([...roots.values()].flat());
    for (const { path: listedPath, type } of listedBefore) {
      if (
        !paths.has(listedPath) &&
        !kept.some((rootPath) => isAtOrInsideRoot(listedPath, rootPath))
      ) {
        this.publishIndexEvent({
          event: type === "directory" ? "unlinkDir" : "unlink",
          path: listedPath,
        });
      }
    }

    task.update({ info: trans("Indexing %s paths…", paths.size), percentage: 0 });
    let done = 0;
    for (const absPath of paths) {
      // A file that did not change since its descriptor was made is not
      // parsed again. A path that went away after the list is not indexed:
      // the watcher reports its removal. Another failure belongs to that
      // path, and the other paths are indexed.
      try {
        const descriptor = await this.getDescriptorFor(absPath, false);
        // A rule can hide the path since the walk.
        if (roots.has(absPath) || this.isListed(absPath, descriptor.type === "directory")) {
          this.recordIndexed(descriptor);
        }
      } catch (cause: unknown) {
        const examination = examinePath(absPath, true);
        if (!examination.examined || examination.stats !== undefined) {
          this._logger.error(`[Workspace index] Could not index ${absPath}`, cause);
        }
      }
      done += 1;
      task.update({ percentage: done / paths.size });
    }

    this.forgetUnlistedLatex();
    for (const workspace of openWorkspaces) {
      if (roots.has(workspace) && !this.deadWorkspaces.has(workspace)) {
        await this.followUnlistedLatex(workspace);
      }
    }
  }

  /**
   * Records the descriptor that an index read. A file that the parser reads
   * another way than before is a change that no watcher reports.
   */
  private recordIndexed(descriptor: IndexedDescriptor): void {
    const known = this.listed.get(descriptor.path);
    if (
      known?.type === "file" &&
      descriptor.type === "file" &&
      known.parsedWith !== descriptor.parsedWith
    ) {
      this.publishEvent({ event: "change", descriptor });
    } else if (known === undefined || known.modtime !== descriptor.modtime) {
      this.publishIndexEvent({
        event: descriptor.type === "directory" ? "addDir" : "add",
        descriptor,
      });
    } else {
      this.listed.set(descriptor.path, descriptor);
    }
  }

  /** The descriptor of each listed path, after the first index. */
  async getAllDescriptors(): Promise<IndexedDescriptor[]> {
    await this.indexed;
    return [...this.listed.values()];
  }

  /**
   * The bibliographies of the Quarto books among the folders that are listed
   * so far, as absolute paths. The event `workspace-indexed` says when all of
   * them are.
   */
  quartoBibliographies(): string[] {
    const libraries = new Set<string>();
    for (const descriptor of this.listed.values()) {
      if (
        descriptor.type === "directory" &&
        descriptor.settings.project?.manifest.kind === "quarto"
      ) {
        for (const library of descriptor.settings.project.manifest.bibliographies) {
          if (path.isAbsolute(library)) {
            libraries.add(library);
          }
        }
      }
    }
    return [...libraries];
  }

  /**
   * Shuts down the service provider.
   *
   * @returns {boolean} Whether or not the shutdown was successful
   */
  async shutdown(): Promise<void> {
    this.publishPendingEvents.cancel();
    // Each watcher holds the process open until it is closed.
    const watchers = [...this.watchers.values()];
    this.watchers.clear();
    await runEachStep([
      ...watchers.map((watcher) => async () => {
        await watcher.shutdown();
      }),
      async () => {
        await this.rootWatchers.shutdown();
      },
      async () => {
        this._cache.shutdown();
      },
    ]);
  }

  /**
   * The descriptor of a missing workspace: a root without children that names
   * the causes that keep it missing.
   */
  private missingWorkspaceDescriptor(
    rootPath: string,
    problems: DirectoryMetadataProblem[],
  ): DirDescriptor {
    return { ...getDirNotFoundDescriptor(rootPath), metadataProblems: [...problems] };
  }

  /** The parser of the current settings. */
  private getMarkdownFileParser(): MarkdownFileParser {
    const { zkn, appLang } = this._config.get();
    return getMarkdownFileParser(zkn.idRE, zkn.linkFormat, appLang);
  }

  private isDir(absPath: string): boolean {
    return statPath(absPath, true)?.isDirectory() === true;
  }

  /** Whether a directory that the watcher reports as removed is still there. */
  private isStillDirectory(absPath: string): boolean {
    const examination = examinePath(absPath, false);
    return examination.examined && examination.stats?.isDirectory() === true;
  }

  private isFile(absPath: string): boolean {
    return statPath(absPath, true)?.isFile() === true;
  }

  /**
   * Convenience function to retrieve a supported file (including attachments
   * in the form of a FSAL descriptor containing metadata on the file in
   * question.)
   *
   * @throws If the path points to a directory or an otherwise unsupported file.
   *
   * @param   {string}   absPath  The path to the file
   *
   * @return  {Promise<IndexedMarkdownFile>}           Resolves with the descriptor
   *
   * @throws if the path is not a file
   */
  async getDescriptorForAnySupportedFile(
    absPath: string,
  ): Promise<IndexedMarkdownFile | CodeFileDescriptor | OtherFileDescriptor> {
    if (this.isFile(absPath)) {
      if (hasMarkdownExt(absPath)) {
        return await this.readMarkdownFile(absPath);
      } else if (hasCodeExt(absPath)) {
        return this.noteReadResult(await parseCodeFile(absPath, this._cache));
      } else {
        return await parseAttachment(absPath, this._cache);
      }
    }

    if (this.isDir(absPath)) {
      throw new Error(`[Workspace index] Cannot load file ${absPath} as it is a directory`);
    }

    throw new Error(`There is no file or folder at ${absPath}.`);
  }

  async readMarkdownFile(absPath: string): Promise<IndexedMarkdownFile> {
    return this.noteReadResult(
      await parseMarkdownFile(absPath, this._cache, this.getMarkdownFileParser(), this._logger),
    );
  }

  /**
   * Follows whether the text of a file can be read. The first read that
   * fails is logged. Each change, a read that fails after a read that gave
   * the text and the reverse, is a `change` event of the file: a descriptor
   * that a consumer holds has another `readError` than this one.
   */
  private noteReadResult<T extends IndexedMarkdownFile | CodeFileDescriptor>(descriptor: T): T {
    const wasUnreadable = this.unreadableFiles.has(descriptor.path);
    if ((descriptor.readError !== undefined) === wasUnreadable) {
      return descriptor;
    }
    if (descriptor.readError === undefined) {
      this.unreadableFiles.delete(descriptor.path);
    } else {
      this.unreadableFiles.add(descriptor.path);
      this._logger.warning(
        `[Workspace index] Could not read the text of ${descriptor.path}: ${descriptor.readError.message}`,
      );
    }
    if (this.isListed(descriptor.path, false)) {
      this.publishEvent({ event: "change", descriptor });
    }
    return descriptor;
  }

  /**
   * Loads any given path (if it exists) into the index descriptor format.
   *
   * @param   {string}   absPath          The path to load
   * @param   {boolean}  avoidDiskAccess  If set to true (the default), attempt
   *                                      to fetch the descriptor directly from
   *                                      the cache, without checking the file
   *                                      system modification status. This means
   *                                      that the returned descriptor may be
   *                                      outdated, but this severely speeds up
   *                                      retrieval speed as it only requires a
   *                                      single access to a `Map`.
   *
   * @return  {Promise<IndexedDescriptor>}    Promise resolves with any descriptor
   *
   * @throws if the path does not exist
   */
  async getDescriptorFor(
    absPath: string,
    avoidDiskAccess: boolean = true,
  ): Promise<IndexedDescriptor> {
    const problems = this.deadWorkspaces.get(absPath);
    if (problems !== undefined) {
      return this.missingWorkspaceDescriptor(absPath, problems);
    }

    if (avoidDiskAccess) {
      const cacheHit = this._cache.get(absPath);
      if (
        cacheHit !== undefined &&
        (cacheHit.type === "other" ||
          cacheHit.parsedWith ===
            (cacheHit.type === "file"
              ? this.getMarkdownFileParser().identity
              : codeFileReader(absPath)))
      ) {
        return cacheHit;
      }
    }

    // A path that the filesystem does not let the application examine (no
    // search permission on a folder above it) is not known to be a file or a
    // directory.
    let isDirectory: boolean;
    try {
      isDirectory = this.isDir(absPath);
    } catch (cause: unknown) {
      if (cause instanceof Error && hasErrnoCode(cause, "EACCES", "EPERM")) {
        return getDirNotFoundDescriptor(absPath);
      }
      throw cause;
    }

    // The error of a directory is the error of that directory: it is not
    // read as a file.
    return isDirectory
      ? await this.getAnyDirectoryDescriptor(absPath)
      : await this.getDescriptorForAnySupportedFile(absPath);
  }

  /**
   * Returns any directory descriptor. NOTE: If you pass `shallow` as true, do
   * not assume that the `children`-list of the directory is always empty!
   *
   * @param   {string}                  absPath  The path to the directory
   *
   * @return  {Promise<DirDescriptor>}           The dir descriptor
   *
   * @throws if the path is not a directory
   */
  async getAnyDirectoryDescriptor(absPath: string): Promise<DirDescriptor> {
    const problems = this.deadWorkspaces.get(absPath);
    if (problems !== undefined) {
      return this.missingWorkspaceDescriptor(absPath, problems);
    }

    if (!this.isDir(absPath)) {
      throw new Error(`[Workspace index] Cannot load directory ${absPath}: Not a directory`);
    }

    const directory = await parseDirectory(absPath);
    this.rememberBoundManifest(directory);
    return directory;
  }

  // *** *** *** *** *** *** *** *** *** *** *** *** *** *** *** *** *** *** ***

  /**
   * Lists a directory and each path below it that the app lists: the
   * directory first, then each file and folder that the ignore rules and the
   * file types show. A folder whose content the filesystem refuses, and a
   * directory that cannot be listed, is a path without content and is in
   * `notListed` with the cause, so a consumer can name what its listing does
   * not hold.
   */
  async readDirectoryRecursively(directoryPath: string): Promise<DirectoryListing> {
    // A missing workspace lists no path below its root until "Check for
    // directory" loads it: without its rules the index does not know which
    // paths the author hid.
    const problems = this.deadWorkspaces.get(directoryPath);
    if (problems !== undefined) {
      return {
        paths: [directoryPath],
        notListed: problems.map((problem) => ({ path: directoryPath, cause: problem.message })),
      };
    }
    return await readDirectoryRecursivelyFromDisk(directoryPath, this.ignoreFilter, this._logger);
  }

  /**
   * Reads a single directory from disk and returns a list of its children as
   * descriptors.
   *
   * @param   {string}                    absPath  The directory path.
   *
   * @return  {Promise<IndexedDescriptor>[]}           The children.
   */
  async readDirectory(absPath: string): Promise<IndexedDescriptor[]> {
    // A missing workspace lists no children until "Check for directory" loads it.
    if (this.deadWorkspaces.has(absPath)) {
      return [];
    }
    return readDirectoryFromDisk(
      absPath,
      this.ignoreFilter,
      async (childPath) => await this.getDescriptorFor(childPath),
      this._logger,
    );
  }
}
