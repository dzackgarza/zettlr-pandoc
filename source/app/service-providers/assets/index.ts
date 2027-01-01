/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        AssetsProvider
 * CVM-Role:        Service Provider
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This provider manages general assets used by the app which
 *                  are not handled by the dictionary or translation provider.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import {
  isSnippetFileName,
  parseVSCodeSnippetFile,
} from "@common/modules/snippets/vscode-snippet-file";
import { SUPPORTED_READERS } from "@common/pandoc-util/pandoc-maps";
import { parseReaderWriter } from "@common/pandoc-util/parse-reader-writer";
import broadcastIpcMessage from "@common/util/broadcast-ipc-message";
import isFile from "@common/util/is-file";
import type { PhraseDictionaryEntry } from "@common/util/phrase-dictionary";
import type { QuickTexCatalogue, QuickTexProblem } from "@dts/common/quicktex";
import type { SnippetCatalogue, SnippetFileDiagnostic, UserSnippet } from "@dts/common/snippets";
import { resolveExportItem } from "@providers/commands/exporter";
import { type ExportItemEntry, exportItems } from "@providers/commands/exporter/export-items";
import {
  type ProjectExportSettings,
  projectOverride,
  type ResolvedExport,
} from "@providers/commands/exporter/resolve-export";
import { FSWatcher } from "chokidar";
import { app } from "electron";
import { promises as fs } from "fs";
import path from "path";
import YAML from "yaml";
import { nameTaken, refusedAs } from "../../util/authored-file-error";
import { handleInvokeChannel } from "../../util/handle-ipc-channel";
import { loadPhraseDictionaries } from "../../util/load-phrase-dictionaries";
import { loadQuickTex, quickTexPluginScript } from "../../util/load-quicktex";
import { openPath } from "../../util/open-path";
import type ConfigProvider from "../config";
import { isTaken } from "../fsal/util/fs";
import { createTextFile, writeTextFile } from "../fsal/util/write-text-file";
import type LogProvider from "../log";
import ProviderContract from "../provider-contract";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * What a parsed YAML document holds under a key. A key the user wrote with the
 * wrong kind of value is its own case: it must never read as an absent key.
 */
type YamlString =
  | { kind: "absent" }
  | { kind: "string"; value: string }
  | { kind: "malformed"; observed: string };

/**
 * Names the kind of value a YAML document holds, for use in a diagnostic.
 */
function describeValue(value: unknown): string {
  if (value === null) {
    return "null";
  }
  return Array.isArray(value) ? "a list" : `a ${typeof value}`;
}

/**
 * Reads a string property off a parsed YAML document.
 */
function stringProperty(doc: Record<string, unknown>, key: string): YamlString {
  const value = doc[key];
  if (value === undefined) {
    return { kind: "absent" };
  }

  return typeof value === "string"
    ? { kind: "string", value }
    : { kind: "malformed", observed: describeValue(value) };
}

interface PandocProfileBase {
  /**
   * The filename of the defaults file
   */
  name: string;
  /**
   * Zettlr ships with a few profiles by default. In order to ensure that there
   * is always a set of minimal profiles to export and import to, Zettlr will
   * ensure that these standard defaults files will always be present. With this
   * flag, renderer elements can additionally indicate that. This helps prevent
   * some misconceptions, i.e. why certain files cannot be deleted.
   */
  isProtected?: boolean;
}

/**
 * A profile Zettlr can run. It declares both a reader and a writer, and at
 * least one of the two is a format Zettlr itself speaks. Only this variant may
 * reach the exporter or the importer.
 */
export interface ValidPandocProfile extends PandocProfileBase {
  isInvalid: false;
  /**
   * The writer the profile declares, verbatim
   */
  writer: string;
  /**
   * The reader the profile declares, verbatim
   */
  reader: string;
  /**
   * The Pandoc template the profile declares (resolved by name from the Pandoc
   * data directory), if any. Surfaced for export observability.
   */
  template?: string;
}

/**
 * A defaults file Zettlr cannot run. It carries no reader and no writer,
 * because neither could be established; `reason` states what stopped it. The
 * defaults editor still lists these so that the user can repair them.
 */
export interface InvalidPandocProfile extends PandocProfileBase {
  isInvalid: true;
  /**
   * What made the profile unusable, as observed while reading the file
   */
  reason: string;
}

export type PandocProfileMetadata = ValidPandocProfile | InvalidPandocProfile;

