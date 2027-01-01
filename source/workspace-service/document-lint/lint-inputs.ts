/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LintInputs
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What a lint reads besides the text of the document, each
 *                  part by a name, and the value that it has now. A result
 *                  records the names and the values that it was made with
 *                  (LintResultStore), so it is current for as long as each
 *                  of its inputs has the same value.
 *
 *                  A file is an input by its content: a write of the same
 *                  bytes changes nothing. The value of a file is read when
 *                  the first document asks for it and again after a change
 *                  on the disk (chokidar), and `changed` hears of each input
 *                  whose value is another than before. The files of a TikZ
 *                  figure are read and watched by the owner of the figures.
 *
 *                  A bibliography is an input by what the lint reads in it:
 *                  whether the file exists, and whether it has the works that
 *                  the document cites. So a new entry of the library concerns
 *                  only the documents that cite it.
 *
 * END HEADER
 */

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { documentFrontmatter } from "@common/util/document-frontmatter";
import {
  bibliographyFiles,
  resolveProjectContextForDirectory,
} from "@common/util/get-bibliography-for-descriptor";
import isErrnoException from "@common/util/is-errno-exception";
import {
  extractASTNodes,
  markdownToAST,
  type WikilinkFormat,
} from "@dzack/pandoc-editor/markdown-utils/index";
import type { ASTNode, CitationNode } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import { semanticTerm } from "@dzack/pandoc-editor/references/semantic-term";
import { labelFinder, latexReferences } from "@dzack/pandoc-editor/references/tex-references";
import { type LatexFile, referenceFamilyOf } from "@dzack/pandoc-editor/references/types";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import { isAtOrInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { FSWatcher } from "chokidar";
import { macroAliasPath, macroTreePath, mathJaxMacrosPath } from "source/app/util/document-lint";
import {
  FLOWMARK_HOST_VOCABULARY,
  type FlowmarkLintDocumentOptions,
  type FlowmarkReferenceContext,
  flowmarkReferenceContext,
} from "source/app/util/flowmark-lint-context";
import { documentBibliography } from "../citations/document-bibliographies";
import { CitationForms } from "../citations/util/citation-forms";
import { digest } from "../digest";
import { FlowmarkFailure } from "../flowmark/flowmark-failure";
import type { WorkspaceLinks } from "../links";
import type { WorkspaceReferences } from "../references";
import { LatexLabels, readLatexFile } from "./latex-labels";
import type { RecordedInputs } from "./lint-result-store";
import { WatchedValues } from "./watched-values";

// flowmark/config.py searches each directory upward for these names.
const FLOWMARK_CONFIG_NAMES = [".flowmark.toml", "flowmark.toml", "pyproject.toml"];

/** The settings of the application that a lint reads. */
export interface LintSettings {
  /** `export.cslLibrary`; '' for none. */
  mainLibrary: string;
  /** `zkn.linkFormat` */
  linkFormat: WikilinkFormat;
  /** `editor.lint.flowmark.timeoutMs` */
  timeLimitMs: number;
}

export interface LintInputSources {
  home: string;
  env: NodeJS.ProcessEnv;
  settings: () => LintSettings;
  /** The installed Flowmark; undefined when it is unknown. */
  flowmark: () => string | undefined;
  /** Flowmark's reading of a bibliography file: its citation keys. */
  bibliographyKeys: (file: string, signal: AbortSignal) => Promise<string[]>;
  /** The owner of the TikZ figures. */
  figures: {
    /** The digest of what every figure compiles with. */
    contextHash: () => Promise<string>;
    /**
     * The present value of a file that a figure looked up. `changed` is called
     * once, when it has another; `unwatched` when nothing can tell of that.
     */
    input: (name: string, changed: () => void, unwatched: () => void) => Promise<string>;
  };
  /** The cross-reference labels of the workspace. */
  definitions: Pick<
    WorkspaceReferences,
    | "sites"
    | "misnamed"
    | "texLabels"
    | "snapshots"
    | "definitionsDigest"
    | "allDefinitionsDigest"
    | "latexDocuments"
  >;
  /** The links of the workspace. */
  links: Pick<WorkspaceLinks, "flowmarkResolution" | "resolveText">;
  /** Whether the index still reads files of the workspace. */
  isReading: () => boolean;
  directories: Parameters<typeof documentBibliography>[0];
  /** Hears the names of the inputs whose value changed. */
  changed: (names: string[]) => void;
  /** Hears of a value that could not be read again. */
  failed: (error: Error) => void;
}

/** One document as the lint reads it, and the inputs that this reading used. */
export interface LintReading {
  inputs: Map<string, string>;
  options: FlowmarkLintDocumentOptions;
}

/** A document cites from these files, and Flowmark has not read their keys. */
export interface UnreadBibliographies {
  unread: string[];
}

/** What the lint reads in a bibliography file. */
interface Bibliography {
  keys: ReadonlySet<string>;
  /** The digest of all keys. */
  digest: string;
  /** Why Flowmark cannot read the file; "" when it can. */
  error: string;
}

const PRESENT = "present";
const ABSENT = "absent";

/** Whether a bibliography has a work, as an input. */
function citationInput(file: string, key: string): string {
  return `citation:${JSON.stringify([file, key])}`;
}

/** The keys of the works that a document cites, without its cross-references. */
function citedWorks(ast: ASTNode): Set<string> {
  const citations = extractASTNodes(ast, "Citation") as CitationNode[];
  return new Set(
    citations
      .flatMap((node) => node.parsedCitation.items.map((item) => item.id))
      .filter((key) => !semanticTerm(key) && referenceFamilyOf(key) === undefined),
  );
}

function named(name: string): { kind: string; subject: string } {
  const colon = name.indexOf(":");
  return colon === -1
    ? { kind: name, subject: "" }
    : { kind: name.slice(0, colon), subject: name.slice(colon + 1) };
}

/** The resolutions without those that name nothing. */
function found<T extends { status: string }>(resolutions: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(resolutions).filter(([, { status }]) => status !== "missing"),
  );
}

