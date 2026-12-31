/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceSearch
 * CVM-Role:        Service Provider
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Finds text across the open workspaces, and makes the edits
 *                  of a replace. The files are those that the index lists.
 *                  The query, the matching and the previews are the pure half
 *                  in search-query. A file that the filesystem refuses to
 *                  read does not stop a search: the search reads the other
 *                  files and names that file with the cause.
 *
 * END HEADER
 */

import isErrnoException, { hasErrnoCode } from "@common/util/is-errno-exception";
import { compareDocumentPaths } from "@common/util/merge-sorted-by-document-path";
import type { UnsavedTexts } from "@dts/common/documents";
import { hashDocumentSource } from "@dzack/pandoc-editor/references/source-hash";
import type { WorkspaceTextEdit } from "@dzack/pandoc-editor/references/types";
import {
  editedText,
  type ProposedDocument,
  previewOf,
} from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import { innermostRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import { promises as fs } from "fs";
import path from "path";
import makeSearchRegex from "source/common/util/make-search-regex";
import _ from "underscore";
import vm from "vm";
import type { MainProcess } from "../main-process";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import type { RequestContext, ServiceRegistry } from "../service-registry";
import type { WorkspaceIndex } from "../workspace-index";
import type { IndexedDescriptor } from "../workspace-index/indexed-file";
import type {
  ReplacePlan,
  ReplaceTarget,
  SearchOutcome,
  SearchProgress,
  TextSearchOutcome,
  UnsearchedFile,
} from "./ipc-contract";
import { compilePathFilter } from "./search-globs";
import {
  compileQuery,
  expandReplacement,
  matchDocument,
  type SearchMatch,
  type SearchQuery,
} from "./search-query";
import { searchText } from "./search-text";

/**
 * The time for the matches of one text. The expression comes from the author
 * or from an agent, and one that backtracks without end would keep the
 * service from every other request, a cancellation among them.
 */
const TEXT_DEADLINE_MS = 1000;

/** The time in which a search collects what it found for one message. */
const PROGRESS_INTERVAL_MS = 50;

/** What a search has of one file: its text, the cause of no text, or no file any more. */
type SearchSource =
  | { kind: "text"; source: string; replaceable: boolean }
  | { kind: "not-searched"; cause: string }
  | { kind: "gone" };

/**
 * Applies an expression to one text after another under the deadline. Node
 * interrupts the script, and the regular expression inside it, once the time
 * passes.
 */
function underDeadline<T>(apply: (source: string) => T): (source: string) => T | "timeout" {
  const sandbox = { apply, source: "" };
  const context = vm.createContext(sandbox);
  const script = new vm.Script("apply(source)");
  return (source) => {
    sandbox.source = source;
    try {
      return script.runInContext(context, { timeout: TEXT_DEADLINE_MS }) as T;
    } catch (failure: unknown) {
      if ((failure as NodeJS.ErrnoException).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
        return "timeout";
      }
      throw failure;
    }
  };
}

/**
 * The text of a file, or the cause when the filesystem refuses it. The index
 * can still list a file that was removed a moment ago: a search of the
 * workspace as it is now has no such file.
 */
async function readSearchSource(
  absPath: string,
  unsavedTexts: UnsavedTexts,
): Promise<SearchSource> {
  const unsavedText = unsavedTexts[absPath];
  if (unsavedText !== undefined) {
    return { kind: "text", source: unsavedText, replaceable: true };
  }
  try {
    return {
      kind: "text",
      source: (await readDocumentFile(absPath)).text,
      replaceable: hasMarkdownExt(absPath),
    };
  } catch (failure: unknown) {
    if (!isErrnoException(failure)) {
      throw failure;
    }
    if (hasErrnoCode(failure, "ENOENT", "ENOTDIR")) {
      return { kind: "gone" };
    }
    return { kind: "not-searched", cause: failure.message };
  }
}

export class WorkspaceSearch implements ServiceProvider {
  constructor(
    private readonly _logger: Pick<MainProcess, "error">,
    private readonly _config: Pick<ServiceConfig, "get">,
    registry: ServiceRegistry,
    private readonly _index: Pick<WorkspaceIndex, "getAllDescriptors">,
  ) {
    registry.handle("search", {
      "full-text-search": async ({ payload }, context) =>
        await this.search(
          payload.query,
          payload.unsavedTexts,
          payload.maxMatches ?? Infinity,
          context,
        ),
      "plan-replace": async ({ payload }) =>
        await this.planReplace(
          payload.query,
          payload.targets,
          payload.replacement,
          payload.preserveCase,
          payload.unsavedTexts,
        ),
      "search-text": async ({ payload }) =>
        this.searchText(payload.text, payload.pattern, payload.contextSize, payload.maxHits),
    });
  }

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {}

  private searchText(
    text: string,
    pattern: string,
    contextSize: number,
    maxHits: number,
  ): TextSearchOutcome {
    let expression: RegExp;
    try {
      expression = makeSearchRegex(pattern, "g");
    } catch {
      return { status: "invalid-pattern" };
    }
    const found = underDeadline((source) => searchText(source, expression, contextSize, maxHits))(
      text,
    );
    return found === "timeout" ? { status: "timeout" } : { status: "ok", ...found };
  }

  /** Runs a query over each file that it admits, until `context` aborts it. */
  private async search(
    query: SearchQuery,
    unsavedTexts: UnsavedTexts,
    maxMatches: number,
    { signal, sendProgress }: RequestContext<SearchProgress>,
  ): Promise<SearchOutcome> {
    const compiled = compileQuery(query);
    if (compiled.status === "empty") {
      return { status: "empty-query" };
    }
    if (compiled.status === "invalid-regex") {
      return { status: "invalid-query", message: compiled.message };
    }

    const { files, notListed } = await this.filesToSearch(query);
    let found: SearchProgress = { results: [], notSearched: notListed, progress: 0 };
    const send = (): void => {
      sendProgress(found);
      found = { results: [], notSearched: [], progress: found.progress };
    };
    const sendSoon = _.throttle(send, PROGRESS_INTERVAL_MS);

    const matchesOf = underDeadline((source) => matchDocument(source, compiled.pattern));
    let matchCount = 0;
    try {
      for (const [position, absPath] of files.entries()) {
        signal.throwIfAborted();
        try {
          const read = await readSearchSource(absPath, unsavedTexts);
          if (read.kind === "not-searched") {
            found.notSearched.push({ documentPath: absPath, kind: "file", cause: read.cause });
          } else if (read.kind === "text") {
            const matches = matchesOf(read.source);
            if (matches === "timeout") {
              return { status: "timeout", documentPath: absPath };
            }
            // Without a place left, this file holds a match that the search
            // does not list.
            const kept = matches.slice(0, maxMatches - matchCount);
            if (kept.length > 0) {
              matchCount += kept.length;
              found.results.push({
                documentPath: absPath,
                sourceHash: hashDocumentSource(read.source),
                replaceable: read.replaceable,
                matches: kept,
              });
            }
            if (kept.length < matches.length) {
              return { status: "ok", matchCount, truncated: true };
            }
          }
        } catch (failure: unknown) {
          const message = failure instanceof Error ? failure.message : String(failure);
          this._logger.error(`[Search] Could not search file ${absPath}: ${message}`, failure);
          return { status: "stopped", documentPath: absPath, message };
        }
        found.progress = (position + 1) / files.length;
        sendSoon();
      }
      return { status: "ok", matchCount, truncated: false };
    } finally {
      sendSoon.cancel();
      if (!signal.aborted) {
        send();
      }
    }
  }

  /**
   * The text files that a query admits: each one that the index lists,
   * filtered by the globs of the query; and each folder whose content the
   * filesystem refused.
   */
  private async filesToSearch(
    query: SearchQuery,
  ): Promise<{ files: string[]; notListed: UnsearchedFile[] }> {
    const descriptors = await this._index.getAllDescriptors();
    const { openWorkspaces } = this._config.get().app;
    const admits = compilePathFilter(query.include, query.exclude);
    const files = descriptors
      .filter(({ type }) => type === "file" || type === "code")
      .map((descriptor) => descriptor.path)
      .filter((absPath) => admits(globPath(absPath, openWorkspaces)))
      .sort(compareDocumentPaths);
    const folders = new Map(descriptors.flatMap(refusedFolder));
    // A workspace that went away is no path of the index any more.
    for (const root of openWorkspaces) {
      const refusal = await fs.readdir(root).then(
        () => undefined,
        (failure: NodeJS.ErrnoException) => failure.message,
      );
      if (refusal !== undefined) {
        folders.set(root, refusal);
      }
    }
    return {
      files,
      notListed: [...folders].map(([documentPath, cause]) => ({
        documentPath,
        kind: "folder",
        cause,
      })),
    };
  }

  /**
   * The edits of a replace of the given spans, or the document that is not
   * the text its matches were found in. The spans are replaced one by one
   * from the exact ones the view showed, so what changes is what was
   * reported. Only Markdown documents take part: another open file is outside
   * the contract of the document authority.
   */
  private async planReplace(
    query: SearchQuery,
    targets: ReplaceTarget[],
    replacement: string,
    preserveCase: boolean,
    unsavedTexts: UnsavedTexts,
  ): Promise<ReplacePlan> {
    const compiled = compileQuery(query);
    if (compiled.status !== "ready") {
      throw new Error("[Search] Cannot replace the matches of a query that finds nothing");
    }

    const edits: WorkspaceTextEdit[] = [];
    const inverse: WorkspaceTextEdit[] = [];
    const expectedSourceHashes: Record<string, string> = {};
    const documents: ProposedDocument[] = [];
    for (const { documentPath, sourceHash, ranges } of targets) {
      if (!hasMarkdownExt(documentPath)) {
        throw new Error(
          `[Search] Replace addresses ${documentPath}, which is not a Markdown document`,
        );
      }
      const source = unsavedTexts[documentPath] ?? (await readDocumentFile(documentPath)).text;
      if (hashDocumentSource(source) !== sourceHash) {
        return { status: "conflict", documentPath };
      }

      // Each edit is expressed in the source's own offsets; the inverse has
      // to be expressed in the offsets the replace produces, so it carries
      // the length the replacements ahead of it added or took away.
      const documentEdits: WorkspaceTextEdit[] = [];
      let shift = 0;
      for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
        const matched = source.slice(range.from, range.to);
        const insert = expandReplacement(matched, compiled.pattern, replacement, preserveCase);
        documentEdits.push({ documentPath, range, insert });
        inverse.push({
          documentPath,
          range: { from: range.from + shift, to: range.from + shift + insert.length },
          insert: matched,
        });
        shift += insert.length - (range.to - range.from);
      }
      edits.push(...documentEdits);
      expectedSourceHashes[documentPath] = sourceHash;
      documents.push({ documentPath, source, target: editedText(source, documentEdits) });
    }
    return {
      status: "plan",
      replace: { edits, inverse, expectedSourceHashes },
      documents: previewOf(documents),
    };
  }
}

/**
 * The path a glob is matched against: relative to the innermost workspace
 * root that holds the file, so `foundations/*.md` means what it says. A file
 * outside every root is matched by its own name.
 */
function globPath(absPath: string, roots: string[]): string {
  const root = innermostRoot(absPath, roots);
  const relative = root === undefined ? path.basename(absPath) : path.relative(root, absPath);
  return relative.split(path.sep).join("/");
}

/** A folder whose files the index does not list, with the cause. */
function refusedFolder(descriptor: IndexedDescriptor): Array<[string, string]> {
  if (descriptor.type !== "directory") {
    return [];
  }
  return descriptor.metadataProblems
    .filter(({ source }) => source === "directory" || source === "rules")
    .map(({ message }) => [descriptor.path, message]);
}