export type AssetsProviderIPCContract = {
  "get-filter": {
    request: { payload: { filename: string } };
    response: string;
  };
  "set-filter": {
    request: { payload: { filename: string; contents: string } };
    response: void;
  };
  // Answers the name of the new file.
  "create-filter": {
    request: { payload: { filename: string } };
    response: string;
  };
  "rename-filter": {
    request: { payload: { oldName: string; newName: string } };
    response: void;
  };
  "remove-filter": {
    request: { payload: { filename: string } };
    response: void;
  };
  "list-filter": {
    request: { payload?: undefined };
    response: string[];
  };
  "list-protected-filter": {
    request: { payload?: undefined };
    response: string[];
  };
  "get-defaults-file": {
    request: { payload: { filename: string } };
    response: string;
  };
  "set-defaults-file": {
    request: { payload: { filename: string; contents: string } };
    response: void;
  };
  // Answers the name of the new file.
  "create-defaults-file": {
    request: { payload: { filename: string; contents: string } };
    response: string;
  };
  "rename-defaults-file": {
    request: { payload: { oldName: string; newName: string } };
    response: void;
  };
  "remove-defaults-file": {
    request: { payload: { filename: string } };
    response: void;
  };
  "get-snippets-source": {
    request: { payload?: undefined };
    response: { filePath: string; contents: string };
  };
  "set-snippets-source": {
    request: { payload: { contents: string } };
    response: { ok: true } | { ok: false; error: string };
  };
  "list-defaults": {
    request: { payload?: undefined };
    response: PandocProfileMetadata[];
  };
  "list-export-items": {
    request: { payload?: undefined };
    response: ExportItemEntry[];
  };
  // What each export item that can run runs with the current settings; with
  // `project`, as an export of a Project with these settings runs it.
  "resolve-exports": {
    request: { payload: { project: ProjectExportSettings | undefined } };
    response: ResolvedExport[];
  };
  "list-available-filters": {
    request: { payload?: undefined };
    response: string[];
  };
  // An open-* command rejects when the desktop did not open the path.
  "open-defaults-directory": {
    request: { payload?: undefined };
    response: void;
  };
  "open-snippets-file": {
    request: { payload?: undefined };
    response: void;
  };
  "open-filter-directory": {
    request: { payload?: undefined };
    response: void;
  };
  "list-snippets": {
    request: { payload?: undefined };
    response: SnippetCatalogue;
  };
  "get-quicktex": {
    request: { payload?: undefined };
    response: QuickTexCatalogue;
  };
  "list-phrase-completions": {
    request: { payload?: undefined };
    response: PhraseDictionaryEntry[];
  };
  "open-phrase-completions-directory": {
    request: { payload?: undefined };
    response: void;
  };
};

/** An `assets-provider` message to the windows: which asset changed. */
export type AssetsProviderBroadcast =
  | "snippets-updated"
  | "phrase-completions-updated"
  | "quicktex-updated";

/** The file name of a Lua filter for the name that a caller gives. */
function luaFilename(name: string): string {
  const trimmed = name.trim();
  if (trimmed === "") {
    throw new Error(trans("The name of a Lua filter is empty."));
  }
  if (/\.lua$/i.test(trimmed)) {
    return trimmed;
  }
  return trimmed + (trimmed.endsWith(".") ? "lua" : ".lua");
}

/** The file name of a defaults file for the name that a caller gives. */
function yamlFilename(name: string): string {
  const trimmed = name.trim();
  if (trimmed === "") {
    throw new Error(trans("The name of a defaults file is empty."));
  }
  if (/\.ya?ml$/i.test(trimmed)) {
    return trimmed;
  }
  return trimmed + (trimmed.endsWith(".") ? "yaml" : ".yaml");
}

/**
 * Renames a file of the author to a name that no file has. Answers false
 * when both paths are one path, so nothing moved. `fs.rename` replaces a
 * file at the new path, and Node has no call that refuses to
 * (`renameat2` with `RENAME_NOREPLACE`), so the check comes first: a file
 * that another program makes between the check and the rename is replaced.
 */
async function renameToFreeName(oldPath: string, newPath: string): Promise<boolean> {
  if (oldPath === newPath) {
    return false;
  }
  if (await isTaken(newPath).catch(refusedAs("rename", oldPath))) {
    throw nameTaken("rename", oldPath, newPath);
  }
  await fs.rename(oldPath, newPath).catch(refusedAs("rename", oldPath));
  return true;
}

/**
 * The MathJax of an HTML export (`scripts/export-mathjax.js`). Pandoc is a
 * process of its own and reads it, so it is a file of the filesystem: in the
 * packaged app the folder is in `app.asar.unpacked` (`asar.unpackDir` in
 * `forge.config.js`), the place of a file of the app that another process
 * reads (https://www.electronjs.org/docs/latest/tutorial/asar-archives#adding-unpacked-files-to-asar-archives).
 * A development start has no archive.
 */
export const BUNDLED_EXPORT_MATHJAX = path.join(
  __dirname.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`),
  "assets",
  "mathjax",
);

/**
 * The reveal.js of a reveal.js export (`scripts/export-revealjs.js`). Pandoc
 * and the browser of a deck read it, so it is beside the MathJax of an
 * export in `app.asar.unpacked`.
 */
export const BUNDLED_EXPORT_REVEALJS = path.join(
  __dirname.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`),
  "assets",
  "revealjs",
);