async function contentHash(file: string): Promise<string> {
  try {
    return createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
  } catch (error) {
    if (!isErrnoException(error)) {
      throw error;
    }
    return `error:${error.code}`;
  }
}

async function existence(file: string): Promise<string> {
  try {
    await stat(file);
    return PRESENT;
  } catch (error) {
    if (!isErrnoException(error)) {
      throw error;
    }
    return ABSENT;
  }
}

async function treeHash(root: string): Promise<string> {
  let entries;
  try {
    entries = await readdir(root, { recursive: true, withFileTypes: true });
  } catch (error) {
    if (!isErrnoException(error)) {
      throw error;
    }
    return `error:${error.code}`;
  }
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
  return digest(await Promise.all(files.map(async (file) => [file, await contentHash(file)])));
}

export class LintInputs {
  /** The value of each input that is read from the disk. */
  private readonly values: WatchedValues<string>;
  /** The bibliography files that a document cites from. */
  private readonly bibliographies: WatchedValues<Bibliography>;
  /** The files of a LaTeX document that the workspace does not have; null for none. */
  private readonly latexFiles: WatchedValues<LatexFile | null>;
  private readonly latexLabels: LatexLabels;
  private readonly closing = new AbortController();
  private readonly shared: readonly string[];
  private readonly files: FSWatcher;

