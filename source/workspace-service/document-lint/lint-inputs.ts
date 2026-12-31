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
 * END HEADER
 */

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  bibliographyFiles,
  resolveProjectContextForDirectory,
} from "@common/util/get-bibliography-for-descriptor";
import isErrnoException from "@common/util/is-errno-exception";
import { isAtOrInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { WikilinkReading } from "@dzack/pandoc-editor/util/wikilink-resolution";
import { FSWatcher } from "chokidar";
import { macroAliasPath, macroTreePath, mathJaxMacrosPath } from "source/app/util/document-lint";
import {
  FLOWMARK_HOST_VOCABULARY,
  type FlowmarkLintDocumentOptions,
  flowmarkReferenceContext,
} from "source/app/util/flowmark-lint-context";
import { bibliographyOfText } from "../citations/document-bibliographies";
import { digest } from "../digest";
import type { WorkspaceLinks } from "../links";
import type { WorkspaceReferences } from "../references";
import type { RecordedInputs } from "./lint-result-store";

// flowmark/config.py searches each directory upward for these names.
const FLOWMARK_CONFIG_NAMES = [".flowmark.toml", "flowmark.toml", "pyproject.toml"];

/** The settings of the application that a lint reads. */
export interface LintSettings {
  /** `export.cslLibrary`; '' for none. */
  mainLibrary: string;
  /** `zkn.linkFormat` */
  linkFormat: WikilinkReading["linkFormat"];
}

export interface LintInputSources {
  home: string;
  env: NodeJS.ProcessEnv;
  settings: () => LintSettings;
  /** The installed Flowmark; undefined when it is unknown. */
  flowmark: () => string | undefined;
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
    "sites" | "misnamed" | "snapshots" | "definitionsDigest" | "allDefinitionsDigest"
  >;
  /** The links of the workspace. */
  links: Pick<WorkspaceLinks, "flowmarkResolution" | "resolveText">;
  directories: Parameters<typeof bibliographyOfText>[0];
  /** Hears the name of each input whose value changed. */
  changed: (name: string) => void;
  /** Hears of a value that could not be read again. */
  failed: (error: Error) => void;
}

/** One document as the lint reads it, and the inputs that this reading used. */
export interface LintReading {
  inputs: Map<string, string>;
  options: FlowmarkLintDocumentOptions;
}

function named(name: string): { kind: string; subject: string } {
  const colon = name.indexOf(":");
  return colon === -1
    ? { kind: name, subject: "" }
    : { kind: name.slice(0, colon), subject: name.slice(colon + 1) };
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
  /**
   * The value of each input that is read from the disk, from the first
   * request on. What is here is watched, so it is the present value.
   */
  private readonly values = new Map<string, Promise<string>>();
  private readonly reading = new Set<string>();
  private readonly changedWhileRead = new Set<string>();
  private readonly shared: readonly string[];
  private readonly files: FSWatcher;

  constructor(private readonly sources: LintInputSources) {
    const { home } = sources;
    const filters = path.join(home, ".pandoc", "filters");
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
        this.readAgain(`file:${aliases}`);
      }
    });
    this.files.on("error", (error) => {
      sources.failed(error instanceof Error ? error : new Error(String(error)));
    });
  }

  async close(): Promise<void> {
    await this.files.close();
  }

  /** Reads what the lint of `text` as the document `documentPath` needs. */
  async read(documentPath: string, text: string): Promise<LintReading> {
    const { settings, definitions, links } = this.sources;
    const names = new Set(this.shared);
    const { mainLibrary } = settings();
    let bibliographies: string[];
    let projectRoots: string[] | undefined;
    if (documentPath === "") {
      // An unsaved buffer cites from the main library, as citeproc renders it.
      bibliographies = mainLibrary === "" ? [] : [mainLibrary];
    } else {
      const project = `project:${path.dirname(documentPath)}`;
      names.add(project);
      names.add(`flowmark-config:${path.dirname(documentPath)}`);
      const { database, projectRoot } = await bibliographyOfText(
        this.sources.directories,
        documentPath,
        text,
      );
      bibliographies = bibliographyFiles(database, mainLibrary);
      projectRoots = projectRoot === null ? [] : [projectRoot];
    }
    if (bibliographies.includes(mainLibrary) || mainLibrary === "") {
      names.add("main-library");
    }
    for (const file of bibliographies) {
      names.add(`file:${file}`);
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
    if ([...labels].some((label) => references.resolutions[label].status === "missing")) {
      inputs.set("labels", definitions.allDefinitionsDigest());
    }
    const resolutions = links.resolveText(text, documentPath);
    for (const [target, resolution] of Object.entries(resolutions)) {
      inputs.set(`wikilink:${target}`, digest(resolution));
    }
    return {
      inputs,
      options: { bibliographies, projectRoots, references, wikilinks: resolutions },
    };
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
      case "flowmark":
        return sources.flowmark() ?? "";
      case "reference":
        return sources.definitions.definitionsDigest(subject);
      case "labels":
        return sources.definitions.allDefinitionsDigest();
      case "wikilink":
        return digest(sources.links.flowmarkResolution(subject, documentPath));
      default:
        return this.onDisk(name);
    }
  }

  private onDisk(name: string): Promise<string> {
    let value = this.values.get(name);
    if (value === undefined) {
      this.watch(name);
      value = this.readValue(name);
      this.values.set(name, value);
      value.catch(() => {
        this.values.delete(name); // The next reader reads it again.
      });
    }
    return value;
  }

  private watch(name: string): void {
    const { kind, subject } = named(name);
    if (kind === "file" || kind === "tree") {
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
      case "tree":
        return await treeHash(subject);
      case "tikz-context":
        return await this.sources.figures.contextHash();
      case "figure":
        return await this.sources.figures.input(
          subject,
          () => {
            this.readAgain(name);
          },
          () => {
            this.values.delete(name); // The next reader reads it again.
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
        const own = await this.onDisk(`flowmark-files:${subject}`);
        return parent === subject
          ? own
          : digest([own, await this.onDisk(`flowmark-config:${parent}`)]);
      }
      default:
        return "unknown"; // An input of another version: its result is outdated.
    }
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
    for (const name of this.values.keys()) {
      const { kind, subject } = named(name);
      if (kind === "project" && isAtOrInsideRoot(subject, directory)) {
        this.readAgain(name);
      }
    }
  }

  /** Call after the settings, the template or the filter of the TikZ figures changed. */
  tikzContextChanged(): void {
    this.readAgain("tikz-context");
  }

  private pathChanged(changedPath: string): void {
    this.readAgain(`file:${changedPath}`);
    if (FLOWMARK_CONFIG_NAMES.includes(path.basename(changedPath))) {
      this.readAgain(`flowmark-files:${path.dirname(changedPath)}`);
    }
    const macros = macroTreePath(this.sources.home);
    if (isAtOrInsideRoot(changedPath, macros)) {
      this.readAgain(`tree:${macros}`);
    }
  }

  /** Reads a value again, and once more when it changed during the read. */
  private readAgain(name: string): void {
    const known = this.values.get(name);
    if (known === undefined) {
      return; // No document has read it.
    }
    if (this.reading.has(name)) {
      this.changedWhileRead.add(name);
      return;
    }
    this.reading.add(name);
    void this.replace(name, known).then(
      () => {
        this.reading.delete(name);
        if (this.changedWhileRead.delete(name)) {
          this.readAgain(name);
        }
      },
      (error: unknown) => {
        this.reading.delete(name);
        this.changedWhileRead.delete(name);
        this.values.delete(name);
        this.sources.failed(error instanceof Error ? error : new Error(String(error)));
      },
    );
  }

  private async replace(name: string, known: Promise<string>): Promise<void> {
    const before = await known;
    const value = await this.readValue(name);
    this.values.set(name, Promise.resolve(value));
    if (value === before) {
      return;
    }
    const { kind, subject } = named(name);
    if (kind === "flowmark-files") {
      this.readAgain(`flowmark-config:${subject}`);
      return;
    }
    if (kind === "flowmark-config") {
      for (const other of this.values.keys()) {
        const directory = named(other);
        if (
          directory.kind === kind &&
          directory.subject !== subject &&
          path.dirname(directory.subject) === subject
        ) {
          this.readAgain(other);
        }
      }
    }
    this.sources.changed(name);
  }
}