export default class AssetsProvider extends ProviderContract {
  /**
   * Holds the path where defaults files can be found.
   *
   * @var {string}
   */
  private readonly _defaultsPath: string;
  /**
   * Holds the configured snippets source file.
   *
   * @var {string}
   */
  private readonly _defaultSnippetsFile: string;
  private _snippetsFile: string;
  private _quickTexFile: string;
  private _quickTexCatalogue: QuickTexCatalogue = {
    prose: {},
    math: {},
    excludeChars: ["{", "(", "["],
    sourceFile: "",
    problem: undefined,
  };
  /** Watches the configured snippet and QuickTeX files so external edits update open editors. */
  private readonly _snippetsWatcher: FSWatcher;
  /**
   * Holds the path where Lua filters can be found.
   *
   * @var {string}
   */
  private readonly _filterPath: string;
  private readonly _phraseCompletionsPath: string;
  /**
   * Holds a list of all protected defaults files. Protected defaults files are
   * those that come by default with the app. Protected simply means here that
   * if the user removes such a file, it will be restored immediately. This also
   * applies when the user renames such a file.‚
   *
   * @var {string[]}
   */
  private readonly _protectedDefaults: string[];

  /**
   * Holds a list of all protected filters. Protected filters are those that
   * come by default with the app. Protected here implies the same as for
   * defaults.
   *
   * @var {string[]}
   */
  private readonly _protectedFilters: string[];

  constructor(
    private readonly _logger: LogProvider,
    private readonly _config: ConfigProvider,
    /** The folder of the MathJax of an HTML export (BUNDLED_EXPORT_MATHJAX in the app). */
    readonly exportMathJaxDirectory: string,
    /** The folder of the reveal.js of a deck (BUNDLED_EXPORT_REVEALJS in the app). */
    readonly exportRevealJsDirectory: string,
  ) {
    super();

    this._defaultsPath = path.join(app.getPath("userData"), "/defaults");
    this._defaultSnippetsFile = path.join(
      app.getPath("home"),
      ".pandoc",
      "snippets",
      "snippets.code-snippets",
    );
    this._snippetsFile = "";
    this._quickTexFile = "";
    this._filterPath = path.join(app.getPath("userData"), "/lua-filter");
    this._phraseCompletionsPath = path.join(app.getPath("home"), ".pandoc", "completions");
    this._protectedDefaults = [];
    this._protectedFilters = [];
    this._snippetsWatcher = new FSWatcher({
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: {
        stabilityThreshold: 200,
        pollInterval: 50,
      },
    });

    this._snippetsWatcher.on("all", (_eventName, affectedPath) => {
      const resolved = path.resolve(affectedPath);
      if (this._snippetsFile !== "" && resolved === this._snippetsFile) {
        broadcastIpcMessage("assets-provider", "snippets-updated");
      }
      if (this._quickTexFile !== "" && resolved === this._quickTexFile) {
        void this.configureQuickTexFile().catch((error) => {
          this._logger.error(
            `[Assets Provider] Could not reload QuickTeX after ${this._quickTexFile} changed: ${error instanceof Error ? error.message : String(error)}`,
            error,
          );
        });
      }
      if (
        resolved === this._phraseCompletionsPath ||
        resolved.startsWith(this._phraseCompletionsPath + path.sep)
      ) {
        broadcastIpcMessage("assets-provider", "phrase-completions-updated");
      }
    });

    this._config.on("update", (option?: string) => {
      if (
        option !== undefined &&
        option !== "editor.snippetsFile" &&
        option !== "editor.quickTexFile" &&
        option !== "editor.quickTexPluginDirectory"
      ) {
        return;
      }
      if (option === undefined || option === "editor.snippetsFile") {
        void this.configureSnippetsFile().catch((error) => {
          this._logger.error(
            `[Assets Provider] Could not switch snippets file: ${error instanceof Error ? error.message : String(error)}`,
            error,
          );
        });
      }
      if (
        option === undefined ||
        option === "editor.quickTexFile" ||
        option === "editor.quickTexPluginDirectory"
      ) {
        void this.configureQuickTexFile().catch((error) => {
          this._logger.error(
            `[Assets Provider] Could not switch QuickTeX file: ${error instanceof Error ? error.message : String(error)}`,
            error,
          );
        });
      }
    });

    // NOTE: Any *renderer* who requests a defaults file will always receive
    // the verbatim file contents, not a parsed object. Renderers who need to
    // work with the file contents programmatically should thus make use of
    // the bundled YAML module to parse and stringify the files accordingly.
    handleInvokeChannel("assets-provider", {
      "get-filter": async (_event, { payload }) => await this.getFilter(payload.filename),
      "set-filter": async (_event, { payload }) =>
        await this.setFilter(payload.filename, payload.contents),
      "create-filter": async (_event, { payload }) => await this.createFilter(payload.filename),
      "rename-filter": async (_event, { payload }) =>
        await this.renameFilter(payload.oldName, payload.newName),
      "remove-filter": async (_event, { payload }) => await this.removeFilter(payload.filename),
      "list-filter": async () => await this.listFilters(),
      "list-protected-filter": () => this.listProtectedFilters(),
      "open-filter-directory": async () => {
        this._logger.info(`[Assets Provider] Opening path ${this._filterPath}`);
        await openPath(this._filterPath);
      },
      "get-defaults-file": async (_event, { payload }) =>
        await this.getDefaultsFileContents(payload.filename),
      "set-defaults-file": async (_event, { payload }) =>
        await this.setDefaultsFile(payload.filename, payload.contents, true),
      "create-defaults-file": async (_event, { payload }) =>
        await this.createDefaultsFile(payload.filename, payload.contents),
      "rename-defaults-file": async (_event, { payload }) =>
        await this.renameDefaultsFile(payload.oldName, payload.newName),
      "remove-defaults-file": async (_event, { payload }) =>
        await this.removeDefaultsFile(payload.filename),
      "list-defaults": async () => await this.listDefaults(),
      "list-export-items": async () => await this.listExportItems(),
      "resolve-exports": async (_event, { payload }) => await this.resolveExports(payload.project),
      "list-available-filters": async () => await this.listAvailableFilters(),
      "open-defaults-directory": async () => {
        this._logger.info(`[AssetsProvider] Opening path ${this._defaultsPath}`);
        await openPath(this._defaultsPath);
      },
      "get-snippets-source": async () => await this.getSnippetsSource(),
      "set-snippets-source": async (_event, { payload }) =>
        await this.setSnippetsSource(payload.contents),
      "list-snippets": async () => await this.listSnippets(),
      "get-quicktex": () => this._quickTexCatalogue,
      "open-snippets-file": async () => {
        this._logger.info(`[AssetsProvider] Opening path ${this._snippetsFile}`);
        await openPath(this._snippetsFile);
      },
      "list-phrase-completions": async () =>
        await loadPhraseDictionaries(this._phraseCompletionsPath),
      "open-phrase-completions-directory": async () => {
        this._logger.info(`[AssetsProvider] Opening path ${this._phraseCompletionsPath}`);
        await openPath(this._phraseCompletionsPath);
      },
    });
  }