  constructor(private readonly sources: LintInputSources) {
    const { home } = sources;
    const failed = (error: Error): void => {
      if (!this.closing.signal.aborted) {
        sources.failed(error);
      }
    };
    const filters = path.join(home, ".pandoc", "filters");
    this.values = new WatchedValues({
      watch: (name) => {
        this.watch(name);
      },
      read: async (name) => await this.readValue(name),
      replaced: (name, before, now) => {
        if (now !== before) {
          this.valueChanged(name);
        }
      },
      failed,
    });
    this.bibliographies = new WatchedValues({
      watch: (file) => {
        this.files.add(file);
      },
      read: async (file) => await this.readBibliography(file),
      replaced: (file, before, now) => {
        this.bibliographyChanged(file, before, now);
      },
      failed,
    });
    this.latexFiles = new WatchedValues({
      watch: (file) => {
        this.files.add(file);
      },
      read: readLatexFile,
      replaced: (_file, before, now) => {
        if (JSON.stringify(now) !== JSON.stringify(before)) {
          this.sources.changed(["latex"]);
        }
      },
      failed,
    });
    this.latexLabels = new LatexLabels(sources.definitions, this.latexFiles);
    this.shared = [
      "settings",
      "flowmark",
      ...["authoring.py", "authoring.json", "citation-forms.json"].map(
        (file) => `file:${path.join(filters, file)}`,
      ),
      `file:${macroAliasPath(home)}`,
      `file:${mathJaxMacrosPath(home)}`,
      `tree:${macroTreePath(home)}`,
    ];

    this.files = new FSWatcher({
      persistent: true,
      // The first event of a file covers a change between the read of its
      // value and the start of the watch.
      ignoreInitial: false,
      // A bibliography can be large: its program writes it for a while.
      awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 100 },
    });
    this.files.on("all", (_event, changedPath) => {
      this.pathChanged(changedPath);
    });
    // chokidar has no event for a write that keeps the modification time.
    const aliases = macroAliasPath(home);
    this.files.on("raw", (_event, _name, details) => {
      const watched = (details as { watchedPath?: string }).watchedPath;
      if (watched === aliases || watched === path.dirname(aliases)) {
        this.values.readAgain(`file:${aliases}`);
      }
    });
    this.files.on("error", (error) => {
      failed(error instanceof Error ? error : new Error(String(error)));
    });
  }

  async close(): Promise<void> {
    this.closing.abort(new Error("The application quits."));
    await this.files.close();
  }

  /**
   * Reads what the lint of `text` as the document `documentPath` needs. The
   * caller holds a place among the external programs, and the keys of a
   * bibliography are a program of their own. So this does not wait for them:
   * the caller leaves its place, waits for `readBibliographies` and reads again.
   */
  async read(documentPath: string, text: string): Promise<LintReading | UnreadBibliographies> {
    const { settings, definitions, links, isReading } = this.sources;
    const names = new Set(this.shared);
    const { mainLibrary } = settings();
    const ast = markdownToAST(text);
    let bibliographies: string[];
    let projectRoots: string[] | undefined;
    if (documentPath === "") {
      // An unsaved buffer cites from the main library, as citeproc renders it.
      bibliographies = mainLibrary === "" ? [] : [mainLibrary];
    } else {
      names.add(`project:${path.dirname(documentPath)}`);
      names.add(`flowmark-config:${path.dirname(documentPath)}`);
      const { database, projectRoot } = hasMarkdownExt(documentPath)
        ? await documentBibliography(
            this.sources.directories,
            documentPath,
            documentFrontmatter(ast),
          )
        : { database: CITEPROC_MAIN_DB, projectRoot: null };
      bibliographies = bibliographyFiles(database, mainLibrary);
      projectRoots = projectRoot === null ? [] : [projectRoot];
    }
    for (const file of bibliographies) {
      names.add(`exists:${file}`);
    }
    const works = citedWorks(ast);
    if (works.size > 0) {
      const unread = bibliographies.filter((file) => this.bibliographies.known(file) === undefined);
      if (unread.length > 0) {
        return { unread };
      }
      if (bibliographies.includes(mainLibrary) || mainLibrary === "") {
        names.add("main-library");
      }
      for (const name of await this.citationInputs(works, bibliographies)) {
        names.add(name);
      }
    }
    // The files first: what follows is read in one step with its values.
    const inputs = new Map<string, string>();
    for (const name of names) {
      inputs.set(name, await this.current(name, documentPath));
    }

    const references = flowmarkReferenceContext(documentPath, text, definitions);
    const labels = new Set([
      ...references.snapshot.definitions.map((definition) => definition.key),
      ...references.snapshot.occurrences.map((occurrence) => occurrence.key),
    ]);
    for (const label of [...labels, ...references.snapshot.unknownPrefixes]) {
      inputs.set(`reference:${label}`, definitions.definitionsDigest(label));
    }
    const wikilinks = links.resolveText(text, documentPath);
    for (const [target, resolution] of Object.entries(wikilinks)) {
      inputs.set(`wikilink:${target}`, digest(resolution));
    }
    const missing = [...Object.values(references.resolutions), ...Object.values(wikilinks)].some(
      ({ status }) => status === "missing",
    );
    if (missing) {
      inputs.set("workspace", this.workspaceState());
    }
    const options = { bibliographies, projectRoots, references, wikilinks };
    if (missing && isReading()) {
      // What no file has so far can be in one that is not read yet, so Flowmark
      // does not hear of it. The document is read again when the index is done.
      options.references = { ...references, resolutions: found(references.resolutions) };
      options.wikilinks = found(wikilinks);
    } else if ([...labels].some((label) => references.resolutions[label].status === "missing")) {
      inputs.set("labels", definitions.allDefinitionsDigest());
    }
    return { inputs, options };
  }

  /**
   * Reads what the lint of a LaTeX file needs. The one thing that Flowmark says
   * of such a file is which label no file of its LaTeX document has, so without
   * one there is nothing to ask it, and the options are undefined.
   */
  async readLatex(documentPath: string): Promise<{
    inputs: Map<string, string>;
    options: FlowmarkLintDocumentOptions | undefined;
  }> {
    const { references, missing, value } = await this.missingLatexLabels(documentPath);
    const inputs = new Map([["latex", value]]);
    if (references === undefined || missing.size === 0) {
      return { inputs, options: undefined };
    }
    for (const name of ["settings", "flowmark", `flowmark-config:${path.dirname(documentPath)}`]) {
      inputs.set(name, await this.current(name, documentPath));
    }
    return { inputs, options: { references } };
  }

  /** The references in a LaTeX file to a label that its LaTeX document does not have. */
  private async missingLatexLabels(documentPath: string): Promise<{
    references?: FlowmarkReferenceContext;
    missing: Set<string>;
    value: string;
  }> {
    const { definitions } = this.sources;
    const snapshot = definitions.snapshots.get(documentPath);
    // A file that is not read yet can have the label.
    const labels = this.sources.isReading() ? undefined : await this.latexLabels.of(documentPath);
    if (snapshot === undefined || labels === undefined) {
      return { missing: new Set(), value: this.workspaceState() };
    }
    const has = labelFinder(labels);
    const named = latexReferences(snapshot);
    const missing = new Set(named.map(({ key }) => key).filter((key) => !has(key)));
    if (missing.size === 0) {
      return { missing, value: "" };
    }
    const resolutions = Object.fromEntries([
      ...[...labels].sort().map((key) => [key, { status: "resolved" }] as const),
      ...[...missing].sort().map((key) => [key, { status: "missing" }] as const),
    ]);
    const { sourceHash } = snapshot;
    const references: FlowmarkReferenceContext = {
      snapshot: {
        documentPath,
        sourceHash,
        definitions: [],
        occurrences: named
          .filter(({ key }) => missing.has(key))
          .map(({ key, range }) => ({
            key,
            range,
            family: referenceFamilyOf(key) ?? "",
            syntaxKind: "tex",
            clusterRaw: key,
            wrapper: { before: "", after: "" },
            documentPath,
            sourceHash,
          })),
        unknownPrefixes: [],
      },
      resolutions,
      misnamed_labels: {},
    };
    return { references, missing, value: digest(resolutions) };
  }

  /** Has Flowmark read the keys of these files. */
  async readBibliographies(files: readonly string[]): Promise<void> {
    await Promise.all(files.map(async (file) => await this.bibliographies.get(file)));
  }

  /**
   * What the lint of a document reads in its bibliographies. Flowmark offers
   * the keys that are like one that it does not find, so a missing work
   * depends on every key.
   */
  private async citationInputs(
    works: ReadonlySet<string>,
    files: readonly string[],
  ): Promise<string[]> {
    const read = await Promise.all(
      files.map(async (file) => ({ file, keys: (await this.bibliographies.get(file)).keys })),
    );
    const forms = this.citationForms();
    const found = [...works].map((work) => {
      for (const key of [work, forms(work)]) {
        const file = read.find(({ keys }) => keys.has(key))?.file;
        if (file !== undefined) {
          return citationInput(file, key);
        }
      }
      return undefined;
    });
    return [
      ...files.map((file) => `bibliography:${file}`),
      ...found.filter((name) => name !== undefined),
      ...(found.includes(undefined) ? files.map((file) => `bibliography-keys:${file}`) : []),
    ];
  }

  /** The key of the work that an authored citation names. */
  private citationForms(): (authored: string) => string {
    const file = path.join(this.sources.home, ".pandoc", "filters", "citation-forms.json");
    try {
      const forms = new CitationForms(file);
      return (authored) => forms.resolve(authored).key;
    } catch (error) {
      // Flowmark reads the same file and names its defect in the lint.
      this.sources.failed(error instanceof Error ? error : new Error(String(error)));
      return (authored) => authored;
    }
  }

  /** Whether each of the inputs of a result has the value that it recorded. */
  async same(documentPath: string, recorded: RecordedInputs): Promise<boolean> {
    if (recorded.size === 0) {
      return false; // A result of an earlier version, which recorded none.
    }
    for (const [name, value] of recorded) {
      if ((await this.current(name, documentPath)) !== value) {
        return false;
      }
    }
    return true;
  }

  /** What every TikZ figure compiles with, for a document with a figure. */
  async tikzContext(): Promise<string> {
    return await this.current("tikz-context", "");
  }

  /** The time that Flowmark has, for a run that did not end within it. */
  async timeLimit(): Promise<string> {
    return await this.current("time-limit", "");
  }

  private workspaceState(): string {
    return this.sources.isReading() ? "reading" : "read";
  }

  private current(name: string, documentPath: string): string | Promise<string> {
    const { kind, subject } = named(name);
    const { sources } = this;
    switch (kind) {
      case "settings":
        return digest([
          FLOWMARK_HOST_VOCABULARY,
          sources.home,
          sources.env.TEXINPUTS ?? null,
          sources.settings().linkFormat,
        ]);
      case "main-library":
        return sources.settings().mainLibrary;
      case "time-limit":
        return String(sources.settings().timeLimitMs);
      case "flowmark":
        return sources.flowmark() ?? "";
      case "bibliography":
        return this.ofBibliography(subject, ({ error }) => error);
      case "bibliography-keys":
        return this.ofBibliography(subject, (bibliography) => bibliography.digest);
      case "citation": {
        const [file, key] = JSON.parse(subject) as [string, string];
        return this.ofBibliography(file, ({ keys }) => (keys.has(key) ? PRESENT : ABSENT));
      }
      case "reference":
        return sources.definitions.definitionsDigest(subject);
      case "latex":
        return this.missingLatexLabels(documentPath).then(({ value }) => value);
      case "workspace":
        return this.workspaceState();
      case "labels":
        return sources.definitions.allDefinitionsDigest();
      case "wikilink":
        return digest(sources.links.flowmarkResolution(subject, documentPath));
      default:
        return this.values.get(name);
    }
  }

  private async ofBibliography(
    file: string,
    value: (bibliography: Bibliography) => string,
  ): Promise<string> {
    return value(await this.bibliographies.get(file));
  }

  private watch(name: string): void {
    const { kind, subject } = named(name);
    if (kind === "file" || kind === "exists" || kind === "tree") {
      this.files.add(subject);
    } else if (kind === "flowmark-files") {
      this.files.add(FLOWMARK_CONFIG_NAMES.map((file) => path.join(subject, file)));
    }
  }

  private async readValue(name: string): Promise<string> {
    const { kind, subject } = named(name);
    switch (kind) {
      case "file":
        return await contentHash(subject);
      case "exists":
        return await existence(subject);
      case "tree":
        return await treeHash(subject);
      case "tikz-context":
        return await this.sources.figures.contextHash();
      case "figure":
        return await this.sources.figures.input(
          subject,
          () => {
            this.values.readAgain(name);
          },
          () => {
            this.values.forget(name);
          },
        );
      case "project":
        return await this.projectOf(subject);
      case "flowmark-files":
        return digest(
          await Promise.all(
            FLOWMARK_CONFIG_NAMES.map(async (file) => await contentHash(path.join(subject, file))),
          ),
        );
      case "flowmark-config": {
        const parent = path.dirname(subject);
        const own = await this.values.get(`flowmark-files:${subject}`);
        return parent === subject
          ? own
          : digest([own, await this.values.get(`flowmark-config:${parent}`)]);
      }
      default:
        return "unknown"; // An input of another version: its result is outdated.
    }
  }

  /** A file that Flowmark cannot read has no keys, and the reason is its value. */
  private async readBibliography(file: string): Promise<Bibliography> {
    try {
      const keys = await this.sources.bibliographyKeys(file, this.closing.signal);
      return { keys: new Set(keys), digest: digest(keys), error: "" };
    } catch (error) {
      if (!(error instanceof FlowmarkFailure)) {
        throw error;
      }
      return { keys: new Set(), digest: "", error: error.message };
    }
  }

  private bibliographyChanged(file: string, before: Bibliography, now: Bibliography): void {
    const names = [...before.keys.difference(now.keys), ...now.keys.difference(before.keys)].map(
      (key) => citationInput(file, key),
    );
    if (now.error !== before.error) {
      names.push(`bibliography:${file}`);
    }
    if (now.digest !== before.digest) {
      names.push(`bibliography-keys:${file}`);
    }
    if (names.length > 0) {
      this.sources.changed(names);
    }
  }

  /** Lets Flowmark read each bibliography again that it could not read. */
  async retry(): Promise<void> {
    await Promise.all(
      this.bibliographies.names().map(async (file) => {
        if ((await this.bibliographies.get(file)).error !== "") {
          this.bibliographies.forget(file);
        }
      }),
    );
  }

  /** The project that the documents of a directory belong to. */
  private async projectOf(directory: string): Promise<string> {
    const context = await resolveProjectContextForDirectory(
      directory,
      async (parent) => await this.sources.directories.getAnyDirectoryDescriptor(parent),
    );
    if (context === null) {
      return "none";
    }
    const { manifest } = context.project;
    return digest([
      context.rootPath,
      manifest.kind,
      manifest.kind === "quarto" ? manifest.bibliographies : [],
    ]);
  }

  /** Call after the workspace index read a directory again. */
  directoryChanged(directory: string): void {
    for (const name of this.values.names()) {
      const { kind, subject } = named(name);
      if (kind === "project" && isAtOrInsideRoot(subject, directory)) {
        this.values.readAgain(name);
      }
    }
  }

  /** Call after the settings, the template or the filter of the TikZ figures changed. */
  tikzContextChanged(): void {
    this.values.readAgain("tikz-context");
  }

  private pathChanged(changedPath: string): void {
    this.values.readAgain(`file:${changedPath}`);
    this.values.readAgain(`exists:${changedPath}`);
    this.bibliographies.readAgain(changedPath);
    this.latexFiles.readAgain(changedPath);
    if (FLOWMARK_CONFIG_NAMES.includes(path.basename(changedPath))) {
      this.values.readAgain(`flowmark-files:${path.dirname(changedPath)}`);
    }
    const macros = macroTreePath(this.sources.home);
    if (isAtOrInsideRoot(changedPath, macros)) {
      this.values.readAgain(`tree:${macros}`);
    }
  }

  private valueChanged(name: string): void {
    const { kind, subject } = named(name);
    if (kind === "flowmark-files") {
      this.values.readAgain(`flowmark-config:${subject}`);
      return;
    }
    if (kind === "flowmark-config") {
      for (const other of this.values.names()) {
        const directory = named(other);
        if (
          directory.kind === kind &&
          directory.subject !== subject &&
          path.dirname(directory.subject) === subject
        ) {
          this.values.readAgain(other);
        }
      }
    }
    this.sources.changed([name]);
  }
}