  async boot(): Promise<void> {
    this._logger.verbose("Assets provider starting up ...");
    let phraseDirectoryExisted = true;
    try {
      await fs.access(this._phraseCompletionsPath);
    } catch {
      phraseDirectoryExisted = false;
      await fs.mkdir(this._phraseCompletionsPath, { recursive: true });
    }
    if (!phraseDirectoryExisted) {
      const starter = path.join(__dirname, "./assets/completions");
      const files = (await fs.readdir(starter)).filter((file) => file.endsWith(".txt"));
      for (const file of files) {
        await fs.copyFile(path.join(starter, file), path.join(this._phraseCompletionsPath, file));
      }
    }
    this._snippetsWatcher.add(this._phraseCompletionsPath);
    // First, ensure all required default files are where they should be.
    // Required are those defaults files which are in the assets/defaults
    // directory

    const defaultsFiles = await fs.readdir(path.join(__dirname, "./assets/defaults"));
    const defaults = defaultsFiles.filter((file) => /\.ya?ml$/.test(file));
    for (const file of defaults) {
      this._protectedDefaults.push(file);
      const absolutePath = path.join(this._defaultsPath, file);
      try {
        await fs.lstat(absolutePath);
      } catch {
        this._logger.warning(
          `[Assets Provider] Required defaults file ${file} not found. Copying ...`,
        );
        await fs.copyFile(path.join(__dirname, "./assets/defaults", file), absolutePath);
      }
    }

    // Next, do the same for the filters
    const filterFiles = await fs.readdir(path.join(__dirname, "./assets/lua-filter"));
    const filters = filterFiles.filter((file) => /\.lua$/.test(file));
    for (const file of filters) {
      this._protectedFilters.push(file);
      const absolutePath = path.join(this._filterPath, file);
      try {
        // If the file doesn't exist, lstat will throw an error. Otherwise, check
        // that the filter shipped with this version is newer. If so, replace.
        const existingStat = await fs.lstat(absolutePath);
        const newStat = await fs.lstat(path.join(__dirname, "./assets/lua-filter", file));
        if (newStat.mtimeMs > existingStat.mtimeMs) {
          this._logger.warning(`[Assets Provider] Found outdated filter ${file}; copying ...`);
          await fs.copyFile(path.join(__dirname, "./assets/lua-filter", file), absolutePath);
        }
      } catch {
        this._logger.warning(`[Assets Provider] Required filter ${file} not found. Copying ...`);
        await fs.copyFile(path.join(__dirname, "./assets/lua-filter", file), absolutePath);
      }
    }

    await this.configureSnippetsFile();
    await this.configureQuickTexFile();
  }

  /**
   * Shuts down the provider
   *
   * @return  {Promise<void>} Resolves after successful shutdown
   */
  async shutdown(): Promise<void> {
    this._logger.verbose("Assets provider shutting down ...");
    await this._snippetsWatcher.close();
  }

  private configuredSnippetsFile(): string {
    const configured = this._config.get().editor.snippetsFile.trim();
    const filePath = configured === "" ? this._defaultSnippetsFile : path.resolve(configured);
    if (!isSnippetFileName(path.basename(filePath))) {
      throw new Error(`Snippet file must use the .code-snippets extension: ${filePath}`);
    }
    return filePath;
  }

  private async configureSnippetsFile(): Promise<void> {
    const nextFile = this.configuredSnippetsFile();
    await fs.mkdir(path.dirname(nextFile), { recursive: true });
    try {
      await fs.access(nextFile);
    } catch {
      await fs.writeFile(nextFile, "{}\n", { encoding: "utf-8" });
    }
    if (this._snippetsFile !== "" && nextFile !== this._snippetsFile) {
      await this._snippetsWatcher.unwatch(this._snippetsFile);
    }
    this._snippetsFile = nextFile;
    this._snippetsWatcher.add(this._snippetsFile);
    broadcastIpcMessage("assets-provider", "snippets-updated");
  }

  private configuredQuickTexFile(): string {
    const configured = this._config.get().editor.quickTexFile.trim();
    return configured === "" ? "" : path.resolve(configured);
  }

  private async configureQuickTexFile(): Promise<void> {
    const { quickTexFile, quickTexPluginDirectory } = this._config.get().editor;
    const nextFile = this.configuredQuickTexFile();
    if (this._quickTexFile !== "" && nextFile !== this._quickTexFile) {
      await this._snippetsWatcher.unwatch(this._quickTexFile);
    }
    this._quickTexFile = nextFile;
    this._quickTexCatalogue = await this.readQuickTex(quickTexFile, quickTexPluginDirectory);
    broadcastIpcMessage("assets-provider", "quicktex-updated");
  }

  /**
   * Reads the QuickTeX configuration that the two settings name. A
   * configuration that the app cannot use gives no expansions and the
   * problem, which each window shows at its setting. No configuration file
   * is no configuration, and no problem.
   *
   * @param  fileSetting    The value of `editor.quickTexFile`
   * @param  pluginSetting  The value of `editor.quickTexPluginDirectory`
   */
  private async readQuickTex(
    fileSetting: string,
    pluginSetting: string,
  ): Promise<QuickTexCatalogue> {
    const file = this._quickTexFile;
    const withoutExpansions = (problem: QuickTexProblem | undefined): QuickTexCatalogue => ({
      prose: {},
      math: {},
      excludeChars: ["{", "(", "["],
      sourceFile: file,
      problem,
    });
    if (file === "") {
      return withoutExpansions(undefined);
    }
    const unavailable = (
      setting: QuickTexProblem["setting"],
      settingValue: string,
      error: unknown,
    ): QuickTexCatalogue => {
      const cause = error instanceof Error ? error.message : String(error);
      this._logger.error(`[Assets Provider] QuickTeX is unavailable: ${cause}`, error);
      return withoutExpansions({ setting, path: settingValue, cause });
    };

    try {
      await fs.access(file);
    } catch (error) {
      return unavailable("editor.quickTexFile", fileSetting, error);
    }
    this._snippetsWatcher.add(file);

    if (pluginSetting.trim() === "") {
      return unavailable(
        "editor.quickTexPluginDirectory",
        pluginSetting,
        new Error(
          `The configuration ${file} needs the QuickTeX plugin, and no setting names the directory of the plugin.`,
        ),
      );
    }
    const pluginDirectory = path.resolve(pluginSetting.trim());
    try {
      await fs.access(quickTexPluginScript(pluginDirectory));
    } catch (error) {
      return unavailable("editor.quickTexPluginDirectory", pluginSetting, error);
    }

    try {
      return await loadQuickTex(file, pluginDirectory);
    } catch (error) {
      return unavailable("editor.quickTexFile", fileSetting, error);
    }
  }

  //////////////////////////////////////////////////////////////////////////////
  /// //////////////////////////////  FILTERS  /////////////////////////////////
  //////////////////////////////////////////////////////////////////////////////

  /**
   * Lists all filters installed in the system.
   *
   * @param   {string}           filename  The filter name
   *
   * @return  {Promise<string>}            The filter contents
   */
  async getFilter(filename: string): Promise<string> {
    const absPath = path.join(this._filterPath, filename);
    return await fs.readFile(absPath, { encoding: "utf-8" }).catch(refusedAs("read", absPath));
  }

  /**
   * Writes the text of a filter. Rejects with an `AuthoredFileError` when
   * the file system refuses the write.
   *
   * @param   {string}  filename  The filter name
   * @param   {string}  contents  The file contents
   */
  async setFilter(filename: string, contents: string): Promise<void> {
    const absPath = path.join(this._filterPath, luaFilename(filename));
    await writeTextFile(absPath, contents).catch(refusedAs("save", absPath));
  }

  /**
   * Creates an empty filter. Rejects with an `AuthoredFileError` when a file
   * has the name already, and when the file system refuses the creation.
   *
   * @param   {string}           filename  The filter name
   *
   * @return  {Promise<string>}            The name of the new file
   */
  async createFilter(filename: string): Promise<string> {
    const name = luaFilename(filename);
    const absPath = path.join(this._filterPath, name);
    await createTextFile(absPath, "").catch(refusedAs("create", absPath));
    return name;
  }

  /**
   * Renames a filter. Rejects with an `AuthoredFileError` when another file
   * has the new name, and when the file system refuses the rename.
   *
   * @param   {string}  oldName  The existing name
   * @param   {string}  newName  The new name
   */
  async renameFilter(oldName: string, newName: string): Promise<void> {
    const oldPath = path.join(this._filterPath, luaFilename(oldName));
    const newPath = path.join(this._filterPath, luaFilename(newName));
    if (await renameToFreeName(oldPath, newPath)) {
      await this.restoreProtectedFilter(path.basename(oldPath));
    }
  }

  /**
   * Removes the filter with the provided name. A protected filter is
   * restored at once. Rejects with an `AuthoredFileError` when the file
   * system refuses the removal.
   *
   * @param   {string}  filename  The filter name
   */
  async removeFilter(filename: string): Promise<void> {
    const absPath = path.join(this._filterPath, filename);
    await fs.unlink(absPath).catch(refusedAs("remove", absPath));
    await this.restoreProtectedFilter(filename);
  }

  /** Puts the shipped file of a protected filter back; does nothing for another filter. */
  private async restoreProtectedFilter(filename: string): Promise<void> {
    if (!this._protectedFilters.includes(filename)) {
      return;
    }
    const source = path.join(__dirname, "./assets/lua-filter", filename);
    const target = path.join(this._filterPath, filename);
    await fs.copyFile(source, target).catch(refusedAs("restore", target));
  }

  /**
   * Returns all LUA filters that have been found at the LUA filter path
   *
   * @param   {boolean}            returnAbsolutePaths  When `true` (default:
   *                                                    `false`), returns
   *                                                    absolute paths.
   *
   * @return  {Promise<string>[]}                       Resolves with an array
   *                                                    of filters.
   */
  async listFilters(returnAbsolutePaths: boolean = false): Promise<string[]> {
    const files = await fs.readdir(this._filterPath).catch(refusedAs("read", this._filterPath));
    return files
      .filter((file) => /\.lua$/i.test(file))
      .map((file) => (returnAbsolutePaths ? path.join(this._filterPath, file) : file));
  }

  /**
   * Lists the Lua filters available to declare in the export filter chain,
   * discovered from Pandoc's data directory (~/.pandoc/filters) and Zettlr's own
   * lua-filter directory. Returns bare filenames; `pathsOfFilters` finds the
   * file of each of them.
   *
   * @return  {Promise<string[]>}  Sorted, de-duplicated filter filenames.
   */
  async listAvailableFilters(): Promise<string[]> {
    const dirs = this.filterDirectories();
    const names = new Set<string>();
    for (const dir of dirs) {
      // The filter directory of Pandoc is no directory of the app: it can be
      // absent. Each other failure is a refusal.
      const files = await fs.readdir(dir).catch((failure: NodeJS.ErrnoException): string[] => {
        if (failure.code === "ENOENT") {
          return [];
        }
        return refusedAs("read", dir)(failure);
      });
      for (const file of files) {
        if (/\.lua$/i.test(file)) {
          names.add(file);
        }
      }
    }
    return Array.from(names).sort();
  }

  /** The directories of the filters that the settings offer, the first one before the second. */
  private filterDirectories(): string[] {
    return [path.join(app.getPath("home"), ".pandoc", "filters"), this._filterPath];
  }

  /** The directory of the Lua filters of the application. */
  get filterDirectory(): string {
    return this._filterPath;
  }

  /**
   * The files of filters that `listAvailableFilters` names. Pandoc looks for
   * a bare name only in its own data directory. A name without a file stays as
   * it is: Pandoc then stops the export and names it.
   */
  pathsOfFilters(names: string[]): string[] {
    return names.map((name) => {
      const files = this.filterDirectories().map((directory) => path.join(directory, name));
      return files.find((file) => isFile(file)) ?? name;
    });
  }

  /**
   * Lists protected filters
   *
   * @return  {string[]}  A list of protected filters
   */
  public listProtectedFilters(): string[] {
    return this._protectedFilters;
  }

  //////////////////////////////////////////////////////////////////////////////
  /// /////////////////////////////  DEFAULTS  /////////////////////////////////
  //////////////////////////////////////////////////////////////////////////////

  /**
   * Gets the verbatim contents of a defaults file
   *
   * @param   {string}            filename   The profile's filename
   *
   * @return  {Promise<string>}              The unparsed YAML source
   */
  async getDefaultsFileContents(filename: string): Promise<string> {
    const absPath = path.join(this._defaultsPath, filename);
    return await fs.readFile(absPath, { encoding: "utf-8" }).catch(refusedAs("read", absPath));
  }

  /**
   * Gets the defaults file for a given writer, parsed from YAML
   *
   * @param   {string}                             filename   The profile's filename
   *
   * @return  {Promise<Record<string, unknown>>}               The parsed defaults
   */
  async getDefaultsFile(filename: string): Promise<Record<string, unknown>> {
    const parsed: unknown = YAML.parse(await this.getDefaultsFileContents(filename));
    if (!isRecord(parsed)) {
      // Not an invariant: listDefaults read the file when it built the profile
      // list, but this reads it again, and the user can have saved a broken
      // file in between. The message therefore goes to the user, who is the
      // only one who can fix it.
      throw new Error(
        `Defaults file ${filename} must contain a YAML object, not ${describeValue(parsed)}. Edit the profile in Assets Manager.`,
      );
    }
    return parsed;
  }

  /**
   * Writes a defaults file. Rejects with an `AuthoredFileError` when the
   * file system refuses the write.
   *
   * @param   {string}   filename     The file to write
   * @param   {string}   newDefaults  The new defaults
   * @param   {boolean}  verbatim     If false, newDefaults will be serialized to YAML
   */
  async setDefaultsFile(
    filename: string,
    newDefaults: string,
    verbatim: boolean = false,
  ): Promise<void> {
    const absPath = path.join(this._defaultsPath, yamlFilename(filename));
    const yaml = verbatim ? newDefaults : YAML.stringify(newDefaults);
    await writeTextFile(absPath, yaml).catch(refusedAs("save", absPath));
  }

  /**
   * Creates a defaults file. Rejects with an `AuthoredFileError` when a file
   * has the name already, and when the file system refuses the creation.
   *
   * @param   {string}           filename  The name of the new file
   * @param   {string}           contents  The YAML source of the new file
   *
   * @return  {Promise<string>}            The name of the new file
   */
  async createDefaultsFile(filename: string, contents: string): Promise<string> {
    const name = yamlFilename(filename);
    const absPath = path.join(this._defaultsPath, name);
    await createTextFile(absPath, contents).catch(refusedAs("create", absPath));
    return name;
  }

  /**
   * Renames a defaults file. Rejects with an `AuthoredFileError` when
   * another file has the new name, and when the file system refuses the
   * rename.
   *
   * @param   {string}  oldName  The existing name
   * @param   {string}  newName  The new name
   */
  async renameDefaultsFile(oldName: string, newName: string): Promise<void> {
    const oldPath = path.join(this._defaultsPath, yamlFilename(oldName));
    const newPath = path.join(this._defaultsPath, yamlFilename(newName));
    if (await renameToFreeName(oldPath, newPath)) {
      await this.restoreProtectedDefaults(path.basename(oldPath));
    }
  }

  /**
   * Removes the given defaults file. A protected profile is restored at
   * once. Rejects with an `AuthoredFileError` when the file system refuses
   * the removal.
   *
   * @param   {string}  filename  The defaults file's name
   */
  async removeDefaultsFile(filename: string): Promise<void> {
    const absPath = path.join(this._defaultsPath, filename);
    await fs.unlink(absPath).catch(refusedAs("remove", absPath));
    await this.restoreProtectedDefaults(filename);
  }

  /** Puts the shipped file of a protected profile back; does nothing for another profile. */
  private async restoreProtectedDefaults(filename: string): Promise<void> {
    if (!this._protectedDefaults.includes(filename)) {
      return;
    }
    const source = path.join(__dirname, "./assets/defaults", filename);
    const target = path.join(this._defaultsPath, filename);
    await fs.copyFile(source, target).catch(refusedAs("restore", target));
  }

  /**
   * The export items of the application, one for each identity
   * (`exportItems`). Each surface that offers an export and each code path
   * that runs one reads this list.
   *
   * @return  {Promise<ExportItemEntry[]>}  The items
   */
  async listExportItems(): Promise<ExportItemEntry[]> {
    return exportItems(await this.listDefaults(), this._config.get().export.items);
  }

  /**
   * What each export item that can run runs with the current settings
   * (`resolveExportItem`): the record that a window shows beside the item.
   * The export makes the same decisions with the same functions.
   *
   * @param   {ProjectExportSettings|undefined}  project  The settings of a Project,
   *                                                      for its exports
   *
   * @return  {Promise<ResolvedExport[]>}                 One record for each item
   */
  async resolveExports(project: ProjectExportSettings | undefined): Promise<ResolvedExport[]> {
    const resolved: ResolvedExport[] = [];
    for (const item of await this.listExportItems()) {
      if (item.isInvalid) {
        continue;
      }
      const override =
        project === undefined
          ? { template: undefined, csl: undefined }
          : projectOverride(item, project);
      resolved.push(await resolveExportItem(item, this, this._config.get(), override));
    }
    return resolved;
  }

  /**
   * Lists every Pandoc defaults file/profile installed
   *
   * @return  {Promise<PandocProfileMetadata[]>}The parsed metadata for all profiles
   */
  async listDefaults(): Promise<PandocProfileMetadata[]> {
    const profiles: PandocProfileMetadata[] = [];

    const defaultsFiles = await fs
      .readdir(this._defaultsPath)
      .catch(refusedAs("read", this._defaultsPath));
    const defaults = defaultsFiles.filter((file) => /\.ya?ml$/.test(file));
    for (const file of defaults) {
      const profile = await this.readProfile(file);
      if (profile.isInvalid) {
        this._logger.warning(
          `[Assets Provider] Installed profile ${file} is unusable: ${profile.reason}`,
        );
      }
      profiles.push(profile);
    }

    return profiles;
  }

  /**
   * Reads one defaults file and decides, once and here, which kind of profile
   * it is. Every way a defaults file can fall short of a usable profile — it
   * cannot be read, it is not YAML, it is not a mapping, it declares no reader
   * or writer, it declares one of them as something other than a string, or it
   * speaks no format Zettlr knows — is a case the user can produce by editing
   * the file, so each returns the invalid variant with its own reason. The
   * invalid variant carries no reader and no writer at all.
   *
   * @param   {string}                            file  The defaults filename
   *
   * @return  {Promise<PandocProfileMetadata>}          The parsed profile
   */
  private async readProfile(file: string): Promise<PandocProfileMetadata> {
    const isProtected = this._protectedDefaults.includes(file);
    const invalid = (reason: string): InvalidPandocProfile => {
      return { name: file, isProtected, isInvalid: true, reason };
    };

    let contents: string;
    try {
      contents = await fs.readFile(path.join(this._defaultsPath, file), { encoding: "utf-8" });
    } catch (err: unknown) {
      return invalid(
        `the file could not be read: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    }

    let parsed: unknown;
    try {
      parsed = YAML.parse(contents);
    } catch (err: unknown) {
      return invalid(
        `the file is not valid YAML: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    }

    if (!isRecord(parsed)) {
      return invalid(`the file holds ${describeValue(parsed)} where a YAML mapping was expected`);
    }

    const writer = stringProperty(parsed, "writer");
    const reader = stringProperty(parsed, "reader");
    const template = stringProperty(parsed, "template");

    if (writer.kind === "malformed") {
      return invalid(`the writer is ${writer.observed}, but it must be a string`);
    }

    if (reader.kind === "malformed") {
      return invalid(`the reader is ${reader.observed}, but it must be a string`);
    }

    if (template.kind === "malformed") {
      return invalid(`the template is ${template.observed}, but it must be a string`);
    }

    if (writer.kind === "absent" || reader.kind === "absent") {
      return invalid("the profile declares no reader, no writer, or neither");
    }

    // Zettlr can only use a profile if one of its two ends speaks one of
    // Zettlr's own formats, since one end is always a Zettlr document.
    const readsZettlr = SUPPORTED_READERS.includes(parseReaderWriter(reader.value).name);
    const writesZettlr = SUPPORTED_READERS.includes(parseReaderWriter(writer.value).name);
    if (!readsZettlr && !writesZettlr) {
      return invalid(
        `neither the reader "${reader.value}" nor the writer "${writer.value}" is a format Zettlr supports`,
      );
    }

    return {
      name: file,
      isProtected,
      isInvalid: false,
      writer: writer.value,
      reader: reader.value,
      template: template.kind === "string" ? template.value : undefined,
    };
  }

  //////////////////////////////////////////////////////////////////////////////
  /// /////////////////////////////  SNIPPETS  /////////////////////////////////
  //////////////////////////////////////////////////////////////////////////////

  /** Read the configured portable VS Code snippet source verbatim. */
  async getSnippetsSource(): Promise<{ filePath: string; contents: string }> {
    return {
      filePath: this._snippetsFile,
      contents: await fs
        .readFile(this._snippetsFile, { encoding: "utf-8" })
        .catch(refusedAs("read", this._snippetsFile)),
    };
  }

  /**
   * Validate and write the configured portable VS Code snippet source. A
   * source that is no snippet file is the answer `ok: false`; a write that
   * the file system refuses rejects with an `AuthoredFileError`.
   */
  async setSnippetsSource(contents: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const parsed = parseVSCodeSnippetFile(path.basename(this._snippetsFile), contents);
    if (parsed.diagnostics.length > 0) {
      return {
        ok: false,
        error: parsed.diagnostics.map((diagnostic) => diagnostic.message).join("\n"),
      };
    }

    await writeTextFile(this._snippetsFile, contents).catch(refusedAs("save", this._snippetsFile));
    return { ok: true };
  }

  /** Parse the configured `.code-snippets` file into the editor catalogue. */
  async listSnippets(): Promise<SnippetCatalogue> {
    const sourceFile = path.basename(this._snippetsFile);
    const contents = await fs
      .readFile(this._snippetsFile, { encoding: "utf-8" })
      .catch(refusedAs("read", this._snippetsFile));
    const parsed = parseVSCodeSnippetFile(sourceFile, contents);
    const snippets: UserSnippet[] = parsed.snippets;
    const diagnostics: SnippetFileDiagnostic[] = parsed.diagnostics;
    for (const diagnostic of diagnostics) {
      this._logger.error(
        `[Assets Provider] Invalid snippet file ${diagnostic.sourceFile}: ${diagnostic.message}`,
      );
    }
    return { snippets, diagnostics };
  }
}
